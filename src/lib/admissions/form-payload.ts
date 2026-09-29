/**
 * Builds the validation payload for Admissions server actions from FormData.
 *
 * Admissions schemas are `.strict()`, while forms also post context fields
 * (hidden `institutionId`, UI `intent`) and React adds `$ACTION_*` keys for
 * server actions. Those are removed here; institution scoping is always
 * resolved from the session, never from this payload.
 */
export const ADMISSIONS_FORM_CONTEXT_KEYS = ["institutionId", "intent"] as const;

export function admissionsFormPayload(
  formData: Pick<FormData, "entries">,
  options: { omit?: readonly string[]; dropEmpty?: readonly string[] } = {},
): Record<string, FormDataEntryValue> {
  const omit = new Set<string>([...ADMISSIONS_FORM_CONTEXT_KEYS, ...(options.omit ?? [])]);
  const dropEmpty = new Set(options.dropEmpty ?? []);
  const out: Record<string, FormDataEntryValue> = {};
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("$ACTION") || omit.has(key)) continue;
    if (dropEmpty.has(key) && typeof value === "string" && value.trim() === "") continue;
    out[key] = value;
  }
  return out;
}
