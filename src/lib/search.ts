export function sanitizeSearchTerm(value: string) {
  return value
    .trim()
    .replaceAll("%", "\\%")
    .replaceAll(",", " ")
    .replaceAll("(", " ")
    .replaceAll(")", " ");
}
