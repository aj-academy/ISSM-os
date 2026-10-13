/** Historical placement campus code. Never substitute the live qualification campus. */
export function historicalPlacementCampus(
  snapshot: string | null | undefined,
): string | null {
  const code = snapshot?.trim() ?? "";
  return code.length > 0 ? code : null;
}
