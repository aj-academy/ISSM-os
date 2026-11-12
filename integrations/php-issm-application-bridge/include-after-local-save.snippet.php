<?php
/**
 * Verified insertion point (from downloaded applicationprocess.php):
 * AFTER: INSERT INTO applied_students (... application_ref = $applicationRefNo ...)
 * BEFORE: echo Camspay auto-submit HTML
 *
 * Prefer the staging fragment:
 *   staging/applicationprocess.issm-hook.snippet.php
 *
 * Use $applicationRefNo as external_submission_id / Idempotency-Key
 * (format ISSMAPPREG{YmdHis}{rand}).
 *
 * Do not place config.php under the public web root.
 * Do not POST applications to the Website Leads API.
 */

// require_once '/secure/path/outside/webroot/issm-application-bridge.php';
// putenv('ISSM_APP_BRIDGE_CONFIG=/secure/path/outside/webroot/issm-app-bridge-config.php');
// $bridgeResult = issm_application_bridge_forward($_POST, (string) $applicationRefNo);
// // Never abort Camspay redirect solely because ISSM forward failed.

/**
 * Host cron:
 *   issm_application_bridge_process_outbox();
 */
