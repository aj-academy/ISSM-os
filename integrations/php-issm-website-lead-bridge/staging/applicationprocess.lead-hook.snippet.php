<?php
/**
 * STAGING-ONLY lead-capture hook for applicationprocess.php
 * ---------------------------------------------------------------------------
 * Paste AFTER durable applied_students INSERT and BEFORE Camspay auto-submit HTML.
 * Do NOT use Applications API. Do NOT hook camsuccess.php for lead capture
 * (payment callbacks must not create a second lead — same application_ref
 * idempotency is reserved for the pre-pay forward only).
 *
 * Preserves: local DB save, payment redirect, existing mail.
 * CRM outage must never block Camspay.
 */

// === BEGIN ISSM WEBSITE LEAD BRIDGE (staging) ================================
// require_once '/secure/path/issm-website-lead-bridge.php';
// putenv('ISSM_LEAD_BRIDGE_CONFIG=/secure/path/issm-lead-bridge-config.php');
//
// $issmLeadId = (string) $applicationRefNo; // ISSMAPPREG… — idempotency key
// try {
//     $issmLeadResult = issm_lead_bridge_forward($_POST, $issmLeadId);
//     if (empty($issmLeadResult['ok']) && function_exists('logMessage')) {
//         logMessage(
//             'ISSM lead bridge deferred: '
//             . (string) ($issmLeadResult['error'] ?? 'UNKNOWN')
//             . (!empty($issmLeadResult['held']) ? ' (held_mapping)' : '')
//         );
//     }
// } catch (Throwable $e) {
//     error_log('[ISSM_LEAD_BRIDGE] ' . $e->getMessage());
// }
// === END ISSM WEBSITE LEAD BRIDGE ============================================

/**
 * Host cron:
 *   issm_lead_bridge_process_outbox();
 * After Admissions fills university_to_programme_code:
 *   issm_lead_bridge_release_held_mappings();
 */
