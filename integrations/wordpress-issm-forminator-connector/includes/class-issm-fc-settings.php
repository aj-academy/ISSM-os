<?php
if (!defined('ABSPATH')) {
    exit;
}

/**
 * Admin settings: institution id, API base URL, API key, allowed Forminator form IDs.
 * API key is stored in wp_options (autoload=no) and never printed to the frontend.
 */
final class ISSM_FC_Settings
{
    public static function init(): void
    {
        add_action('admin_menu', [self::class, 'menu']);
        add_action('admin_init', [self::class, 'register']);
    }

    public static function defaults(): array
    {
        return [
            'enabled' => 0,
            'api_base_url' => '',
            'institution_id' => '',
            'api_key' => '',
            'form_ids' => '2313,2255',
            // Optional: only after Admissions confirms REAL programme codes.
            // Do not map Forminator "one" to synthetic QA programmes.
            'programme_value_map' => '',
            'default_programme_code' => '',
            // false = programme-neutral leads (programme_id null; interest in message).
            'require_programme_code' => 0,
            'timeout_seconds' => 8,
            'require_https' => 1,
        ];
    }

    public static function require_programme_code(): bool
    {
        return !empty(self::get()['require_programme_code']);
    }

    public static function get(): array
    {
        $stored = get_option(ISSM_FC_OPTION, []);
        if (!is_array($stored)) {
            $stored = [];
        }
        return array_merge(self::defaults(), $stored);
    }

    public static function menu(): void
    {
        add_options_page(
            'ISSM CRM Connector',
            'ISSM CRM Connector',
            'manage_options',
            'issm-fc-connector',
            [self::class, 'render']
        );
    }

    public static function register(): void
    {
        register_setting('issm_fc_group', ISSM_FC_OPTION, [
            'type' => 'array',
            'sanitize_callback' => [self::class, 'sanitize'],
            'default' => self::defaults(),
            'show_in_rest' => false,
            // Keep API key out of the autoloaded options cache.
            'autoload' => false,
        ]);
    }

    public static function sanitize($input): array
    {
        $current = self::get();
        $out = self::defaults();
        if (!is_array($input)) {
            return $current;
        }
        $out['enabled'] = empty($input['enabled']) ? 0 : 1;
        $out['api_base_url'] = esc_url_raw(trim((string) ($input['api_base_url'] ?? '')));
        $out['institution_id'] = sanitize_text_field((string) ($input['institution_id'] ?? ''));
        $new_key = trim((string) ($input['api_key'] ?? ''));
        // Blank key field keeps the existing secret (rotation-safe UI).
        $out['api_key'] = $new_key !== '' ? $new_key : (string) ($current['api_key'] ?? '');
        $out['form_ids'] = sanitize_text_field((string) ($input['form_ids'] ?? ''));
        $out['programme_value_map'] = sanitize_textarea_field((string) ($input['programme_value_map'] ?? ''));
        $out['default_programme_code'] = sanitize_text_field((string) ($input['default_programme_code'] ?? ''));
        $out['require_programme_code'] = empty($input['require_programme_code']) ? 0 : 1;
        $timeout = (int) ($input['timeout_seconds'] ?? 8);
        $out['timeout_seconds'] = max(3, min(20, $timeout));
        $out['require_https'] = empty($input['require_https']) ? 0 : 1;
        return $out;
    }

    public static function allowed_form_ids(): array
    {
        $raw = self::get()['form_ids'] ?? '';
        $ids = array_filter(array_map('trim', explode(',', (string) $raw)));
        return array_values(array_unique($ids));
    }

    public static function programme_map(): array
    {
        $map = [];
        $lines = preg_split('/\r\n|\r|\n/', (string) (self::get()['programme_value_map'] ?? '')) ?: [];
        foreach ($lines as $line) {
            $line = trim($line);
            if ($line === '' || strpos($line, '=') === false) {
                continue;
            }
            [$from, $to] = array_map('trim', explode('=', $line, 2));
            if ($from !== '' && $to !== '') {
                $map[$from] = $to;
            }
        }
        return $map;
    }

    public static function render(): void
    {
        if (!current_user_can('manage_options')) {
            return;
        }
        $s = self::get();
        $has_key = !empty($s['api_key']);
        ?>
        <div class="wrap">
            <h1>ISSM Forminator → CRM Connector</h1>
            <p>Server-side only. The API key is never exposed to page HTML or JavaScript.</p>
            <form method="post" action="options.php">
                <?php settings_fields('issm_fc_group'); ?>
                <table class="form-table" role="presentation">
                    <tr>
                        <th scope="row">Enable forwarding</th>
                        <td><label><input type="checkbox" name="<?php echo esc_attr(ISSM_FC_OPTION); ?>[enabled]" value="1" <?php checked($s['enabled'], 1); ?> /> Forward Forminator submissions to ISSM</label></td>
                    </tr>
                    <tr>
                        <th scope="row">ISSM API base URL</th>
                        <td><input type="url" class="regular-text" name="<?php echo esc_attr(ISSM_FC_OPTION); ?>[api_base_url]" value="<?php echo esc_attr($s['api_base_url']); ?>" placeholder="https://your-app.example.com" />
                        <p class="description">Origin only (no path). Endpoint becomes <code>/api/public/admissions/leads/{institutionId}</code>.</p></td>
                    </tr>
                    <tr>
                        <th scope="row">Institution ID</th>
                        <td><input type="text" class="regular-text" name="<?php echo esc_attr(ISSM_FC_OPTION); ?>[institution_id]" value="<?php echo esc_attr($s['institution_id']); ?>" /></td>
                    </tr>
                    <tr>
                        <th scope="row">API key</th>
                        <td><input type="password" class="regular-text" name="<?php echo esc_attr(ISSM_FC_OPTION); ?>[api_key]" value="" autocomplete="new-password" placeholder="<?php echo $has_key ? '•••• saved — leave blank to keep' : 'issm_wl_…'; ?>" />
                        <p class="description">Paste a new key to rotate. Leave blank to keep the current key.</p></td>
                    </tr>
                    <tr>
                        <th scope="row">Forminator form IDs</th>
                        <td><input type="text" class="regular-text" name="<?php echo esc_attr(ISSM_FC_OPTION); ?>[form_ids]" value="<?php echo esc_attr($s['form_ids']); ?>" />
                        <p class="description">Comma-separated. Observed on issm.in: homepage popup <code>2313</code>, enquiry brochure <code>2255</code>.</p></td>
                    </tr>
                    <tr>
                        <th scope="row">Programme value map</th>
                        <td><textarea class="large-text code" rows="4" name="<?php echo esc_attr(ISSM_FC_OPTION); ?>[programme_value_map]"><?php echo esc_textarea($s['programme_value_map']); ?></textarea>
                        <p class="description">Optional. Maps Forminator values to real ISSM <code>programme_code</code> only after Admissions confirms (e.g. <code>one=REAL_MBA_CODE</code>). Leave empty for programme-neutral leads; Forminator <code>one</code> is recorded as MBA interest in the enquiry message.</p></td>
                    </tr>
                    <tr>
                        <th scope="row">Default programme code</th>
                        <td><input type="text" class="regular-text" name="<?php echo esc_attr(ISSM_FC_OPTION); ?>[default_programme_code]" value="<?php echo esc_attr((string) ($s['default_programme_code'] ?? '')); ?>" />
                        <p class="description">Optional. Do not use synthetic QA programme codes as if they were real ISSM programmes.</p></td>
                    </tr>
                    <tr>
                        <th scope="row">Require programme code</th>
                        <td><label><input type="checkbox" name="<?php echo esc_attr(ISSM_FC_OPTION); ?>[require_programme_code]" value="1" <?php checked(!empty($s['require_programme_code']), true); ?> /> Hold submissions when programme_code is missing (off by default — capture lead first)</label></td>
                    </tr>
                    <tr>
                        <th scope="row">HTTP timeout (seconds)</th>
                        <td><input type="number" min="3" max="20" name="<?php echo esc_attr(ISSM_FC_OPTION); ?>[timeout_seconds]" value="<?php echo esc_attr((string) $s['timeout_seconds']); ?>" /></td>
                    </tr>
                    <tr>
                        <th scope="row">Require HTTPS</th>
                        <td><label><input type="checkbox" name="<?php echo esc_attr(ISSM_FC_OPTION); ?>[require_https]" value="1" <?php checked($s['require_https'], 1); ?> /> Refuse non-HTTPS API base URLs</label></td>
                    </tr>
                </table>
                <?php submit_button('Save settings'); ?>
            </form>
            <p><strong>Outbox:</strong> failed temporary deliveries are retried by WP-Cron up to <?php echo (int) ISSM_FC_MAX_ATTEMPTS; ?> attempts. Check Tools → Site Health / cron if retries stall.</p>
        </div>
        <?php
    }
}
