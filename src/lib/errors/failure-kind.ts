/**
 * Platform failure taxonomy for UX — never map ordinary data errors to logout.
 */
export const FAILURE_KINDS = [
  "AUTH",
  "PERMISSION",
  "NETWORK",
  "DATABASE",
  "VALIDATION",
  "CONFLICT",
  "RENDER",
  "UNKNOWN",
] as const;

export type FailureKind = (typeof FAILURE_KINDS)[number];

export function classifyFailure(input: {
  code?: string | null;
  message?: string | null;
  online?: boolean;
}): FailureKind {
  if (input.online === false) return "NETWORK";
  const code = (input.code ?? "").toUpperCase();
  const message = (input.message ?? "").toLowerCase();

  if (code === "UNAUTHENTICATED" || /sign in|session expired|jwt|refresh token/i.test(message)) {
    return "AUTH";
  }
  if (code === "FORBIDDEN" || /access denied|permission|not authorised|not authorized/i.test(message)) {
    return "PERMISSION";
  }
  if (code === "VALIDATION_ERROR" || /invalid credential|validation|check the submitted/i.test(message)) {
    return "VALIDATION";
  }
  if (code === "CONFLICT" || /conflict|stale|version|already/i.test(message)) {
    return "CONFLICT";
  }
  if (
    code === "INTERNAL_ERROR" ||
    /database|postgres|supabase|couldn'?t load data|query failed/i.test(message)
  ) {
    return "DATABASE";
  }
  if (/network|fetch failed|timeout|offline|failed to fetch/i.test(message)) {
    return "NETWORK";
  }
  if (/render|hydrat|chunk|loading/i.test(message)) {
    return "RENDER";
  }
  return "UNKNOWN";
}

export function failureKindCopy(kind: FailureKind): { title: string; guidance: string } {
  switch (kind) {
    case "AUTH":
      return {
        title: "Sign-in required",
        guidance: "Your session ended. Sign in again. This is not a data error.",
      };
    case "PERMISSION":
      return {
        title: "Access denied",
        guidance: "Your account cannot open this resource. Your session was not cleared.",
      };
    case "NETWORK":
      return {
        title: "Network problem",
        guidance: "Check connectivity, then retry. You were not signed out.",
      };
    case "DATABASE":
      return {
        title: "Couldn’t load data",
        guidance: "A server data error occurred. Retry once. You were not signed out.",
      };
    case "VALIDATION":
      return {
        title: "Invalid information",
        guidance: "Correct the highlighted fields and try again.",
      };
    case "CONFLICT":
      return {
        title: "Update conflict",
        guidance: "Someone else changed this record. Reload, then continue.",
      };
    case "RENDER":
      return {
        title: "Page couldn’t load",
        guidance: "Retry to reload this view. Your session was not cleared.",
      };
    default:
      return {
        title: "Something went wrong",
        guidance: "Retry once. If it continues, contact support with the time of the error.",
      };
  }
}
