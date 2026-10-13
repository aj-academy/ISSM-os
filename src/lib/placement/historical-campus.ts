/** Historical placement campus. Never substitute the live qualification campus. */
export function historicalPlacementCampus(
  snapshot: string | null | undefined,
): "ALU" | "MUST" | null {
  if (snapshot === "ALU" || snapshot === "MUST") return snapshot;
  return null;
}
