/** Next institution-local vendor code: VP-000001, VP-000002, … */
export function nextAdmissionVendorCode(existingCodes: string[]): string {
  let max = 0;
  for (const raw of existingCodes) {
    const match = /^VP-(\d+)$/i.exec(String(raw ?? "").trim());
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `VP-${String(max + 1).padStart(6, "0")}`;
}
