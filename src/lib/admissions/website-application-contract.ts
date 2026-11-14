/**
 * Website → Admissions Application intake field defaults (pure).
 * Application.php aliases are accepted; university preference codes are not invented.
 */

export const DEFAULT_WEBSITE_APPLICATION_MAPPINGS: ReadonlyArray<{
  external_field: string;
  issm_field: string;
}> = [
  { external_field: "first_name", issm_field: "first_name" },
  { external_field: "last_name", issm_field: "last_name" },
  { external_field: "full_name", issm_field: "full_name" },
  { external_field: "name", issm_field: "full_name" },
  { external_field: "mobile", issm_field: "mobile" },
  { external_field: "phone", issm_field: "mobile" },
  { external_field: "email", issm_field: "email" },
  { external_field: "offering_code", issm_field: "offering_code" },
  { external_field: "programme_code", issm_field: "programme_code" },
  // Observed Application.php / applicationprocess.php field names (issm.in).
  { external_field: "firstname", issm_field: "first_name" },
  { external_field: "admlstname", issm_field: "last_name" },
  { external_field: "Admemail", issm_field: "email" },
  { external_field: "admMblNumber", issm_field: "mobile" },
];

/**
 * Admin mappings win. Built-in defaults still apply for ISSM fields the admin has not
 * mapped and external fields the admin has not configured.
 */
export function mergeWithDefaultApplicationMappings(
  configured: Array<{ external_field: string; issm_field: string }>,
): Array<{ external_field: string; issm_field: string }> {
  if (configured.length === 0) return [...DEFAULT_WEBSITE_APPLICATION_MAPPINGS];
  const mappedIssm = new Set(
    configured.filter((m) => m.issm_field !== "ignore").map((m) => m.issm_field),
  );
  const mappedExternal = new Set(configured.map((m) => m.external_field));
  return [
    ...configured,
    ...DEFAULT_WEBSITE_APPLICATION_MAPPINGS.filter(
      (m) => !mappedIssm.has(m.issm_field) && !mappedExternal.has(m.external_field),
    ),
  ];
}
