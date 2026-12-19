export function excludeHiddenIds<T extends { id: string }>(
  rows: T[],
  hiddenIds: readonly string[],
): T[] {
  if (hiddenIds.length === 0) return rows;
  const hidden = new Set(hiddenIds);
  return rows.filter((row) => !hidden.has(row.id));
}

export function applyHiddenIdExclusion<
  T extends { not: (column: string, operator: string, value: string) => T },
>(request: T, hiddenIds: readonly string[]): T {
  if (hiddenIds.length === 0) return request;
  return request.not("id", "in", `(${hiddenIds.join(",")})`);
}
