/**
 * Format institution label without redundant "Name (Name)" duplication.
 */
export function formatInstitutionDisplayLabel(
  institutionLabel?: string | null,
  institutionShortName?: string | null,
): string | null {
  const label = institutionLabel?.trim() || "";
  if (!label) return null;
  const shortName = institutionShortName?.trim() || "";
  if (!shortName) return label;
  if (shortName.toLowerCase() === label.toLowerCase()) return label;
  return `${label} (${shortName})`;
}
