import "server-only";

export function isStaffMoodRelationMissing(error: unknown) {
  const message = error instanceof Error ? error.message : String(error ?? "");
  const code =
    typeof error === "object" && error && "code" in error
      ? String((error as { code?: string }).code ?? "")
      : "";
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    code === "PGRST202" ||
    code === "42883" ||
    /relation .* does not exist/i.test(message) ||
    /Could not find the table/i.test(message) ||
    /Could not find the function/i.test(message) ||
    (/staff_mood_checkin/i.test(message) && /does not exist|not find/i.test(message))
  );
}
