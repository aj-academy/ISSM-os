<?php
/**
 * Plugin Name: ISSM Forminator → Admissions CRM Connector
 * Description: Forwards approved Forminator enquiry submissions to the ISSM public Website Lead API. Secrets stay server-side. Includes a bounded retry outbox.
 * Version: 1.0.0
 * Author: ISSM Admissions Engineering
 * Requires at least: 6.0
 * Requires PHP: 8.0
 * License: Proprietary — ISSM internal use
 *
 * SAFETY:
 * - Does not embed API keys in frontend HTML/JS.
 * - Does not call Supabase service-role credentials.
 * - Does not replace Forminator forms; adapts existing submissions.
 * - Outbox retries are bounded (max attempts + WP-Cron).
 */

if (!defined('ABSPATH')) {
    exit;
}

define('ISSM_FC_VERSION', '1.0.0');
define('ISSM_FC_OPTION', 'issm_fc_settings');
define('ISSM_FC_OUTBOX_TABLE', 'issm_fc_outbox');
define('ISSM_FC_MAX_ATTEMPTS', 8);
define('ISSM_FC_CONTRACT_VERSION', '2026-11-11.v1');

require_once __DIR__ . '/includes/class-issm-fc-settings.php';
require_once __DIR__ . '/includes/class-issm-fc-mapper.php';
require_once __DIR__ . '/includes/class-issm-fc-client.php';
require_once __DIR__ . '/includes/class-issm-fc-outbox.php';
require_once __DIR__ . '/includes/class-issm-fc-hooks.php';

register_activation_hook(__FILE__, ['ISSM_FC_Outbox', 'activate']);
register_deactivation_hook(__FILE__, ['ISSM_FC_Outbox', 'deactivate']);

add_action('plugins_loaded', static function () {
    ISSM_FC_Settings::init();
    ISSM_FC_Hooks::init();
    ISSM_FC_Outbox::init();
});
