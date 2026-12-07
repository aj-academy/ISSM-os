import { describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors/app-error";

vi.mock("server-only", () => ({}));

import {
  assertCanAccessAssignedApplication,
  canAccessAssignedApplication,
  isCounsellorApplicationScoped,
  mustHideUnassignedApplications,
  resolveApplicationListOwnerFilter,
} from "@/server/services/admissions/application-access";

const COUNSELLOR_A = "aaaaaaaa-4444-4000-8000-000000000001";
const COUNSELLOR_B = "aaaaaaaa-4444-4000-8000-000000000002";
const INST = "aaaaaaaa-0000-4000-8000-000000000001";

function ctxFor(
  userId: string,
  options: {
    canManageLeadOps?: boolean;
    canViewUnassignedLeads?: boolean;
    admissionsRole?: string;
  } = {},
) {
  const canManageLeadOps = options.canManageLeadOps ?? false;
  const canViewUnassignedLeads = options.canViewUnassignedLeads ?? false;
  const admissionsRole =
    options.admissionsRole ??
    (canManageLeadOps ? "ADMISSIONS_MANAGER" : "COUNSELLOR");
  return {
    session: {
      user: { id: userId, institution_id: INST },
      roles: [canManageLeadOps ? "MODULE_ADMIN" : "COUNSELLOR"],
    },
    canManageLeadOps,
    canViewUnassignedLeads,
    admissionsRole,
  } as Parameters<typeof canAccessAssignedApplication>[0];
}

describe("application-access ownership isolation", () => {
  it("hides unassigned applications from non-admin viewers", () => {
    expect(canAccessAssignedApplication(ctxFor(COUNSELLOR_A), null)).toBe(false);
    expect(
      canAccessAssignedApplication(
        ctxFor(COUNSELLOR_A, { canManageLeadOps: true, admissionsRole: "ADMISSIONS_MANAGER" }),
        null,
      ),
    ).toBe(false);
    expect(
      canAccessAssignedApplication(
        ctxFor(COUNSELLOR_A, {
          canManageLeadOps: true,
          canViewUnassignedLeads: true,
          admissionsRole: "ADMISSIONS_ADMIN",
        }),
        null,
      ),
    ).toBe(true);
  });

  it("limits counsellors to their own assigned portfolio", () => {
    const counsellor = ctxFor(COUNSELLOR_A);
    expect(canAccessAssignedApplication(counsellor, COUNSELLOR_A)).toBe(true);
    expect(canAccessAssignedApplication(counsellor, COUNSELLOR_B)).toBe(false);
    expect(() => assertCanAccessAssignedApplication(counsellor, COUNSELLOR_B)).toThrow(AppError);
  });

  it("allows lead-ops managers and workflow readers to see assigned applications", () => {
    expect(
      canAccessAssignedApplication(
        ctxFor(COUNSELLOR_A, { canManageLeadOps: true, admissionsRole: "ADMISSIONS_MANAGER" }),
        COUNSELLOR_B,
      ),
    ).toBe(true);
    expect(
      canAccessAssignedApplication(
        ctxFor(COUNSELLOR_A, {
          canManageLeadOps: false,
          admissionsRole: "APPLICATION_REVIEWER",
        }),
        COUNSELLOR_B,
      ),
    ).toBe(true);
  });

  it("forces counsellor list scope and hides unassigned for managers without admin grant", () => {
    const counsellorScope = resolveApplicationListOwnerFilter(ctxFor(COUNSELLOR_A));
    expect(counsellorScope).toEqual({
      forcedOwnerId: COUNSELLOR_A,
      hideUnassigned: true,
    });
    expect(isCounsellorApplicationScoped(ctxFor(COUNSELLOR_A))).toBe(true);

    const managerScope = resolveApplicationListOwnerFilter(
      ctxFor(COUNSELLOR_A, { canManageLeadOps: true, admissionsRole: "ADMISSIONS_MANAGER" }),
    );
    expect(managerScope).toEqual({ forcedOwnerId: null, hideUnassigned: true });
    expect(
      mustHideUnassignedApplications(
        ctxFor(COUNSELLOR_A, { canManageLeadOps: true, admissionsRole: "ADMISSIONS_MANAGER" }),
      ),
    ).toBe(true);
  });
});
