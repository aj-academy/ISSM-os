<?php
/**
 * ISSM website → Admissions CRM LEAD bridge (lead-capture only).
 *
 * - POST /api/public/admissions/leads/{institutionId}
 * - Header X-ISSM-Lead-Key
 * - Does NOT call the Applications API
 * - Does NOT modify payment gateway / callback scripts
 * - Wire into applicationprocess.php AFTER durable applied_students INSERT,
 *   BEFORE the existing payment redirect — never block redirect on CRM failure
 *
 * Unmapped Malaysia/Alagappa programmes are held locally (not marked delivered).
 */

if (!defined('ISSM_LEAD_BRIDGE_LOADED')) {
    define('ISSM_LEAD_BRIDGE_LOADED', true);
}
if (!defined('ISSM_LEAD_BRIDGE_VERSION')) {
    define('ISSM_LEAD_BRIDGE_VERSION', '1.1.0');
}

function issm_lead_bridge_set_http_transport($transport): void
{
    $GLOBALS['issm_lead_bridge_http_transport'] = $transport;
}

function issm_lead_bridge_reset_http_transport(): void
{
    unset($GLOBALS['issm_lead_bridge_http_transport']);
}

/**
 * @param array $post Typically $_POST from Application.php
 * @param string $externalId Prefer $applicationRefNo (ISSMAPPREG…)
 * @param array|null $config
 * @return array{ok:bool,status:int,retryable:bool,held:bool,error:?string,body:array}
 */
function issm_lead_bridge_forward(array $post, string $externalId = '', ?array $config = null): array
{
    $config = $config ?? issm_lead_bridge_load_config();
    if (empty($config['enabled'])) {
        return ['ok' => false, 'status' => 0, 'retryable' => false, 'held' => false, 'error' => 'DISABLED', 'body' => []];
    }

    $mapped = issm_lead_bridge_map_payload($post, $externalId, $config);
    if (!empty($mapped['error']) && empty($mapped['payload'])) {
        return [
            'ok' => false,
            'status' => 0,
            'retryable' => false,
            'held' => false,
            'error' => (string) $mapped['error'],
            'body' => [],
        ];
    }

    /** @var array $payload */
    $payload = $mapped['payload'];
    $id = (string) ($payload['request_id'] ?? $externalId);

    if (!empty($mapped['hold'])) {
        issm_lead_bridge_outbox_enqueue($payload, $config, 'held_mapping', (string) $mapped['hold']);
        return [
            'ok' => false,
            'status' => 0,
            'retryable' => false,
            'held' => true,
            'error' => (string) $mapped['hold'],
            'body' => [],
        ];
    }

    issm_lead_bridge_outbox_enqueue($payload, $config, 'pending', null);
    $result = issm_lead_bridge_post($payload, $config);
    if ($result['ok']) {
        issm_lead_bridge_outbox_mark($id, 'delivered', null, $config, 1);
    } elseif (!empty($result['hold'])) {
        issm_lead_bridge_outbox_mark($id, 'held_mapping', (string) ($result['error'] ?? 'HELD'), $config, 1);
        $result['held'] = true;
    } else {
        issm_lead_bridge_outbox_mark(
            $id,
            !empty($result['retryable']) ? 'pending' : 'failed',
            (string) ($result['error'] ?? 'UNKNOWN'),
            $config,
            1
        );
        if (empty($result['ok'])) {
            error_log(sprintf(
                '[ISSM_LEAD_BRIDGE] forward failed status=%d error=%s retryable=%s',
                (int) $result['status'],
                (string) ($result['error'] ?? 'UNKNOWN'),
                !empty($result['retryable']) ? 'yes' : 'no'
            ));
        }
    }
    $result['held'] = !empty($result['held']);
    return $result;
}

function issm_lead_bridge_load_config(): array
{
    $path = getenv('ISSM_LEAD_BRIDGE_CONFIG') ?: (__DIR__ . '/config.php');
    if (!is_file($path)) {
        return ['enabled' => false];
    }
    $config = require $path;
    return is_array($config) ? $config : ['enabled' => false];
}

function issm_lead_bridge_normalize_mobile(string $value): string
{
    $digits = preg_replace('/\D+/', '', $value) ?? '';
    if (str_starts_with($digits, '00')) {
        $digits = substr($digits, 2);
    }
    if (strlen($digits) === 12 && str_starts_with($digits, '91')) {
        return substr($digits, 2);
    }
    if (strlen($digits) === 11 && str_starts_with($digits, '0')) {
        return substr($digits, 1);
    }
    return $digits;
}

function issm_lead_bridge_normalize_email(string $value): string
{
    return strtolower(trim($value));
}

/**
 * @return array{payload?:array,error?:string,hold?:string}
 */
function issm_lead_bridge_map_payload(array $post, string $externalId, array $config): array
{
    $university = trim((string) ($post['location2'] ?? ''));
    if ($university === 'null') {
        $university = '';
    }

    $programmeMap = is_array($config['university_to_programme_code'] ?? null)
        ? $config['university_to_programme_code']
        : [];

    $first = trim((string) ($post['firstname'] ?? ($post['first_name'] ?? '')));
    $last = trim((string) ($post['admlstname'] ?? ($post['last_name'] ?? '')));
    $email = issm_lead_bridge_normalize_email((string) ($post['Admemail'] ?? ($post['email'] ?? '')));
    $mobile = issm_lead_bridge_normalize_mobile((string) ($post['admMblNumber'] ?? ($post['mobile'] ?? '')));

    if ($first === '' || $last === '') {
        return ['error' => 'MISSING_NAME'];
    }
    if ($mobile === '' || strlen($mobile) < 10 || strlen($mobile) > 15) {
        return ['error' => 'INVALID_MOBILE'];
    }
    if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
        return ['error' => 'INVALID_EMAIL'];
    }

    $id = trim($externalId);
    if ($id === '') {
        $material = implode('|', [$email, $mobile, $first, gmdate('Y-m-d')]);
        $id = 'app-reg-lead-' . substr(hash('sha256', $material), 0, 24);
    }

    $fullName = trim($first . ' ' . $last);
    // University interest is attribution metadata — never invent a CRM programme_code.
    $universityInterest = $university !== '' ? ('University interest: ' . $university) : null;
    $messageParts = [
        'Website application registration (lead capture; programme may be confirmed later by Admissions).',
        $universityInterest,
        trim((string) ($post['degree'] ?? '')) !== '' ? ('Degree: ' . trim((string) $post['degree'])) : null,
        trim((string) ($post['location'] ?? '')) !== '' ? ('Exam centre: ' . trim((string) $post['location'])) : null,
        'Registration ref: ' . $id,
    ];
    $message = implode(' ', array_values(array_filter($messageParts)));

    $payload = [
        'request_id' => $id,
        'external_submission_id' => $id,
        'full_name' => $fullName,
        'first_name' => $first,
        'last_name' => $last,
        'email' => $email,
        'mobile' => $mobile,
        'message' => $message,
        'form_id' => 'Application.php',
        'enquiry_type' => 'application_registration',
        'landing_page' => (string) ($config['landing_page'] ?? 'https://issm.in/Application.php'),
        'campus' => $university,
        'submitted_at' => gmdate('c'),
    ];

    if (array_key_exists('consent_given', $post) || array_key_exists('consent', $post)) {
        $raw = $post['consent_given'] ?? $post['consent'];
        $payload['consent_given'] = !($raw === false || $raw === 0 || $raw === '0' || $raw === 'false' || $raw === 'no' || $raw === '');
        $payload['consent_timestamp'] = gmdate('c');
    }

    // Optional explicit programme_code only when operator-configured map/default is set.
    // Default: omit programme_code so CRM creates an unassigned-programme lead.
    $programme = '';
    if ($university !== '' && isset($programmeMap[$university]) && trim((string) $programmeMap[$university]) !== '') {
        $programme = trim((string) $programmeMap[$university]);
    } elseif (!empty($post['programme_code'])) {
        $programme = trim((string) $post['programme_code']);
    } elseif (!empty($config['default_programme_code'])) {
        $programme = trim((string) $config['default_programme_code']);
    }

    // require_programme_code defaults FALSE (programme-neutral lead capture).
    $requireProgramme = !empty($config['require_programme_code']);
    if ($programme !== '') {
        $payload['programme_code'] = $programme;
    } elseif ($requireProgramme) {
        foreach ($payload as $k => $v) {
            if ($v === '' || $v === null) {
                unset($payload[$k]);
            }
        }
        return [
            'payload' => $payload,
            'hold' => 'HELD_UNMAPPED_PROGRAMME',
        ];
    }

    foreach ($payload as $k => $v) {
        if ($v === '' || $v === null) {
            unset($payload[$k]);
        }
    }
    return ['payload' => $payload];
}

function issm_lead_bridge_post(array $payload, array $config): array
{
    $base = rtrim((string) ($config['api_base_url'] ?? ''), '/');
    $institution = trim((string) ($config['institution_id'] ?? ''));
    $apiKey = (string) ($config['api_key'] ?? '');
    if ($base === '' || $institution === '' || $apiKey === '') {
        return ['ok' => false, 'status' => 0, 'retryable' => false, 'held' => false, 'error' => 'NOT_CONFIGURED', 'body' => []];
    }
    if (!empty($config['require_https']) && stripos($base, 'https://') !== 0) {
        return ['ok' => false, 'status' => 0, 'retryable' => false, 'held' => false, 'error' => 'HTTPS_REQUIRED', 'body' => []];
    }

    $url = $base . '/api/public/admissions/leads/' . rawurlencode($institution);
    $requestId = (string) ($payload['request_id'] ?? $payload['external_submission_id'] ?? '');
    $timeout = max(3, min(20, (int) ($config['timeout_seconds'] ?? 8)));
    $headers = [
        'Content-Type: application/json',
        'Accept: application/json',
        'X-ISSM-Lead-Key: ' . $apiKey,
        'Idempotency-Key: ' . $requestId,
        'User-Agent: ISSM-Website-Lead-Bridge/' . ISSM_LEAD_BRIDGE_VERSION,
    ];
    $bodyJson = json_encode($payload);
    if ($bodyJson === false) {
        return ['ok' => false, 'status' => 0, 'retryable' => false, 'held' => false, 'error' => 'ENCODE_FAILED', 'body' => []];
    }

    $transport = $GLOBALS['issm_lead_bridge_http_transport'] ?? null;
    if (is_callable($transport)) {
        $tr = $transport($url, $headers, $bodyJson, $timeout);
        $status = (int) ($tr['status'] ?? 0);
        $raw = (string) ($tr['raw'] ?? '');
        $errno = (int) ($tr['errno'] ?? 0);
        if ($errno) {
            return [
                'ok' => false,
                'status' => 0,
                'retryable' => true,
                'held' => false,
                'error' => 'TRANSPORT:' . ($tr['error'] ?? (string) $errno),
                'body' => [],
            ];
        }
    } else {
        if (!function_exists('curl_init')) {
            return ['ok' => false, 'status' => 0, 'retryable' => false, 'held' => false, 'error' => 'CURL_MISSING', 'body' => []];
        }
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_POSTFIELDS => $bodyJson,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => $timeout,
        ]);
        $raw = curl_exec($ch);
        $errno = curl_errno($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        if ($errno) {
            return ['ok' => false, 'status' => 0, 'retryable' => true, 'held' => false, 'error' => 'TRANSPORT:' . $errno, 'body' => []];
        }
        $raw = (string) $raw;
    }

    $body = json_decode($raw, true);
    if (!is_array($body)) {
        $body = [];
    }
    $ok = $status >= 200 && $status < 300 && !empty($body['ok']);
    $reason = (string) ($body['reason'] ?? ('HTTP_' . $status));
    $retryable = in_array($status, [0, 408, 425, 429, 500, 502, 503, 504], true);
    if (in_array($status, [400, 401, 403, 404, 409, 413, 422], true)) {
        $retryable = false;
    }
    $hold = !$ok && in_array($reason, ['UNKNOWN_PROGRAMME', 'UNKNOWN_OFFERING', 'FAILED_MAPPING'], true);
    return [
        'ok' => $ok,
        'status' => $status,
        'retryable' => !$ok && $retryable,
        'held' => $hold,
        'hold' => $hold,
        'error' => $ok ? null : $reason,
        'body' => $body,
    ];
}

function issm_lead_bridge_outbox_path(array $config): string
{
    return (string) ($config['outbox_path'] ?? '');
}

function issm_lead_bridge_outbox_enqueue(array $payload, array $config, string $status = 'pending', ?string $error = null): void
{
    $path = issm_lead_bridge_outbox_path($config);
    $id = (string) ($payload['request_id'] ?? '');
    if ($path === '' || $id === '') {
        return;
    }
    $dir = dirname($path);
    if (!is_dir($dir)) {
        @mkdir($dir, 0700, true);
    }
    $line = json_encode([
        'id' => $id,
        'status' => $status,
        'attempts' => 0,
        'error' => $error,
        'payload' => $payload,
        'updated_at' => gmdate('c'),
        'marker' => false,
    ], JSON_UNESCAPED_SLASHES);
    if ($line !== false) {
        file_put_contents($path, $line . PHP_EOL, FILE_APPEND | LOCK_EX);
    }
}

function issm_lead_bridge_outbox_mark(
    string $id,
    string $status,
    ?string $error,
    array $config,
    int $attempts = 0
): void {
    if ($id === '') {
        return;
    }
    $path = issm_lead_bridge_outbox_path($config);
    if ($path === '') {
        return;
    }
    $line = json_encode([
        'id' => $id,
        'status' => $status,
        'error' => $error,
        'attempts' => $attempts,
        'updated_at' => gmdate('c'),
        'marker' => true,
    ], JSON_UNESCAPED_SLASHES);
    if ($line !== false) {
        file_put_contents($path, $line . PHP_EOL, FILE_APPEND | LOCK_EX);
    }
}

/**
 * Retry pending outbox rows (transient CRM/network failures only).
 *
 * @return array{processed:int,delivered:int,failed:int,pending:int,held:int}
 */
function issm_lead_bridge_process_outbox(?array $config = null): array
{
    $config = $config ?? issm_lead_bridge_load_config();
    $stats = ['processed' => 0, 'delivered' => 0, 'failed' => 0, 'pending' => 0, 'held' => 0];
    if (empty($config['enabled'])) {
        return $stats;
    }
    $path = issm_lead_bridge_outbox_path($config);
    if ($path === '' || !is_file($path)) {
        return $stats;
    }
    $maxAttempts = max(1, (int) ($config['max_attempts'] ?? 8));
    $lines = file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    if (!is_array($lines)) {
        return $stats;
    }

    /** @var array<string,array> $latest */
    $latest = [];
    foreach ($lines as $line) {
        $row = json_decode($line, true);
        if (!is_array($row) || empty($row['id'])) {
            continue;
        }
        $id = (string) $row['id'];
        $latest[$id] = array_merge($latest[$id] ?? [], $row);
    }

    foreach ($latest as $id => $row) {
        $status = (string) ($row['status'] ?? 'pending');
        if ($status === 'held_mapping') {
            $stats['held']++;
            continue;
        }
        if ($status !== 'pending') {
            continue;
        }
        $payload = $row['payload'] ?? null;
        if (!is_array($payload)) {
            foreach ($lines as $line) {
                $prev = json_decode($line, true);
                if (is_array($prev) && ($prev['id'] ?? '') === $id && !empty($prev['payload']) && is_array($prev['payload'])) {
                    $payload = $prev['payload'];
                    break;
                }
            }
        }
        if (!is_array($payload)) {
            issm_lead_bridge_outbox_mark($id, 'failed', 'BAD_PAYLOAD', $config, (int) ($row['attempts'] ?? 0) + 1);
            $stats['processed']++;
            $stats['failed']++;
            continue;
        }
        $attempts = (int) ($row['attempts'] ?? 0) + 1;
        $stats['processed']++;
        $result = issm_lead_bridge_post($payload, $config);
        if ($result['ok']) {
            issm_lead_bridge_outbox_mark($id, 'delivered', null, $config, $attempts);
            $stats['delivered']++;
        } elseif (!empty($result['hold'])) {
            issm_lead_bridge_outbox_mark($id, 'held_mapping', (string) ($result['error'] ?? 'HELD'), $config, $attempts);
            $stats['held']++;
        } elseif (empty($result['retryable']) || $attempts >= $maxAttempts) {
            issm_lead_bridge_outbox_mark($id, 'failed', (string) ($result['error'] ?? 'UNKNOWN'), $config, $attempts);
            $stats['failed']++;
        } else {
            issm_lead_bridge_outbox_mark($id, 'pending', (string) ($result['error'] ?? 'UNKNOWN'), $config, $attempts);
            $stats['pending']++;
        }
    }
    return $stats;
}

/**
 * After Admissions confirms university→programme_code maps, re-apply mappings to held rows
 * and attempt delivery. Does not invent codes.
 *
 * @return array{released:int,delivered:int,still_held:int,failed:int}
 */
function issm_lead_bridge_release_held_mappings(?array $config = null): array
{
    $config = $config ?? issm_lead_bridge_load_config();
    $stats = ['released' => 0, 'delivered' => 0, 'still_held' => 0, 'failed' => 0];
    if (empty($config['enabled'])) {
        return $stats;
    }
    $path = issm_lead_bridge_outbox_path($config);
    if ($path === '' || !is_file($path)) {
        return $stats;
    }
    $programmeMap = is_array($config['university_to_programme_code'] ?? null)
        ? $config['university_to_programme_code']
        : [];
    $lines = file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    if (!is_array($lines)) {
        return $stats;
    }
    /** @var array<string,array> $latest */
    $latest = [];
    foreach ($lines as $line) {
        $row = json_decode($line, true);
        if (!is_array($row) || empty($row['id'])) {
            continue;
        }
        $latest[(string) $row['id']] = array_merge($latest[(string) $row['id']] ?? [], $row);
    }

    foreach ($latest as $id => $row) {
        if (($row['status'] ?? '') !== 'held_mapping') {
            continue;
        }
        $payload = $row['payload'] ?? null;
        if (!is_array($payload)) {
            foreach ($lines as $line) {
                $prev = json_decode($line, true);
                if (is_array($prev) && ($prev['id'] ?? '') === $id && !empty($prev['payload'])) {
                    $payload = $prev['payload'];
                    break;
                }
            }
        }
        if (!is_array($payload)) {
            $stats['failed']++;
            continue;
        }
        $campus = trim((string) ($payload['campus'] ?? ''));
        $code = '';
        if ($campus !== '' && isset($programmeMap[$campus]) && trim((string) $programmeMap[$campus]) !== '') {
            $code = trim((string) $programmeMap[$campus]);
        } elseif (!empty($config['default_programme_code'])) {
            $code = trim((string) $config['default_programme_code']);
        }
        if ($code === '') {
            $stats['still_held']++;
            continue;
        }
        $payload['programme_code'] = $code;
        $stats['released']++;
        $result = issm_lead_bridge_post($payload, $config);
        if ($result['ok']) {
            // Rewrite enqueue payload with programme then mark delivered.
            issm_lead_bridge_outbox_enqueue($payload, $config, 'pending', null);
            issm_lead_bridge_outbox_mark($id, 'delivered', null, $config, (int) ($row['attempts'] ?? 0) + 1);
            $stats['delivered']++;
        } elseif (!empty($result['hold'])) {
            issm_lead_bridge_outbox_enqueue($payload, $config, 'held_mapping', (string) ($result['error'] ?? 'HELD'));
            $stats['still_held']++;
        } else {
            issm_lead_bridge_outbox_enqueue($payload, $config, !empty($result['retryable']) ? 'pending' : 'failed', (string) ($result['error'] ?? 'UNKNOWN'));
            if (empty($result['retryable'])) {
                $stats['failed']++;
            }
        }
    }
    return $stats;
}
