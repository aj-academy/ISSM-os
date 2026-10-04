/** Visible company, drive, and role text. Stored codes and names stay unchanged. */
export function placementReadableLabel(value: string | null | undefined) {
  const text = (value ?? "").trim();
  const stripped = text.replace(/^(?:DEMO|UAT)[\s_-]+/i, "").trim();
  return stripped || text;
}
