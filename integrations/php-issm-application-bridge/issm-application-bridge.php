<?php
/**
 * ISSM Application.php → Website Application API forwarder (sample).
 *
 * IMPORTANT:
 * - Posts only to /api/public/admissions/applications/{institutionId}
 * - Does NOT post to the Lead API
 * - Does not replace local applicationprocess.php persistence
 * - Requires hosting admin to include after durable local save
 */

if (!defined('ISSM_APP_BRIDGE_LOADED')) {
    define('ISSM_APP_BRIDGE_LOADED', true);
}

/**
 * @param array $post Typically $_POST from selectionForm
 * @param string $externalSubmissionId Stable id from local DB insert when available
 * @param array|null $config Config array or null to load ISSM_APP_BRIDGE_CONFIG path
 * @return array{ok:bool,status:int,retryable:bool,error:?string,body:array}
 */
function issm_application_bridge_forward(array $post, string $externalSubmissionId = '', ?array $config = null): array
{
    $config = $config ?? issm_application_bridge_load_config();
    if (empty($config['enabled'])) {
        return ['ok' => false, 'status' => 0, 'retryable' => false, 'error' => 'DISABLED', 'body' => []];
    }

    $payload = issm_application_bridge_map_payload($post, $externalSubmissionId, $config);
    if ($externalSubmissionId === '' && !empty($payload['external_submission_id'])) {
        $externalSubmissionId = (string) $payload['external_submission_id'];
    }

    issm_application_bridge_outbox_enqueue($payload, $config);

    $result = issm_application_bridge_post($payload, $config);
    if ($result['ok']) {
        issm_application_bridge_outbox_mark($externalSubmissionId, 'delivered', null, $config);
    } else {
        issm_application_bridge_outbox_mark(
            $externalSubmissionId,
            !empty($result['retryable']) ? 'pending' : 'failed',
            (string) ($result['error'] ?? 'UNKNOWN'),
            $config
        );
        error_log(sprintf(
            '[ISSM_APP_BRIDGE] forward failed status=%d error=%s retryable=%s',
            (int) $result['status'],
            (string) ($result['error'] ?? 'UNKNOWN'),
            !empty($result['retryable']) ? 'yes' : 'no'
        ));
    }
    return $result;
}

function issm_application_bridge_load_config(): array
{
    $path = getenv('ISSM_APP_BRIDGE_CONFIG') ?: (__DIR__ . '/config.php');
    if (!is_file($path)) {
        return ['enabled' => false];
    }
    $config = require $path;
    return is_array($config) ? $config : ['enabled' => false];
}

function issm_application_bridge_map_payload(array $post, string $externalSubmissionId, array $config): array
{
    $university = trim((string) ($post['location2'] ?? ''));
    if ($university === 'null') {
        $university = '';
    }

    $programmeMap = is_array($config['university_to_programme_code'] ?? null)
        ? $config['university_to_programme_code']
        : [];
    $offeringMap = is_array($config['university_to_offering_code'] ?? null)
        ? $config['university_to_offering_code']
        : [];

    $id = trim($externalSubmissionId);
    if ($id === '') {
        $material = implode('|', [
            (string) ($post['Admemail'] ?? ''),
            (string) ($post['admMblNumber'] ?? ''),
            (string) ($post['firstname'] ?? ''),
            gmdate('Y-m-d'),
            (string) (microtime(true) * 1000),
        ]);
        $id = 'applicationphp-' . substr(hash('sha256', $material), 0, 24);
    }

    $payload = [
        'external_submission_id' => $id,
        'request_id' => $id,
        'firstname' => trim((string) ($post['firstname'] ?? '')),
        'admlstname' => trim((string) ($post['admlstname'] ?? '')),
        'first_name' => trim((string) ($post['firstname'] ?? '')),
        'last_name' => trim((string) ($post['admlstname'] ?? '')),
        'Admemail' => trim((string) ($post['Admemail'] ?? '')),
        'email' => trim((string) ($post['Admemail'] ?? '')),
        'admMblNumber' => trim((string) ($post['admMblNumber'] ?? '')),
        'mobile' => trim((string) ($post['admMblNumber'] ?? '')),
        'gender' => trim((string) ($post['gender'] ?? '')),
        'degree' => trim((string) ($post['degree'] ?? '')),
        'college' => trim((string) ($post['col_Univ'] ?? '')),
        'address' => trim((string) ($post['Admaddress'] ?? '')),
        'exam_centre_city' => trim((string) ($post['location'] ?? '')),
        'preferred_university' => $university,
        'landing_page' => 'https://issm.in/Application.php',
        'enquiry_type' => 'formal_application',
        'submitted_at' => gmdate('c'),
    ];

    if ($university !== '' && isset($programmeMap[$university]) && $programmeMap[$university] !== '') {
        $payload['programme_code'] = (string) $programmeMap[$university];
    }
    if ($university !== '' && isset($offeringMap[$university]) && $offeringMap[$university] !== '') {
        $payload['offering_code'] = (string) $offeringMap[$university];
    }

    foreach ($payload as $k => $v) {
        if ($v === '' || $v === null || $v === 'null') {
            unset($payload[$k]);
        }
    }
    return $payload;
}

function issm_application_bridge_post(array $payload, array $config): array
{
    $base = rtrim((string) ($config['api_base_url'] ?? ''), '/');
    $institution = trim((string) ($config['institution_id'] ?? ''));
    $apiKey = (string) ($config['api_key'] ?? '');
    if ($base === '' || $institution === '' || $apiKey === '') {
        return ['ok' => false, 'status' => 0, 'retryable' => false, 'error' => 'NOT_CONFIGURED', 'body' => []];
    }
    if (!empty($config['require_https']) && stripos($base, 'https://') !== 0) {
        return ['ok' => false, 'status' => 0, 'retryable' => false, 'error' => 'HTTPS_REQUIRED', 'body' => []];
    }

    $url = $base . '/api/public/admissions/applications/' . rawurlencode($institution);
    $requestId = (string) ($payload['external_submission_id'] ?? $payload['request_id'] ?? '');

    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_HTTPHEADER => [
            'Content-Type: application/json',
            'Accept: application/json',
            'X-ISSM-Application-Key: ' . $apiKey,
            'Idempotency-Key: ' . $requestId,
            'User-Agent: ISSM-Application-Bridge/1.0.0',
        ],
        CURLOPT_POSTFIELDS => json_encode($payload),
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => max(3, min(20, (int) ($config['timeout_seconds'] ?? 8))),
    ]);
    $raw = curl_exec($ch);
    $errno = curl_errno($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($errno) {
        return ['ok' => false, 'status' => 0, 'retryable' => true, 'error' => 'TRANSPORT:' . $errno, 'body' => []];
    }
    $body = json_decode((string) $raw, true);
    if (!is_array($body)) {
        $body = [];
    }
    $ok = $status >= 200 && $status < 300 && !empty($body['ok']);
    $retryable = in_array($status, [0, 408, 425, 429, 500, 502, 503, 504], true);
    if (in_array($status, [400, 401, 403, 404, 409, 413, 422], true)) {
        $retryable = false;
    }
    return [
        'ok' => $ok,
        'status' => $status,
        'retryable' => !$ok && $retryable,
        'error' => $ok ? null : (string) ($body['reason'] ?? ('HTTP_' . $status)),
        'body' => $body,
    ];
}

function issm_application_bridge_outbox_enqueue(array $payload, array $config): void
{
    $path = (string) ($config['outbox_path'] ?? '');
    $id = (string) ($payload['external_submission_id'] ?? '');
    if ($path === '' || $id === '') {
        return;
    }
    $line = json_encode([
        'id' => $id,
        'status' => 'pending',
        'attempts' => 0,
        'payload' => $payload,
        'updated_at' => gmdate('c'),
    ], JSON_UNESCAPED_SLASHES);
    if ($line === false) {
        return;
    }
    file_put_contents($path, $line . PHP_EOL, FILE_APPEND | LOCK_EX);
}

function issm_application_bridge_outbox_mark(string $id, string $status, ?string $error, array $config): void
{
    if ($id === '') {
        return;
    }
    $path = (string) ($config['outbox_path'] ?? '');
    if ($path === '' || !is_file($path)) {
        return;
    }
    // Marker line only — operators can reconcile with a host cron that rewrites the file.
    $line = json_encode([
        'id' => $id,
        'status' => $status,
        'error' => $error,
        'updated_at' => gmdate('c'),
        'marker' => true,
    ], JSON_UNESCAPED_SLASHES);
    if ($line !== false) {
        file_put_contents($path, $line . PHP_EOL, FILE_APPEND | LOCK_EX);
    }
}
