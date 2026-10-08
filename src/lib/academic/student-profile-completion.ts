/**
 * Profile completion from real student_profiles + document presence.
 * Does not invent fields that are not in the canonical schema.
 */
export function computeStudentProfileCompletion(input: {
  fullName?: string | null;
  officialEmail?: string | null;
  mobile?: string | null;
  registerNumber?: string | null;
  documentCount?: number;
  requiredDocumentCount?: number;
}): {
  percent: number;
  missing: string[];
} {
  const checks: Array<{ label: string; ok: boolean }> = [
    { label: "Full name", ok: Boolean(input.fullName?.trim()) },
    { label: "Official email", ok: Boolean(input.officialEmail?.trim()) },
    { label: "Register number", ok: Boolean(input.registerNumber?.trim()) },
    { label: "Mobile", ok: Boolean(input.mobile?.trim()) },
  ];
  const requiredDocs = Math.max(0, input.requiredDocumentCount ?? 1);
  const docsOk = (input.documentCount ?? 0) >= requiredDocs;
  checks.push({ label: "Documents", ok: docsOk });

  const complete = checks.filter((row) => row.ok).length;
  const percent = Math.round((complete / checks.length) * 100);
  return {
    percent,
    missing: checks.filter((row) => !row.ok).map((row) => row.label),
  };
}
