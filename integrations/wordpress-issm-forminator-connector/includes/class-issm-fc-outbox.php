<?php
if (!defined('ABSPATH')) {
    exit;
}

/**
 * Bounded server-side submission outbox.
 * Retries temporary API/network failures via WP-Cron. No unlimited loop.
 */
final class ISSM_FC_Outbox
{
    public static function table_name(): string
    {
        global $wpdb;
        return $wpdb->prefix . ISSM_FC_OUTBOX_TABLE;
    }

    public static function activate(): void
    {
        global $wpdb;
        $table = self::table_name();
        $charset = $wpdb->get_charset_collate();
        $sql = "CREATE TABLE {$table} (
            id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
            request_id varchar(191) NOT NULL,
            form_id bigint(20) unsigned NOT NULL DEFAULT 0,
            payload longtext NOT NULL,
            status varchar(32) NOT NULL DEFAULT 'pending',
            attempts int unsigned NOT NULL DEFAULT 0,
            last_error varchar(255) NULL,
            next_attempt_at datetime NOT NULL,
            created_at datetime NOT NULL,
            updated_at datetime NOT NULL,
            PRIMARY KEY  (id),
            UNIQUE KEY request_id (request_id),
            KEY status_next (status, next_attempt_at)
        ) {$charset};";
        require_once ABSPATH . 'wp-admin/includes/upgrade.php';
        dbDelta($sql);

        if (!wp_next_scheduled('issm_fc_process_outbox')) {
            wp_schedule_event(time() + 60, 'issm_fc_five_minutes', 'issm_fc_process_outbox');
        }
    }

    public static function deactivate(): void
    {
        $timestamp = wp_next_scheduled('issm_fc_process_outbox');
        if ($timestamp) {
            wp_unschedule_event($timestamp, 'issm_fc_process_outbox');
        }
    }

    public static function init(): void
    {
        add_filter('cron_schedules', static function ($schedules) {
            $schedules['issm_fc_five_minutes'] = [
                'interval' => 300,
                'display' => 'Every five minutes (ISSM FC)',
            ];
            return $schedules;
        });
        add_action('issm_fc_process_outbox', [self::class, 'process_due']);
        if (!wp_next_scheduled('issm_fc_process_outbox')) {
            wp_schedule_event(time() + 120, 'issm_fc_five_minutes', 'issm_fc_process_outbox');
        }
    }

    public static function enqueue(array $payload, int $form_id): void
    {
        global $wpdb;
        $request_id = isset($payload['request_id']) ? (string) $payload['request_id'] : '';
        if ($request_id === '') {
            return;
        }
        $now = gmdate('Y-m-d H:i:s');
        $wpdb->replace(self::table_name(), [
            'request_id' => substr($request_id, 0, 191),
            'form_id' => $form_id,
            'payload' => wp_json_encode($payload),
            'status' => 'pending',
            'attempts' => 0,
            'last_error' => null,
            'next_attempt_at' => $now,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
    }

    public static function mark_delivered(string $request_id): void
    {
        global $wpdb;
        $wpdb->update(
            self::table_name(),
            [
                'status' => 'delivered',
                'last_error' => null,
                'updated_at' => gmdate('Y-m-d H:i:s'),
            ],
            ['request_id' => $request_id],
            ['%s', '%s', '%s'],
            ['%s']
        );
    }

    public static function mark_failure(string $request_id, string $error, bool $retryable, int $attempts): void
    {
        global $wpdb;
        $status = (!$retryable || $attempts >= ISSM_FC_MAX_ATTEMPTS) ? 'failed' : 'pending';
        $delay_minutes = min(60, (int) pow(2, max(0, $attempts - 1)));
        $next = gmdate('Y-m-d H:i:s', time() + ($delay_minutes * 60));
        $wpdb->update(
            self::table_name(),
            [
                'status' => $status,
                'attempts' => $attempts,
                'last_error' => substr($error, 0, 255),
                'next_attempt_at' => $next,
                'updated_at' => gmdate('Y-m-d H:i:s'),
            ],
            ['request_id' => $request_id],
            ['%s', '%d', '%s', '%s', '%s'],
            ['%s']
        );
    }

    /**
     * Keep unmapped / mapping-failed leads safely queued for operator correction.
     * Not auto-retried until released after programme map update.
     */
    public static function mark_held(string $request_id, string $error): void
    {
        global $wpdb;
        $wpdb->update(
            self::table_name(),
            [
                'status' => 'held_mapping',
                'last_error' => substr($error, 0, 255),
                // Far-future next attempt: held until release_held_mappings().
                'next_attempt_at' => gmdate('Y-m-d H:i:s', time() + (86400 * 365)),
                'updated_at' => gmdate('Y-m-d H:i:s'),
            ],
            ['request_id' => $request_id],
            ['%s', '%s', '%s', '%s'],
            ['%s']
        );
    }

    /**
     * Re-apply programme_value_map to held rows and requeue for delivery.
     * Call after Admissions confirms Forminator value → programme_code mappings.
     *
     * @return array{released:int,still_held:int}
     */
    public static function release_held_mappings(): array
    {
        $settings = ISSM_FC_Settings::get();
        if (empty($settings['enabled'])) {
            return ['released' => 0, 'still_held' => 0];
        }
        global $wpdb;
        $table = self::table_name();
        // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
        $rows = $wpdb->get_results(
            $wpdb->prepare("SELECT * FROM {$table} WHERE status = %s ORDER BY id ASC LIMIT 100", 'held_mapping'),
            ARRAY_A
        );
        $stats = ['released' => 0, 'still_held' => 0];
        if (!is_array($rows)) {
            return $stats;
        }
        $map = ISSM_FC_Settings::programme_map();
        $default = trim((string) ($settings['default_programme_code'] ?? ''));
        foreach ($rows as $row) {
            $payload = json_decode((string) $row['payload'], true);
            if (!is_array($payload)) {
                $stats['still_held']++;
                continue;
            }
            $raw = trim((string) ($payload['_programme_raw'] ?? ''));
            $existing = trim((string) ($payload['programme_code'] ?? ''));
            $code = '';
            if ($raw !== '' && isset($map[$raw]) && trim((string) $map[$raw]) !== '') {
                $code = trim((string) $map[$raw]);
            } elseif ($existing !== '') {
                $code = $existing;
            } elseif ($default !== '') {
                $code = $default;
            }
            if ($code === '') {
                $stats['still_held']++;
                continue;
            }
            $payload['programme_code'] = $code;
            $wpdb->update(
                $table,
                [
                    'payload' => wp_json_encode($payload),
                    'status' => 'pending',
                    'last_error' => null,
                    'next_attempt_at' => gmdate('Y-m-d H:i:s'),
                    'updated_at' => gmdate('Y-m-d H:i:s'),
                ],
                ['request_id' => (string) $row['request_id']],
                ['%s', '%s', '%s', '%s', '%s'],
                ['%s']
            );
            $stats['released']++;
        }
        return $stats;
    }

    public static function process_due(): void
    {
        $settings = ISSM_FC_Settings::get();
        if (empty($settings['enabled'])) {
            return;
        }

        global $wpdb;
        $table = self::table_name();
        $now = gmdate('Y-m-d H:i:s');
        // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
        $rows = $wpdb->get_results(
            $wpdb->prepare(
                "SELECT * FROM {$table} WHERE status = %s AND next_attempt_at <= %s AND attempts < %d ORDER BY id ASC LIMIT 20",
                'pending',
                $now,
                ISSM_FC_MAX_ATTEMPTS
            ),
            ARRAY_A
        );
        if (!is_array($rows)) {
            return;
        }

        foreach ($rows as $row) {
            $payload = json_decode((string) $row['payload'], true);
            if (!is_array($payload)) {
                self::mark_failure((string) $row['request_id'], 'BAD_PAYLOAD', false, (int) $row['attempts'] + 1);
                continue;
            }
            $result = ISSM_FC_Client::post_lead($payload);
            $attempts = (int) $row['attempts'] + 1;
            if ($result['ok']) {
                self::mark_delivered((string) $row['request_id']);
                continue;
            }
            self::mark_failure(
                (string) $row['request_id'],
                (string) ($result['error'] ?? 'UNKNOWN'),
                !empty($result['retryable']),
                $attempts
            );
            // Actionable operator log without dumping PII or API keys.
            error_log(sprintf(
                '[ISSM_FC] outbox retry failed request_id=%s status=%d error=%s attempt=%d',
                (string) $row['request_id'],
                (int) $result['status'],
                (string) ($result['error'] ?? 'UNKNOWN'),
                $attempts
            ));
        }
    }
}
