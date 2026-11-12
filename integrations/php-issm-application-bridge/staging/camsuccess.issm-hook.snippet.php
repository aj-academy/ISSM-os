<?php
/**
 * STAGING-ONLY optional hook for camsuccess.php (RC111 path)
 * ---------------------------------------------------------------------------
 * DO NOT replace camsuccess.php with this file.
 * Paste after local applied_students UPDATE/INSERT succeeds on payment success.
 *
 * Purpose: idempotent Applications API forward using gateway trxnid
 * (= application_ref). Safe if applicationprocess.php already forwarded —
 * same Idempotency-Key / external_submission_id.
 *
 * Preserves: local DB upsert, receipt email, redirects/UI.
 * Does NOT: change fee amounts; run on failure; post to Leads API.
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
