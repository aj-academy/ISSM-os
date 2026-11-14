<?php
if (!defined('ABSPATH')) {
    exit;
}

/**
 * Forminator adapter hooks.
 * Prefer after-save so native Forminator confirmation behaviour is preserved.
 */
final class ISSM_FC_Hooks
{
    public static function init(): void
    {
        // Forminator free/pro: fired after a custom form entry is stored.
        add_action('forminator_custom_form_submit_before_set_fields', [self::class, 'capture_before'], 20, 3);
        add_action('forminator_form_after_save_entry', [self::class, 'after_save_entry'], 20, 2);
        add_action('forminator_custom_form_mail_before_send_mail', [self::class, 'noop_keep_mail'], 10, 1);
    }

    /** Stash submitted field bag for the subsequent after-save hook. */
    public static function capture_before($entry, $form_id, $field_data_array): void
    {
        if (!is_array($field_data_array)) {
            return;
        }
        $GLOBALS['issm_fc_pending_fields'] = [
            'form_id' => (int) $form_id,
            'fields' => $field_data_array,
            'entry_id' => is_object($entry) && isset($entry->entry_id) ? (string) $entry->entry_id : '',
        ];
    }

    public static function after_save_entry($form_id, $response): void
    {
        $settings = ISSM_FC_Settings::get();
        if (empty($settings['enabled'])) {
            return;
        }

        $form_id = (int) $form_id;
        $allowed = ISSM_FC_Settings::allowed_form_ids();
        if ($allowed && !in_array((string) $form_id, $allowed, true)) {
            return;
        }

        $pending = $GLOBALS['issm_fc_pending_fields'] ?? null;
        unset($GLOBALS['issm_fc_pending_fields']);
        if (!is_array($pending) || (int) ($pending['form_id'] ?? 0) !== $form_id) {
            // Fallback: if Forminator did not fire before-set, skip quietly.
            error_log(sprintf('[ISSM_FC] missing field bag for form_id=%d — submission not forwarded', $form_id));
            return;
        }

        $extra = [
            'entry_id' => (string) ($pending['entry_id'] ?? ''),
            'page_id' => isset($_POST['page_id']) ? sanitize_text_field(wp_unslash((string) $_POST['page_id'])) : '',
            'current_url' => isset($_POST['current_url']) ? esc_url_raw(wp_unslash((string) $_POST['current_url'])) : '',
            'referer_url' => isset($_POST['referer_url']) ? esc_url_raw(wp_unslash((string) $_POST['referer_url'])) : '',
        ];

        $payload = ISSM_FC_Mapper::build_payload($form_id, $pending['fields'], $extra);
        if (empty($payload['full_name']) || empty($payload['mobile'])) {
            error_log(sprintf('[ISSM_FC] incomplete payload for form_id=%d — not forwarded', $form_id));
            return;
        }

        // Always enqueue first so a crash mid-request cannot silently lose the lead.
        ISSM_FC_Outbox::enqueue($payload, $form_id);
        $request_id = (string) ($payload['request_id'] ?? '');

        // Hold locally until Admissions confirms programme mappings — do not invent codes
        // and do not mark delivery successful without a programme_code when required.
        if (empty($payload['programme_code']) && ISSM_FC_Settings::require_programme_code()) {
            ISSM_FC_Outbox::mark_held($request_id, 'HELD_UNMAPPED_PROGRAMME');
            error_log(sprintf(
                '[ISSM_FC] held_mapping form_id=%d request_id=%s reason=HELD_UNMAPPED_PROGRAMME',
                $form_id,
                $request_id
            ));
            return;
        }

        $result = ISSM_FC_Client::post_lead($payload);
        if ($result['ok']) {
            ISSM_FC_Outbox::mark_delivered($request_id);
            return;
        }

        $error = (string) ($result['error'] ?? 'UNKNOWN');
        if (in_array($error, ['UNKNOWN_PROGRAMME', 'UNKNOWN_OFFERING', 'FAILED_MAPPING'], true)) {
            ISSM_FC_Outbox::mark_held($request_id, $error);
            error_log(sprintf(
                '[ISSM_FC] held_mapping form_id=%d request_id=%s error=%s',
                $form_id,
                $request_id,
                $error
            ));
            return;
        }

        ISSM_FC_Outbox::mark_failure(
            $request_id,
            $error,
            !empty($result['retryable']),
            1
        );
        error_log(sprintf(
            '[ISSM_FC] immediate post failed form_id=%d request_id=%s status=%d error=%s retryable=%s',
            $form_id,
            $request_id,
            (int) $result['status'],
            $error,
            !empty($result['retryable']) ? 'yes' : 'no'
        ));
    }

    /** Placeholder to document that we do not alter Forminator mail. */
    public static function noop_keep_mail($mail): void
    {
        // Intentionally empty — existing Forminator notifications remain unchanged.
    }
}
