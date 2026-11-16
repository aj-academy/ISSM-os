<?php
if (!defined('ABSPATH')) {
    exit;
}

/**
 * HTTPS client for the ISSM public Website Lead API.
 */
final class ISSM_FC_Client
{
    /**
     * @return array{ok:bool,status:int,retryable:bool,body:array,error:?string}
     */
    public static function post_lead(array $payload): array
    {
        $settings = ISSM_FC_Settings::get();
        $base = rtrim((string) $settings['api_base_url'], '/');
        $institution = trim((string) $settings['institution_id']);
        $api_key = (string) $settings['api_key'];

        if ($base === '' || $institution === '' || $api_key === '') {
            return [
                'ok' => false,
                'status' => 0,
                'retryable' => false,
                'body' => [],
                'error' => 'NOT_CONFIGURED',
            ];
        }

        if (!empty($settings['require_https']) && stripos($base, 'https://') !== 0) {
            return [
                'ok' => false,
                'status' => 0,
                'retryable' => false,
                'body' => [],
                'error' => 'HTTPS_REQUIRED',
            ];
        }

        $url = $base . '/api/public/admissions/leads/' . rawurlencode($institution);
        $request_id = isset($payload['request_id']) ? (string) $payload['request_id'] : '';

        // Strip local-only keys (e.g. _programme_raw) before CRM POST.
        $outbound = $payload;
        foreach (array_keys($outbound) as $key) {
            if (is_string($key) && str_starts_with($key, '_')) {
                unset($outbound[$key]);
            }
        }

        $response = wp_remote_post($url, [
            'timeout' => (int) $settings['timeout_seconds'],
            'headers' => [
                'Content-Type' => 'application/json',
                'Accept' => 'application/json',
                'X-ISSM-Lead-Key' => $api_key,
                'Idempotency-Key' => $request_id,
                'User-Agent' => 'ISSM-Forminator-Connector/' . ISSM_FC_VERSION,
            ],
            'body' => wp_json_encode($outbound),
            'data_format' => 'body',
        ]);

        if (is_wp_error($response)) {
            return [
                'ok' => false,
                'status' => 0,
                'retryable' => true,
                'body' => [],
                'error' => 'TRANSPORT:' . $response->get_error_code(),
            ];
        }

        $status = (int) wp_remote_retrieve_response_code($response);
        $raw = (string) wp_remote_retrieve_body($response);
        $body = json_decode($raw, true);
        if (!is_array($body)) {
            $body = [];
        }

        $ok = $status >= 200 && $status < 300 && !empty($body['ok']);
        $retryable = in_array($status, [0, 408, 425, 429, 500, 502, 503, 504], true)
            || (($body['reason'] ?? '') === 'TEMPORARILY_UNAVAILABLE');

        // Auth / validation failures must not loop forever.
        if (in_array($status, [400, 401, 403, 404, 413], true)) {
            $retryable = false;
        }

        return [
            'ok' => $ok,
            'status' => $status,
            'retryable' => !$ok && $retryable,
            'body' => $body,
            'error' => $ok ? null : (string) ($body['reason'] ?? ('HTTP_' . $status)),
        ];
    }
}
