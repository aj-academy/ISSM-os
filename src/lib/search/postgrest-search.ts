/**
 * Safe PostgREST `or` filter builders for case-insensitive search.
 * Quote + escape user input so commas, parentheses, quotes, and LIKE
 * wildcards cannot change filter grammar.
 */
const MAX_SEARCH_LENGTH = 80;

export function postgrestIlikeOr(
  columns: readonly string[],
  raw: string | undefined,
): string | null {
  const term = raw?.trim() ?? "";
  if (!term || columns.length === 0) return null;
  const pattern = escapePostgrestLike(term.slice(0, MAX_SEARCH_LENGTH));
  return columns.map((column) => `${column}.ilike."%${pattern}%"`).join(",");
}

export function escapePostgrestLike(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/%/g, "\\%")
    .replace(/_/g, "\\_");
}
