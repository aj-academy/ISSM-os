<?php
/**
 * STAGING-ONLY hook fragment for applicationprocess.php
 * ---------------------------------------------------------------------------
 * DO NOT upload this file as a replacement for applicationprocess.php.
 * Hosting admin pastes the marked block into the LIVE/STAGING copy of
 * applicationprocess.php AFTER the successful applied_students insert and
 * BEFORE the Camspay auto-submit HTML is echoed.
 *
 * Preserves: local INSERT, Camspay redirect, existing mail behaviour.
 * Does NOT: block payment if ISSM is down; post to Leads API; change OTP/payment.
 *
 * Prerequisites on staging host:
 * - issm-application-bridge.php + config.php outside web root (or protected path)
 * - ISSM_APP_BRIDGE_CONFIG env or adjacent config with:
 *     enabled=true, api_base_url=QA Preview HTTPS origin,
 *     institution_id, api_key (Application key), university maps confirmed by Admissions
 * - Cron: issm_application_bridge_process_outbox()
 *
 * Secrets: never commit real api_key / SMTP / DB passwords into Git.
 */

// === BEGIN ISSM APPLICATION BRIDGE HOOK (staging) ============================
// Place immediately after successful applied_students INSERT (when $insRes is true
// or when duplicate-ref skip path still has a stable $applicationRefNo).
//
// require_once '/secure/path/issm-application-bridge.php';
// putenv('ISSM_APP_BRIDGE_CONFIG=/secure/path/issm-app-bridge-config.php');
//
// $issmExternalId = (string) $applicationRefNo; // ISSMAPPREG… from local writer
// try {
//     $issmBridgeResult = issm_application_bridge_forward($_POST, $issmExternalId);
//     if (empty($issmBridgeResult['ok'])) {
//         // Local save + payment must continue. Log only.
//         if (function_exists('logMessage')) {
//             logMessage('ISSM bridge deferred/failed: ' . (string) ($issmBridgeResult['error'] ?? 'UNKNOWN'));
//         } else {
//             error_log('[ISSM_APP_BRIDGE] ' . (string) ($issmBridgeResult['error'] ?? 'UNKNOWN'));
//         }
//     }
// } catch (Throwable $issmBridgeEx) {
//     error_log('[ISSM_APP_BRIDGE] exception: ' . $issmBridgeEx->getMessage());
// }
// === END ISSM APPLICATION BRIDGE HOOK ========================================
