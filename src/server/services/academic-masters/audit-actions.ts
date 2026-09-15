export function masterStatusAuditAction(nextStatus: "ACTIVE" | "ARCHIVED") {
  return nextStatus === "ARCHIVED" ? "MASTER_ARCHIVED" : "MASTER_REACTIVATED";
}
