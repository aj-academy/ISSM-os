/**
 * A conducted row is visible only when it belongs to the signed-in student.
 * A class that was not conducted stays visible without copying another student's mark.
 */
export function keepStudentAttendanceHistoryRow(
  conductStatus: string,
  entryBelongsToViewer: boolean,
): boolean {
  if (conductStatus !== "CONDUCTED") return true;
  return entryBelongsToViewer;
}
