<?php
/**
 * Lead-only bridge config. Copy outside the web root.
 * Never commit real API keys. Uses Website Lead API (X-ISSM-Lead-Key).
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
    /**
     * Lead API requires a resolvable programme. Leave empty until Admissions confirms.
     * Unmapped Malaysia/Alagappa submissions stay in outbox status held_mapping.
     */
    'require_programme_code' => true,
    'default_programme_code' => '',
    'university_to_programme_code' => [
        // 'Malaysia' => 'CONFIRM_WITH_ADMISSIONS',
        // 'Alagappa' => 'CONFIRM_WITH_ADMISSIONS',
    ],
];
