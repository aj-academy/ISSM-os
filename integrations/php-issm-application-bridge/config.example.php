<?php
/**
 * Copy to a non-public path (recommended) and load from applicationprocess.php.
 * Never commit real API keys. Never expose this file via the web server.
 *
 * QA example targets (replace with current Website QA Preview origin):
 *   api_base_url: https://issm-ou7qvtaco-ajacademys-projects.vercel.app
 *   institution_id: 6131c818-b55b-4ca1-9c48-0d885c32bc8d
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
     * Default offering code used when university selection is blank/optional.
     */
    'default_offering_code' => 'MBA-2027',
    'default_programme_code' => 'MBA',
    /**
     * When true, allow forward without programme/offering when location2 is set.
     * Default false = fail closed with UNKNOWN_PROGRAMME until Admissions maps codes.
     */
    'allow_unmapped_university' => false,
    /**
     * Source location2 values are ONLY "Malaysia" | "Alagappa" (preferred university).
     * They are NOT ISSM programme/offering codes. Fill ONLY after Admissions confirms
     * open offering codes for QA staging. Leave empty → UNKNOWN_PROGRAMME (fail closed).
     */
    'university_to_programme_code' => [
        // 'Malaysia' => 'CONFIRM_WITH_ADMISSIONS',
        // 'Alagappa' => 'CONFIRM_WITH_ADMISSIONS',
    ],
    'university_to_offering_code' => [
        // 'Malaysia' => 'CONFIRM_WITH_ADMISSIONS',
        // 'Alagappa' => 'CONFIRM_WITH_ADMISSIONS',
    ],
];
