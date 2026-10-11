/** Applicant-name search is resolved in bounded pages, then applied in id chunks. */
export const APPLICATION_SEARCH_APPLICANT_BATCH = 200;
export const APPLICATION_SEARCH_ID_CHUNK = 40;

export function chunkIds(ids: readonly string[], size: number): string[][] {
  if (!Number.isInteger(size) || size < 1) {
    throw new Error("Invalid id chunk size.");
  }
  const chunks: string[][] = [];
  for (let index = 0; index < ids.length; index += size) {
    chunks.push(ids.slice(index, index + size));
  }
  return chunks;
}

export function mergeRowsById<T extends { id: string; created_at?: string | null }>(
  rows: readonly T[],
): T[] {
  const seen = new Set<string>();
  const unique: T[] = [];
  for (const row of rows) {
    if (!row?.id || seen.has(row.id)) continue;
    seen.add(row.id);
    unique.push(row);
  }
  unique.sort((left, right) => {
    const leftAt = left.created_at ?? "";
    const rightAt = right.created_at ?? "";
    if (leftAt !== rightAt) return leftAt < rightAt ? 1 : -1;
    if (left.id === right.id) return 0;
    return left.id < right.id ? 1 : -1;
  });
  return unique;
}
