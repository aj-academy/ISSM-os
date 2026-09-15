export function importConfirmMode(status: string) {
  if (status === "COMPLETED") return "NOOP";
  if (status === "PREVIEWED" || status === "FAILED" || status === "IMPORTING") {
    return "PROCESS";
  }
  return "REJECT";
}
