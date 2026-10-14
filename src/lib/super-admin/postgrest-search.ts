/**
 * Builds a PostgREST `or` filter for case-insensitive search.
 * The value is quoted so commas, parentheses, dots, and quotes stay inside
 * the pattern instead of changing the filter grammar. LIKE wildcards in the
 * user's text are escaped so they match literally.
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

function escapePostgrestLike(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/%/g, "\\%")
    .replace(/_/g, "\\_");
}
