<?php
/**
 * Lead-only bridge config. Copy outside the web root.
 * Never commit real API keys. Uses Website Lead API (X-ISSM-Lead-Key).
 *
 * Programme-neutral capture (default): omit programme_code; CRM stores
 * programme_id NULL ("Undecided"). University interest goes to campus + message.
 * Do NOT map Malaysia/Alagappa to synthetic QA programmes.
 */
return [
    'enabled' => false,
    'api_base_url' => 'https://YOUR-QA-ISSM-APP.example.com',
    'institution_id' => 'YOUR-INSTITUTION-UUID',
    'api_key' => 'issm_wl_REPLACE_ME',
    'require_https' => true,
    'timeout_seconds' => 8,
    'max_attempts' => 8,
    'outbox_path' => __DIR__ . '/outbox.jsonl',
    'landing_page' => 'https://issm.in/Application.php',
    /** false = create CRM lead without programme_id (Admissions confirms later). */
    'require_programme_code' => false,
    'default_programme_code' => '',
    /** Only fill after Admissions confirms REAL programme codes — never synthetic QA fillers. */
    'university_to_programme_code' => [
        // 'Malaysia' => 'REAL_CONFIRMED_CODE',
        // 'Alagappa' => 'REAL_CONFIRMED_CODE',
    ],
];
