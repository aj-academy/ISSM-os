<?php
/**
 * Paste into applicationprocess.php AFTER durable local persistence succeeds.
 * Adjust require path. Do not place config.php under the public web root.
 *
 * Original applicationprocess.php is NOT in the ISSM-os repository — hosting
 * admin must wire this on staging with source access.
 */

// require_once '/secure/path/outside/webroot/issm-application-bridge.php';
// putenv('ISSM_APP_BRIDGE_CONFIG=/secure/path/outside/webroot/issm-app-bridge-config.php');

// $localExternalId = (string) ($insertedId ?? ''); // from local DB insert when available
// $bridgeResult = issm_application_bridge_forward($_POST, $localExternalId);
// // Do not fail the student-facing success page solely because ISSM is down —
// // local save already succeeded; outbox/cron retries transient failures.

/**
 * Cron (host): periodically call
 *   issm_application_bridge_process_outbox();
 * with the same config env. Bounded by max_attempts.
 */
