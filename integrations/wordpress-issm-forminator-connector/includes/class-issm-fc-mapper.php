<?php
if (!defined('ABSPATH')) {
    exit;
}

/**
 * Maps Forminator entry fields + request attribution into the ISSM Website Lead JSON contract.
 */
final class ISSM_FC_Mapper
{
    public static function build_payload(int $form_id, array $entry_fields, array $extra = []): array
    {
        $by_name = [];
        foreach ($entry_fields as $field) {
            if (!is_array($field)) {
                continue;
            }
            $name = isset($field['name']) ? (string) $field['name'] : '';
            if ($name === '') {
                continue;
            }
            $value = $field['value'] ?? '';
            if (is_array($value)) {
                $value = implode(', ', array_map('strval', $value));
            }
            $by_name[$name] = is_scalar($value) ? trim((string) $value) : '';
        }

        $programme_raw = $by_name['select-1'] ?? ($by_name['course'] ?? '');
        $map = ISSM_FC_Settings::programme_map();
        $programme = '';
        if ($programme_raw !== '' && isset($map[$programme_raw]) && trim((string) $map[$programme_raw]) !== '') {
            // Only when operator explicitly mapped to a real CRM programme_code.
            $programme = trim((string) $map[$programme_raw]);
        }
        $default = trim((string) (ISSM_FC_Settings::get()['default_programme_code'] ?? ''));
        if ($programme === '' && $default !== '') {
            $programme = $default;
        }

        // Human programme interest (never invent CRM codes). Form 2313 value "one" = MBA.
        $programmeInterest = '';
        if ($programme_raw === 'one' || strcasecmp($programme_raw, 'MBA') === 0) {
            $programmeInterest = 'MBA';
        } elseif ($programme_raw !== '' && $programme === '') {
            $programmeInterest = $programme_raw;
        }

        $consent_raw = $by_name['checkbox-1'] ?? ($by_name['checkbox-1[]'] ?? null);
        $consent_given = null;
        if ($consent_raw !== null && $consent_raw !== '') {
            $consent_given = true;
        } elseif (array_key_exists('checkbox-1', $by_name) || array_key_exists('checkbox-1[]', $by_name)) {
            $consent_given = false;
        }

        $landing = self::first_non_empty([
            $extra['current_url'] ?? null,
            $by_name['current_url'] ?? null,
            isset($_SERVER['HTTP_REFERER']) ? (string) $_SERVER['HTTP_REFERER'] : null,
        ]);
        $referrer = self::first_non_empty([
            $by_name['referer_url'] ?? null,
            $extra['referer_url'] ?? null,
        ]);

        $request_id = sprintf(
            'forminator-%d-%s',
            $form_id,
            self::stable_token($form_id, $by_name, $extra)
        );

        // Observed issm.in forms: 2313 = home enquiry; 2255 = brochure download page.
        // These remain CRM leads — never formal applications.
        $enquiry_type = 'website_enquiry';
        if ($form_id === 2255) {
            $enquiry_type = 'brochure_request';
        } elseif ($form_id === 2313) {
            $enquiry_type = 'home_enquiry';
        }

        $baseMessage = trim((string) ($by_name['textarea-1'] ?? ($by_name['message'] ?? '')));
        if ($programmeInterest !== '') {
            $interestLine = 'Programme interest: ' . $programmeInterest;
            $baseMessage = $baseMessage !== '' ? ($baseMessage . ' | ' . $interestLine) : $interestLine;
        } elseif ($form_id === 2255 && $baseMessage === '') {
            $baseMessage = 'Brochure / general enquiry (programme unassigned).';
        }

        $payload = [
            'request_id' => $request_id,
            'full_name' => $by_name['name-1'] ?? ($by_name['name'] ?? ''),
            'email' => $by_name['email-1'] ?? ($by_name['email'] ?? ''),
            'mobile' => $by_name['phone-2'] ?? ($by_name['phone-1'] ?? ($by_name['phone'] ?? '')),
            'programme_code' => $programme,
            'message' => $baseMessage,
            'form_id' => (string) $form_id,
            'page_id' => isset($extra['page_id']) ? (string) $extra['page_id'] : ($by_name['page_id'] ?? ''),
            'landing_page' => $landing,
            'referrer' => $referrer,
            'submitted_at' => gmdate('c'),
            'enquiry_type' => $enquiry_type,
            'department' => $programmeInterest !== '' ? ('programme_interest:' . $programmeInterest) : '',
        ];
        // Keep raw Forminator value for held-mapping release tooling only (not a CRM programme_code).
        if ($programme_raw !== '') {
            $payload['_programme_raw'] = $programme_raw;
        }

        if ($consent_given !== null) {
            $payload['consent_given'] = $consent_given;
            $payload['consent_timestamp'] = gmdate('c');
        }

        foreach (['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'gclid', 'gbraid', 'wbraid', 'fbclid', 'msclkid'] as $key) {
            $value = self::query_param($key);
            if ($value !== null) {
                $payload[$key] = $value;
            }
        }

        // Drop empties except booleans.
        foreach ($payload as $k => $v) {
            if ($v === '' || $v === null) {
                unset($payload[$k]);
            }
        }

        return $payload;
    }

    private static function first_non_empty(array $candidates): string
    {
        foreach ($candidates as $c) {
            if (is_string($c) && trim($c) !== '') {
                return trim($c);
            }
        }
        return '';
    }

    private static function query_param(string $key): ?string
    {
        if (!isset($_GET[$key])) {
            return null;
        }
        $value = sanitize_text_field(wp_unslash((string) $_GET[$key]));
        return $value !== '' ? substr($value, 0, 200) : null;
    }

    private static function stable_token(int $form_id, array $by_name, array $extra): string
    {
        if (!empty($extra['entry_id'])) {
            return 'entry-' . preg_replace('/[^a-zA-Z0-9_-]/', '', (string) $extra['entry_id']);
        }
        $material = implode('|', [
            (string) $form_id,
            $by_name['email-1'] ?? '',
            $by_name['phone-2'] ?? ($by_name['phone-1'] ?? ''),
            $by_name['name-1'] ?? '',
            gmdate('Y-m-d'),
            (string) (microtime(true) * 1000),
        ]);
        return substr(hash('sha256', $material), 0, 24);
    }
}
