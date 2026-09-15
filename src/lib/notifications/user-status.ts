export function emailActionForUserStatus(status: string | null | undefined) {
  if (status === "ACTIVE") return "SEND" as const;
  return "SKIPPED" as const;
}
