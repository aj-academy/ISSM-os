import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  admissionLeadAssignSchema,
  admissionLeadBulkAssignSchema,
  admissionLeadReassignSchema,
} from "@/lib/validation/admissions";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const UUID_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const UUID_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

describe("admissions lead reassignment reason policy", () => {
  it("allows optional reason on first-assignment payloads", () => {
    expect(
      admissionLeadAssignSchema.safeParse({
        id: UUID_A,
        assignedToUserId: UUID_B,
      }).success,
    ).toBe(true);
    expect(
      admissionLeadAssignSchema.safeParse({
        id: UUID_A,
        assignedToUserId: UUID_B,
        reason: "Priority programme follow-up.",
      }).success,
    ).toBe(true);
    expect(
      admissionLeadAssignSchema.safeParse({
        id: UUID_A,
        assignedToUserId: UUID_B,
        reason: "   ",
      }).data?.reason,
    ).toBeNull();
  });

  it("requires a meaningful reason for single reassignment payloads", () => {
    expect(
      admissionLeadReassignSchema.safeParse({
        leadId: UUID_A,
        newAssigneeUserId: UUID_B,
        reason: "Student requested counsellor change.",
      }).success,
    ).toBe(true);
    expect(
      admissionLeadReassignSchema.safeParse({
        leadId: UUID_A,
        newAssigneeUserId: UUID_B,
        reason: "",
      }).success,
    ).toBe(false);
    expect(
      admissionLeadReassignSchema.safeParse({
        leadId: UUID_A,
        newAssigneeUserId: UUID_B,
        reason: "\t  \n",
      }).success,
    ).toBe(false);
  });

  it("keeps bulk reason optional at schema level and enforces reassignment in the service", () => {
    expect(
      admissionLeadBulkAssignSchema.safeParse({
        leadIds: [UUID_A],
        assigneeUserId: UUID_B,
      }).success,
    ).toBe(true);
    expect(
      admissionLeadBulkAssignSchema.safeParse({
        leadIds: [UUID_A],
        assigneeUserId: UUID_B,
        reason: "Inactive portfolio transfer.",
      }).success,
    ).toBe(true);

    const service = read("src/server/services/admissions/lead-assignment.ts");
    const leadsService = read("src/server/services/admissions/leads.ts");
    expect(service).toContain("needsReassignmentReason");
    expect(service).toContain("A reason is required when reassigning one or more leads.");
    expect(service).not.toContain("Bulk reassignment by lead-ops manager.");
    expect(leadsService).toContain("A reason is required to reassign this lead.");
    expect(leadsService).toContain("System: manual first assignment.");
    expect(leadsService).not.toContain('"Manual reassignment."');
  });

  it("wires dialog and bulk entry points to preserve operator-authored reasons", () => {
    const dialog = read("src/components/admissions/lead-assign-dialog.tsx");
    const workspace = read("src/components/admissions/leads-workspace.tsx");
    expect(dialog).toContain("Reason for Reassignment (Required)");
    expect(dialog).toContain("bulkNeedsReason");
    expect(dialog).toContain("assignData.set(\"reason\"");
    expect(dialog).toContain("reassignData.set(\"reason\"");
    expect(dialog).toContain("bulkData.set(\"reason\"");
    expect(workspace).toContain("assignedCount");
    expect(workspace).toContain("unassignedCount");
  });
});
