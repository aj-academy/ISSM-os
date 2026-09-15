import { describe, expect, it } from "vitest";
import { masterStatusAuditAction } from "@/server/services/academic-masters/audit-actions";

describe("MASTER-15 audit actions", () => {
  it("uses MASTER_ARCHIVED and MASTER_REACTIVATED", () => {
    expect(masterStatusAuditAction("ARCHIVED")).toBe("MASTER_ARCHIVED");
    expect(masterStatusAuditAction("ACTIVE")).toBe("MASTER_REACTIVATED");
  });
});
