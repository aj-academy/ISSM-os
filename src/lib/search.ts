/** Match `%`, `_` and `\` literally inside a LIKE / ILIKE pattern. */
export function escapeLikePattern(value: string) {
  return value.replace(/[\\%_]/g, "\\$&");
}

export function sanitizeSearchTerm(value: string) {
  return value
    .trim()
    .replaceAll("%", "\\%")
    .replaceAll(",", " ")
    .replaceAll("(", " ")
    .replaceAll(")", " ");
}
