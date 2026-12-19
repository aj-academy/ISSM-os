<?php
/**
 * PAID ADMISSION FORM -> APPLICATIONS DIRECTLY (camsuccess.php RC111 hook)
 * ---------------------------------------------------------------------------
 * Place inside `if ($decruyptResponse['resc'] == 'RC111')` in `camsuccess.php`
 * after local `applied_students` and `Registered_Student_List` upsert succeeds.
 *
 * Rules enforced:
 * - Only verified RC111 gateway callbacks are forwarded to Applications API.
 * - Creates/reconciles Applicant + Application directly in ISSM-OS Applications.
 * - Links an existing open Lead if one matches safely; NEVER creates an artificial Lead.
 * - Idempotent on Camspay `trxnid` (`$applicationRefNo`) so repeated callbacks never create duplicate applications.
 * - Do NOT install on `camfailure.php` (unpaid/failed payments must never be marked PAID).
 */

// === BEGIN ISSM BRIDGE HOOK (camsuccess staging, RC111 only) ================
// require_once '/secure/path/issm-application-bridge.php';
// putenv('ISSM_APP_BRIDGE_CONFIG=/secure/path/issm-app-bridge-config.php');
//
// $issmRef = (string) ($decruyptResponse['req']['trxnid'] ?? '');
// $issmNameParts = preg_split('/\s+/', (string) ($decruyptResponse['req']['custname'] ?? ''), -1, PREG_SPLIT_NO_EMPTY) ?: [];
// $issmFirst = (string) array_shift($issmNameParts);
// $issmLast = trim(implode(' ', $issmNameParts));
// if ($issmLast === '') { $issmLast = '-'; }
//
// $issmPost = [
//     'firstname' => $issmFirst,
//     'admlstname' => $issmLast,
//     'Admemail' => (string) ($decruyptResponse['req']['custid'] ?? ''),
//     'admMblNumber' => (string) ($decruyptResponse['req']['ud1'] ?? ''),
//     'degree' => (string) ($decruyptResponse['req']['ud2'] ?? ''),
//     'col_Univ' => (string) ($decruyptResponse['req']['ud3'] ?? ''),
//     'Admaddress' => (string) ($decruyptResponse['req']['ud4'] ?? ''),
//     'location' => (string) ($decruyptResponse['req']['ud5'] ?? ''),
//     'location2' => (string) ($decruyptResponse['req']['ud6'] ?? ''),
//     'gender' => (string) ($decruyptResponse['req']['ud7'] ?? ''),
//     'payment_status' => 'captured',
//     'amount_paid' => (string) ($decruyptResponse['amount'] ?? ''),
//     'camspay_status_code' => (string) ($decruyptResponse['resc'] ?? ''),
//     'camspay_ref' => (string) ($decruyptResponse['camspayrefno'] ?? ''),
//     'bank_ref_no' => (string) ($decruyptResponse['banktrxnrefno'] ?? ''),
//     'payment_type' => (string) ($decruyptResponse['trxnpt'] ?? ''),
//     'transaction_date' => (string) ($decruyptResponse['req']['reqdt'] ?? ''),
// ];
//
// try {
//     $issmBridgeResult = issm_application_bridge_forward($issmPost, $issmRef);
//     if (empty($issmBridgeResult['ok']) && function_exists('logMessage')) {
//         logMessage('ISSM bridge (camsuccess) deferred/failed: ' . (string) ($issmBridgeResult['error'] ?? 'UNKNOWN'));
//     }
// } catch (Throwable $e) {
//     error_log('[ISSM_APP_BRIDGE] camsuccess: ' . $e->getMessage());
// }
// === END ISSM BRIDGE HOOK ====================================================
