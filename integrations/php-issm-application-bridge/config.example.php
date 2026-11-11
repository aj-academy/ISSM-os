<?php
/**
 * Copy to a non-public path (recommended) and load from applicationprocess.php.
 * Never commit real API keys.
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
    /**
     * Map Application.php location2 values to ISSM programme_code or offering_code.
     * Leave empty until Admissions confirms canonical codes for open offerings.
     */
    'university_to_programme_code' => [
        // 'Malaysia' => 'MBA-MY',
        // 'Alagappa' => 'MBA-AL',
    ],
    'university_to_offering_code' => [
        // 'Malaysia' => 'MBA-MY-2026',
        // 'Alagappa' => 'MBA-AL-2026',
    ],
];
