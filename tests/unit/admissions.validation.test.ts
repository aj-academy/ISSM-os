import { describe, expect, it } from "vitest";
import { MAX_PAGE_SIZE } from "@/lib/pagination";
import {
  admissionsListQuerySchema,
  admissionsMembershipStatusSchema,
  admissionsRoleAssignSchema,
  admissionsRoleUpdateSchema,
  admissionsUserSearchSchema,
} from "@/lib/validation/admissions";

const USER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

describe("admissions validation", () => {
  it("accepts an approved role assignment and rejects invalid roles", () => {
    expect(admissionsRoleAssignSchema.parse({ userId: USER, roleCode: "COUNSELLOR" })).toEqual({
      userId: USER,
      roleCode: "COUNSELLOR",
    });
    expect(
      admissionsRoleAssignSchema.parse({ userId: USER, roleCode: "PANEL_MEMBER" }).roleCode,
    ).toBe("PANEL_MEMBER");
    expect(admissionsRoleAssignSchema.safeParse({ userId: USER, roleCode: "SUPER_ADMIN" }).success).toBe(
      false,
    );
    expect(
      admissionsRoleAssignSchema.safeParse({ userId: USER, roleCode: "FINANCE_OFFICER" }).success,
    ).toBe(false);
    expect(admissionsRoleAssignSchema.safeParse({ userId: "not-a-uuid", roleCode: "COUNSELLOR" }).success).toBe(
      false,
    );
  });

  it("rejects privileged extra properties including institution_id", () => {
    expect(
      admissionsRoleAssignSchema.safeParse({
        userId: USER,
        roleCode: "COUNSELLOR",
        institution_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      }).success,
    ).toBe(false);
    expect(
      admissionsRoleUpdateSchema.safeParse({
        id: USER,
        roleCode: "ADMISSIONS_ADMIN",
        status: "ACTIVE",
      }).success,
    ).toBe(false);
  });

  it("rejects invalid membership status values", () => {
    expect(
      admissionsMembershipStatusSchema.parse({ id: USER, status: "SUSPENDED" }).status,
    ).toBe("SUSPENDED");
    expect(admissionsMembershipStatusSchema.safeParse({ id: USER, status: "DELETED" }).success).toBe(
      false,
    );
  });

  it("bounds pagination and search length", () => {
    const query = admissionsListQuerySchema.parse({
      page: "0",
      pageSize: "9999",
      search: `  ${"a".repeat(120)}  `,
      status: "NOPE",
    });
    expect(query.page).toBe(1);
    expect(query.pageSize).toBe(MAX_PAGE_SIZE);
    expect(query.search.length).toBe(80);
    expect(query.status).toBe("ACTIVE");

    const users = admissionsUserSearchSchema.parse({ page: 2, pageSize: 20, search: "Ravi" });
    expect(users.page).toBe(2);
    expect(users.search).toBe("Ravi");
  });
});
