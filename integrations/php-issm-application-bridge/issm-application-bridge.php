<?php
/**
 * ISSM Application.php → Website Application API forwarder.
 *
 * IMPORTANT:
 * - Posts only to /api/public/admissions/applications/{institutionId}
 * - Does NOT post to the Lead API (formal application path)
 * - Does not replace local applicationprocess.php persistence
 * - Requires hosting admin to include AFTER durable local save
 * - API key stays server-side (config file outside web root when possible)
 *
 * Original Application.php / applicationprocess.php are NOT in this repository.
 * This bridge is the independent, locally testable forwarder only.
 */

if (!defined('ISSM_APP_BRIDGE_LOADED')) {
    define('ISSM_APP_BRIDGE_LOADED', true);
}

if (!defined('ISSM_APP_BRIDGE_VERSION')) {
    define('ISSM_APP_BRIDGE_VERSION', '1.1.2');
}

/**
 * Optional injectable HTTP transport for local tests.
 * Signature: function(string $url, array $headers, string $body, int $timeout): array{
 *   ok?:bool, status:int, raw:string, errno:int, error?:string
 * }
 *
 * @param callable|null $transport
 */
function issm_application_bridge_set_http_transport($transport): void
{
    $GLOBALS['issm_app_bridge_http_transport'] = $transport;
}

function issm_application_bridge_reset_http_transport(): void
{
    unset($GLOBALS['issm_app_bridge_http_transport']);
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

    $mapped = issm_application_bridge_map_payload($post, $externalSubmissionId, $config);
    if (!empty($mapped['error'])) {
        return [
            'ok' => false,
            'status' => 0,
            'retryable' => false,
            'error' => (string) $mapped['error'],
            'body' => [],
        ];
    }
    /** @var array $payload */
    $payload = $mapped['payload'];
    $externalSubmissionId = (string) ($payload['external_submission_id'] ?? $externalSubmissionId);

    issm_application_bridge_outbox_enqueue($payload, $config);

    $result = issm_application_bridge_post($payload, $config);
    if ($result['ok']) {
        issm_application_bridge_outbox_mark($externalSubmissionId, 'delivered', null, $config, 1);
    } else {
        issm_application_bridge_outbox_mark(
            $externalSubmissionId,
            !empty($result['retryable']) ? 'pending' : 'failed',
            (string) ($result['error'] ?? 'UNKNOWN'),
            $config,
            1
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

/**
 * Normalize mobile to digits (India-friendly: strip 91/0 prefixes when length matches).
 */
function issm_application_bridge_normalize_mobile(string $value): string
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

function issm_application_bridge_normalize_email(string $value): string
{
    return strtolower(trim($value));
}

/**
 * @return array{payload?:array,error?:string}
 */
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

    $first = trim((string) ($post['firstname'] ?? ($post['first_name'] ?? '')));
    $last = trim((string) ($post['admlstname'] ?? ($post['last_name'] ?? '')));
    $email = issm_application_bridge_normalize_email((string) ($post['Admemail'] ?? ($post['email'] ?? '')));
    $mobile = issm_application_bridge_normalize_mobile((string) ($post['admMblNumber'] ?? ($post['mobile'] ?? '')));

    if ($first === '' || $last === '') {
        return ['error' => 'MISSING_NAME'];
    }
    if ($mobile === '' || strlen($mobile) < 10 || strlen($mobile) > 15) {
        return ['error' => 'INVALID_MOBILE'];
    }
    if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
        return ['error' => 'INVALID_EMAIL'];
    }

    $id = trim($externalSubmissionId);
    if ($id === '') {
        $material = implode('|', [
            $email,
            $mobile,
            $first,
            gmdate('Y-m-d'),
            (string) (microtime(true) * 1000),
        ]);
        $id = 'applicationphp-' . substr(hash('sha256', $material), 0, 24);
    }

    // Fee branch observed in applicationprocess.php (Camspay amount may still hard-code 999).
    $feeHint = null;
    if ($university === 'Malaysia') {
        $feeHint = '1199.00';
    } elseif ($university === 'Alagappa') {
        $feeHint = '999.00';
    }

    $payload = [
        'external_submission_id' => $id,
        'request_id' => $id,
        'application_ref' => $id,
        'firstname' => $first,
        'admlstname' => $last,
        'first_name' => $first,
        'last_name' => $last,
        'Admemail' => $email,
        'email' => $email,
        'admMblNumber' => $mobile,
        'mobile' => $mobile,
        'gender' => trim((string) ($post['gender'] ?? '')),
        'degree' => trim((string) ($post['degree'] ?? '')),
        'college' => trim((string) ($post['col_Univ'] ?? '')),
        'address' => trim((string) ($post['Admaddress'] ?? '')),
        'exam_centre_city' => trim((string) ($post['location'] ?? '')),
        'preferred_university' => $university,
        'landing_page' => (string) ($config['landing_page'] ?? 'https://issm.in/Application.php'),
        'enquiry_type' => 'formal_application',
        'form_id' => 'Application.php',
        'source_system' => 'issm.in/applicationprocess.php',
        'submitted_at' => gmdate('c'),
    ];
    if ($feeHint !== null) {
        $payload['application_fee_hint'] = $feeHint;
    }

    // Payment verification gate (camsuccess.php RC111 -> Applications directly).
    // Unpaid, failed, or non-RC111 callbacks must never be forwarded as paid applications.
    $rawPaymentStatus = trim((string) ($post['payment_status'] ?? ''));
    $rawCamspayCode = trim((string) ($post['camspay_status_code'] ?? ($post['resc'] ?? '')));
    $verifiedStatuses = ['captured', 'paid', 'verified', 'success'];

    if (array_key_exists('payment_verified', $post)) {
        $pv = $post['payment_verified'];
        if ($pv === false || $pv === 0 || $pv === '0' || $pv === 'false' || $pv === 'no') {
            return ['error' => 'PAYMENT_NOT_VERIFIED'];
        }
    }
    if ($rawCamspayCode !== '' && strtoupper($rawCamspayCode) !== 'RC111') {
        return ['error' => 'PAYMENT_NOT_VERIFIED'];
    }
    if ($rawPaymentStatus !== '' && !in_array(strtolower($rawPaymentStatus), $verifiedStatuses, true)) {
        return ['error' => 'PAYMENT_NOT_VERIFIED'];
    }
    $isPaymentVerified = (strtoupper($rawCamspayCode) === 'RC111')
        || ($rawPaymentStatus !== '' && in_array(strtolower($rawPaymentStatus), $verifiedStatuses, true));

    if (!empty($config['require_verified_payment']) && !$isPaymentVerified) {
        return ['error' => 'PAYMENT_NOT_VERIFIED'];
    }

    if ($rawPaymentStatus !== '') {
        $payload['payment_status'] = $rawPaymentStatus;
    }
    if (isset($post['amount_paid']) && $post['amount_paid'] !== '') {
        $amtStr = trim((string) $post['amount_paid']);
        if ($isPaymentVerified && (!is_numeric($amtStr) || (float) $amtStr <= 0)) {
            return ['error' => 'INVALID_PAYMENT_AMOUNT'];
        }
        $payload['amount_paid'] = $amtStr;
    }
    if ($rawCamspayCode !== '') {
        $payload['camspay_status_code'] = $rawCamspayCode;
    }
    if (!empty($post['camspay_ref']) || !empty($post['camspayrefno'])) {
        $payload['camspay_ref'] = trim((string) ($post['camspay_ref'] ?? $post['camspayrefno']));
    }
    if (!empty($post['payment_reference'])) {
        $payload['payment_reference'] = trim((string) $post['payment_reference']);
    }
    if (!empty($post['bank_ref_no']) || !empty($post['banktrxnrefno'])) {
        $payload['bank_ref_no'] = trim((string) ($post['bank_ref_no'] ?? $post['banktrxnrefno']));
    }
    if (!empty($post['payment_type']) || !empty($post['trxnpt'])) {
        $payload['payment_type'] = trim((string) ($post['payment_type'] ?? $post['trxnpt']));
    }
    if (!empty($post['transaction_date']) || !empty($post['reqdt'])) {
        $payload['transaction_date'] = trim((string) ($post['transaction_date'] ?? $post['reqdt']));
    }

    // Optional consent from host page (not observed on Application.php by default).
    if (array_key_exists('consent_given', $post) || array_key_exists('consent', $post)) {
        $raw = $post['consent_given'] ?? $post['consent'];
        $payload['consent_given'] = !($raw === false || $raw === 0 || $raw === '0' || $raw === 'false' || $raw === 'no' || $raw === '');
        $payload['consent_timestamp'] = gmdate('c');
    }

    if ($university !== '' && isset($programmeMap[$university]) && $programmeMap[$university] !== '') {
        $payload['programme_code'] = (string) $programmeMap[$university];
    }
    if ($university !== '' && isset($offeringMap[$university]) && $offeringMap[$university] !== '') {
        $payload['offering_code'] = (string) $offeringMap[$university];
    }

    // Fail closed when university preference is present but unmapped and no explicit offering provided.
    $hasOffering = !empty($post['offering_id']) || !empty($post['offering_code'])
        || !empty($payload['offering_code']) || !empty($payload['programme_code']);
    if ($university !== '' && !$hasOffering && empty($config['allow_unmapped_university'])) {
        return ['error' => 'UNKNOWN_PROGRAMME'];
    }

    if (empty($payload['offering_code']) && !empty($config['default_offering_code'])) {
        $payload['offering_code'] = trim((string) $config['default_offering_code']);
    }
    if (empty($payload['programme_code']) && !empty($config['default_programme_code'])) {
        $payload['programme_code'] = trim((string) $config['default_programme_code']);
    }

    if (!empty($post['offering_id'])) {
        $payload['offering_id'] = trim((string) $post['offering_id']);
    }
    if (!empty($post['offering_code']) && empty($payload['offering_code'])) {
        $payload['offering_code'] = trim((string) $post['offering_code']);
    }
    if (!empty($post['programme_code']) && empty($payload['programme_code'])) {
        $payload['programme_code'] = trim((string) $post['programme_code']);
    }

    foreach ($payload as $k => $v) {
        if ($v === '' || $v === null || $v === 'null') {
            unset($payload[$k]);
        }
    }
    return ['payload' => $payload];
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
    $timeout = max(3, min(20, (int) ($config['timeout_seconds'] ?? 8)));
    $headers = [
        'Content-Type: application/json',
        'Accept: application/json',
        'X-ISSM-Application-Key: ' . $apiKey,
        'Idempotency-Key: ' . $requestId,
        'User-Agent: ISSM-Application-Bridge/' . ISSM_APP_BRIDGE_VERSION,
    ];
    $bodyJson = json_encode($payload);
    if ($bodyJson === false) {
        return ['ok' => false, 'status' => 0, 'retryable' => false, 'error' => 'ENCODE_FAILED', 'body' => []];
    }

    $transport = $GLOBALS['issm_app_bridge_http_transport'] ?? null;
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
                'error' => 'TRANSPORT:' . ($tr['error'] ?? (string) $errno),
                'body' => [],
            ];
        }
    } else {
        if (!function_exists('curl_init')) {
            return ['ok' => false, 'status' => 0, 'retryable' => false, 'error' => 'CURL_MISSING', 'body' => []];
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
            return ['ok' => false, 'status' => 0, 'retryable' => true, 'error' => 'TRANSPORT:' . $errno, 'body' => []];
        }
        $raw = (string) $raw;
    }

    $body = json_decode($raw, true);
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

function issm_application_bridge_outbox_path(array $config): string
{
    return (string) ($config['outbox_path'] ?? '');
}

function issm_application_bridge_outbox_enqueue(array $payload, array $config): void
{
    $path = issm_application_bridge_outbox_path($config);
    $id = (string) ($payload['external_submission_id'] ?? '');
    if ($path === '' || $id === '') {
        return;
    }
    $dir = dirname($path);
    if (!is_dir($dir)) {
        @mkdir($dir, 0700, true);
    }
    $line = json_encode([
        'id' => $id,
        'status' => 'pending',
        'attempts' => 0,
        'payload' => $payload,
        'updated_at' => gmdate('c'),
        'marker' => false,
    ], JSON_UNESCAPED_SLASHES);
    if ($line === false) {
        return;
    }
    file_put_contents($path, $line . PHP_EOL, FILE_APPEND | LOCK_EX);
}

function issm_application_bridge_outbox_mark(
    string $id,
    string $status,
    ?string $error,
    array $config,
    int $attempts = 0
): void {
    if ($id === '') {
        return;
    }
    $path = issm_application_bridge_outbox_path($config);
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
 * Process pending outbox rows (host cron). Bounded by max_attempts.
 *
 * @return array{processed:int,delivered:int,failed:int,pending:int}
 */
function issm_application_bridge_process_outbox(?array $config = null): array
{
    $config = $config ?? issm_application_bridge_load_config();
    $stats = ['processed' => 0, 'delivered' => 0, 'failed' => 0, 'pending' => 0];
    if (empty($config['enabled'])) {
        return $stats;
    }
    $path = issm_application_bridge_outbox_path($config);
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
        if ($status !== 'pending') {
            continue;
        }
        $payload = $row['payload'] ?? null;
        if (!is_array($payload)) {
            // Find original payload from earlier enqueue line.
            foreach ($lines as $line) {
                $prev = json_decode($line, true);
                if (is_array($prev) && ($prev['id'] ?? '') === $id && !empty($prev['payload']) && is_array($prev['payload'])) {
                    $payload = $prev['payload'];
                    break;
                }
            }
        }
        if (!is_array($payload)) {
            issm_application_bridge_outbox_mark($id, 'failed', 'BAD_PAYLOAD', $config, (int) ($row['attempts'] ?? 0) + 1);
            $stats['processed']++;
            $stats['failed']++;
            continue;
        }
        $attempts = (int) ($row['attempts'] ?? 0) + 1;
        $stats['processed']++;
        $result = issm_application_bridge_post($payload, $config);
        if ($result['ok']) {
            issm_application_bridge_outbox_mark($id, 'delivered', null, $config, $attempts);
            $stats['delivered']++;
            continue;
        }
        if (empty($result['retryable']) || $attempts >= $maxAttempts) {
            issm_application_bridge_outbox_mark($id, 'failed', (string) ($result['error'] ?? 'UNKNOWN'), $config, $attempts);
            $stats['failed']++;
        } else {
            issm_application_bridge_outbox_mark($id, 'pending', (string) ($result['error'] ?? 'UNKNOWN'), $config, $attempts);
            $stats['pending']++;
        }
    }
    return $stats;
}

/**
 * Masks sensitive candidate details for privacy-safe dry-run output and logs.
 */
function issm_application_bridge_mask_payload(array $payload): array
{
    $masked = $payload;
    if (!empty($masked['first_name'])) {
        $masked['first_name'] = substr((string) $masked['first_name'], 0, 1) . '***';
    }
    if (!empty($masked['firstname'])) {
        $masked['firstname'] = substr((string) $masked['firstname'], 0, 1) . '***';
    }
    if (!empty($masked['last_name'])) {
        $masked['last_name'] = substr((string) $masked['last_name'], 0, 1) . '***';
    }
    if (!empty($masked['admlstname'])) {
        $masked['admlstname'] = substr((string) $masked['admlstname'], 0, 1) . '***';
    }
    if (!empty($masked['email'])) {
        $parts = explode('@', (string) $masked['email']);
        $u = $parts[0] ?? '';
        $d = $parts[1] ?? '';
        $masked['email'] = substr($u, 0, min(2, strlen($u))) . '***@' . $d;
        $masked['Admemail'] = $masked['email'];
    }
    if (!empty($masked['mobile'])) {
        $m = (string) $masked['mobile'];
        $masked['mobile'] = '******' . substr($m, -4);
        $masked['admMblNumber'] = $masked['mobile'];
    }
    if (!empty($masked['address'])) {
        $masked['address'] = '*** MASKED ADDRESS ***';
        $masked['Admaddress'] = $masked['address'];
    }
    if (!empty($masked['camspay_ref'])) {
        $r = (string) $masked['camspay_ref'];
        $masked['camspay_ref'] = substr($r, 0, min(3, strlen($r))) . '***' . substr($r, -3);
    }
    if (!empty($masked['bank_ref_no'])) {
        $r = (string) $masked['bank_ref_no'];
        $masked['bank_ref_no'] = substr($r, 0, min(3, strlen($r))) . '***' . substr($r, -3);
    }
    if (!empty($masked['payment_reference'])) {
        $r = (string) $masked['payment_reference'];
        $masked['payment_reference'] = substr($r, 0, min(3, strlen($r))) . '***' . substr($r, -3);
    }
    return $masked;
}

/**
 * Validates that an application reference is not blank, placeholder, or malformed.
 */
function issm_application_bridge_validate_ref(string $ref): ?string
{
    $ref = trim($ref);
    if ($ref === '') {
        return 'EMPTY_APPLICATION_REF';
    }
    if (preg_match('/[<>\[\]{}]/', $ref)) {
        return 'INVALID_APPLICATION_REF';
    }
    if (preg_match('/^(placeholder|undefined|null)$/i', $ref)) {
        return 'INVALID_APPLICATION_REF';
    }
    if (preg_match('/^(target|replace|your|confirm|sample|example)[_-]/i', $ref)) {
        return 'INVALID_APPLICATION_REF';
    }
    if (!preg_match('/^[a-zA-Z0-9_\-\.]{4,128}$/', $ref)) {
        return 'INVALID_APPLICATION_REF';
    }
    return null;
}

/**
 * Normalizes a raw applied_students database row to canonical input fields.
 * Schema-aware: accommodates both column variants and historical PHP source fields.
 */
function issm_application_bridge_normalize_row(array $row, string $applicationRef): array
{
    $first = trim((string) ($row['firstname'] ?? ($row['first_name'] ?? '')));
    $last = trim((string) ($row['admlstname'] ?? ($row['last_name'] ?? '')));
    if ($first === '') {
        $rawName = trim((string) ($row['name'] ?? ($row['full_name'] ?? ($row['custname'] ?? ''))));
        if ($rawName !== '') {
            $parts = preg_split('/\s+/', $rawName, -1, PREG_SPLIT_NO_EMPTY) ?: [];
            $first = (string) array_shift($parts);
            $last = trim(implode(' ', $parts));
        }
    }
    if ($last === '') {
        $last = '-';
    }

    $mobile = (string) (
        $row['admMblNumber'] ??
        $row['mobile'] ??
        $row['phone'] ??
        $row['mobile_number'] ??
        $row['Mobile_no'] ??
        $row['ud1'] ??
        ''
    );

    $email = (string) (
        $row['Admemail'] ??
        $row['email'] ??
        $row['custid'] ??
        $row['Mail_id'] ??
        $row['mail'] ??
        ''
    );

    $preferredUniversity = (string) (
        $row['preferred_university'] ??
        $row['location2'] ??
        $row['ud6'] ??
        $row['programme_applied'] ??
        ''
    );

    $preferredLocation = (string) (
        $row['preferred_exam_center'] ??
        $row['location'] ??
        $row['ud5'] ??
        $row['Preferred_location'] ??
        ''
    );

    $degree = (string) ($row['degree'] ?? ($row['ud2'] ?? ''));
    $university = (string) ($row['university'] ?? ($row['col_Univ'] ?? ($row['college'] ?? ($row['ud3'] ?? ''))));
    $address = (string) ($row['address'] ?? ($row['Admaddress'] ?? ($row['ud4'] ?? '')));
    $gender = (string) ($row['gender'] ?? ($row['ud7'] ?? ''));

    $amountPaid = (string) ($row['amount_paid'] ?? ($row['amount'] ?? '999.00'));
    $camspayStatus = (string) ($row['camspay_status'] ?? ($row['msg'] ?? 'captured'));
    $camspayCode = strtoupper(trim((string) ($row['camspay_status_code'] ?? ($row['resc'] ?? ''))));
    $camspayRef = (string) ($row['camspay_ref'] ?? ($row['camspayrefno'] ?? ''));
    $bankRef = (string) ($row['bank_ref_no'] ?? ($row['banktrxnrefno'] ?? ''));
    $paymentType = (string) ($row['payment_type'] ?? ($row['trxnpt'] ?? ''));
    $txDate = (string) ($row['applied_date'] ?? ($row['created_at'] ?? ($row['reqdt'] ?? gmdate('Y-m-d H:i:s'))));

    return [
        'firstname' => $first,
        'first_name' => $first,
        'admlstname' => $last,
        'last_name' => $last,
        'Admemail' => $email,
        'email' => $email,
        'admMblNumber' => $mobile,
        'mobile' => $mobile,
        'degree' => $degree,
        'col_Univ' => $university,
        'college' => $university,
        'Admaddress' => $address,
        'address' => $address,
        'location' => $preferredLocation,
        'preferred_exam_center' => $preferredLocation,
        'location2' => $preferredUniversity,
        'preferred_university' => $preferredUniversity,
        'gender' => $gender,
        'payment_status' => 'captured',
        'amount_paid' => $amountPaid,
        'camspay_status' => $camspayStatus,
        'camspay_status_code' => $camspayCode,
        'camspay_ref' => $camspayRef,
        'bank_ref_no' => $bankRef,
        'payment_type' => $paymentType,
        'transaction_date' => $txDate,
        'application_ref' => $applicationRef,
    ];
}

/**
 * Single-applicant recovery from applied_students table or staged fixture.
 *
 * @param string $applicationRef Unique trxnid / application_ref to recover
 * @param bool $dryRun If true, prepares and validates payload without sending
 * @param array|null $config Optional config override
 * @return array{ok:bool,dry_run?:bool,application_ref:string,error?:string,payload?:array,result?:array}
 */
function issm_application_bridge_recover_single(string $applicationRef, bool $dryRun = false, ?array $config = null): array
{
    $config = $config ?? issm_application_bridge_load_config();
    $applicationRef = trim($applicationRef);

    $validationError = issm_application_bridge_validate_ref($applicationRef);
    if ($validationError !== null) {
        return ['ok' => false, 'application_ref' => $applicationRef, 'error' => $validationError];
    }

    $row = null;

    if (isset($config['db_fetch_callback']) && is_callable($config['db_fetch_callback'])) {
        $row = ($config['db_fetch_callback'])($applicationRef);
    }

    if (!$row) {
        global $conn;
        if (isset($conn)) {
            if ($conn instanceof mysqli) {
                $stmt = $conn->prepare("SELECT * FROM applied_students WHERE application_ref = ? LIMIT 1");
                if ($stmt) {
                    $stmt->bind_param("s", $applicationRef);
                    $stmt->execute();
                    $res = $stmt->get_result();
                    if ($res) {
                        $row = $res->fetch_assoc();
                    }
                    $stmt->close();
                }
            } elseif ($conn instanceof PDO) {
                $stmt = $conn->prepare("SELECT * FROM applied_students WHERE application_ref = ? LIMIT 1");
                if ($stmt) {
                    $stmt->execute([$applicationRef]);
                    $row = $stmt->fetch(PDO::FETCH_ASSOC) ?: null;
                }
            }
        }
    }

    if (!$row && !empty($config['pdo_dsn'])) {
        try {
            $user = $config['pdo_user'] ?? null;
            $pass = $config['pdo_pass'] ?? null;
            $pdo = new PDO((string) $config['pdo_dsn'], $user, $pass, [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            ]);
            $stmt = $pdo->prepare("SELECT * FROM applied_students WHERE application_ref = ? LIMIT 1");
            $stmt->execute([$applicationRef]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC) ?: null;
        } catch (Throwable $e) {
            // fallback to other connection strategies
        }
    }

    if (!$row) {
        $dbPaths = [
            __DIR__ . '/../htdocs/issm.in/includes/db.php',
            '/home/issm-adm/htdocs/issm.in/includes/db.php',
            dirname(__DIR__) . '/includes/db.php',
        ];
        if (!empty($config['db_include_path'])) {
            array_unshift($dbPaths, (string) $config['db_include_path']);
        }
        foreach ($dbPaths as $dbFile) {
            if (is_file($dbFile)) {
                include_once $dbFile;
                global $conn;
                if (isset($conn)) {
                    if ($conn instanceof mysqli) {
                        $stmt = $conn->prepare("SELECT * FROM applied_students WHERE application_ref = ? LIMIT 1");
                        if ($stmt) {
                            $stmt->bind_param("s", $applicationRef);
                            $stmt->execute();
                            $res = $stmt->get_result();
                            if ($res) {
                                $row = $res->fetch_assoc();
                            }
                            $stmt->close();
                        }
                    } elseif ($conn instanceof PDO) {
                        $stmt = $conn->prepare("SELECT * FROM applied_students WHERE application_ref = ? LIMIT 1");
                        if ($stmt) {
                            $stmt->execute([$applicationRef]);
                            $row = $stmt->fetch(PDO::FETCH_ASSOC) ?: null;
                        }
                    }
                }
                if ($row) {
                    break;
                }
            }
        }
    }

    if (!$row) {
        $cleanRef = preg_replace('/[^a-zA-Z0-9_\-\.]/', '', $applicationRef);
        $stagedFile = __DIR__ . '/data/recovery-' . $cleanRef . '.json';
        if (is_file($stagedFile)) {
            $json = json_decode(file_get_contents($stagedFile), true);
            if (is_array($json)) {
                $row = $json;
            }
        }
    }

    if (!$row || !is_array($row)) {
        return ['ok' => false, 'application_ref' => $applicationRef, 'error' => 'RECORD_NOT_FOUND'];
    }

    $post = issm_application_bridge_normalize_row($row, $applicationRef);

    $code = strtoupper(trim((string) ($post['camspay_status_code'] ?? '')));
    if ($code !== 'RC111') {
        return ['ok' => false, 'application_ref' => $applicationRef, 'error' => 'PAYMENT_NOT_RC111'];
    }

    $mapped = issm_application_bridge_map_payload($post, $applicationRef, $config);
    if (!empty($mapped['error'])) {
        return ['ok' => false, 'application_ref' => $applicationRef, 'error' => (string) $mapped['error']];
    }

    $payload = $mapped['payload'];

    if ($dryRun) {
        $maskedPayload = issm_application_bridge_mask_payload($payload);
        return [
            'ok' => true,
            'dry_run' => true,
            'application_ref' => $applicationRef,
            'payment_verified' => true,
            'payment_status' => $payload['payment_status'] ?? 'captured',
            'amount_paid' => $payload['amount_paid'] ?? '999.00',
            'programme_code' => $payload['programme_code'] ?? null,
            'offering_code' => $payload['offering_code'] ?? null,
            'preferred_university' => $payload['preferred_university'] ?? '',
            'payload' => $maskedPayload,
        ];
    }

    $result = issm_application_bridge_forward($post, $applicationRef, $config);
    return [
        'ok' => !empty($result['ok']),
        'application_ref' => $applicationRef,
        'status' => $result['status'] ?? 0,
        'error' => $result['error'] ?? null,
        'body' => $result['body'] ?? [],
    ];
}

// CLI entry point
if (PHP_SAPI === 'cli' && isset($argv) && !empty($argv[0]) && realpath($argv[0]) === __FILE__) {
    $options = getopt('', ['process-outbox', 'recover:', 'dry-run', 'help', 'config:']);
    if (isset($options['help'])) {
        echo "ISSM Application Bridge CLI (v" . ISSM_APP_BRIDGE_VERSION . ")\n";
        echo "Usage:\n";
        echo "  php issm-application-bridge.php --process-outbox\n";
        echo "  php issm-application-bridge.php --recover=<application_ref> [--dry-run]\n";
        exit(0);
    }
    if (isset($options['config'])) {
        putenv('ISSM_APP_BRIDGE_CONFIG=' . $options['config']);
    }
    if (isset($options['process-outbox'])) {
        $stats = issm_application_bridge_process_outbox();
        echo json_encode($stats, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . PHP_EOL;
        exit($stats['failed'] > 0 ? 1 : 0);
    }
    $hasRecover = isset($options['recover']);
    $recoverRef = $hasRecover ? (string) $options['recover'] : '';
    if (!$hasRecover) {
        foreach ($argv as $arg) {
            if ($arg === '--recover' || str_starts_with($arg, '--recover=')) {
                $hasRecover = true;
                if (str_contains($arg, '=')) {
                    $recoverRef = substr($arg, strpos($arg, '=') + 1);
                }
                break;
            }
        }
    }

    if ($hasRecover) {
        $ref = trim($recoverRef);
        $dryRun = isset($options['dry-run']) || in_array('--dry-run', $argv, true);
        $result = issm_application_bridge_recover_single($ref, $dryRun);
        echo json_encode($result, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . PHP_EOL;
        exit(!empty($result['ok']) ? 0 : 1);
    }
}
