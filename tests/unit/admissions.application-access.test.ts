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
import {
  canAccessAssignedLead,
  isCounsellorLeadScoped,
  resolveCounsellorListOwnerFilter,
} from "@/server/services/admissions/lead-access";

const COUNSELLOR_A = "aaaaaaaa-4444-4000-8000-000000000001";
const COUNSELLOR_B = "aaaaaaaa-4444-4000-8000-000000000002";
const INST = "aaaaaaaa-0000-4000-8000-000000000001";

function ctxFor(
  userId: string,
  options: {
    canViewUnassignedLeads?: boolean;
    admissionsRole?: string;
  } = {},
) {
  const canViewUnassignedLeads = options.canViewUnassignedLeads ?? false;
  const admissionsRole =
    options.admissionsRole ??
    (canViewUnassignedLeads ? "ADMISSIONS_ADMIN" : "COUNSELLOR");
  return {
    session: {
      user: { id: userId, institution_id: INST },
      roles: [canViewUnassignedLeads ? "MODULE_ADMIN" : "COUNSELLOR"],
    },
    canManageLeadOps: canViewUnassignedLeads || admissionsRole === "ADMISSIONS_MANAGER",
    canViewUnassignedLeads,
    admissionsRole,
  } as Parameters<typeof canAccessAssignedApplication>[0] & {
    canManageLeadOps: boolean;
  };
}

describe("strict portfolio ownership isolation", () => {
  it("limits unassigned and foreign assigned apps to portfolio viewers only", () => {
    const counsellor = ctxFor(COUNSELLOR_A);
    const manager = ctxFor(COUNSELLOR_A, {
      admissionsRole: "ADMISSIONS_MANAGER",
      canViewUnassignedLeads: true,
    });
    const reviewer = ctxFor(COUNSELLOR_A, {
      admissionsRole: "APPLICATION_REVIEWER",
      canViewUnassignedLeads: false,
    });
    const admin = ctxFor(COUNSELLOR_A, {
      canViewUnassignedLeads: true,
      admissionsRole: "ADMISSIONS_ADMIN",
    });

    expect(canAccessAssignedApplication(counsellor, null)).toBe(false);
    expect(canAccessAssignedApplication(manager, null)).toBe(true);
    expect(canAccessAssignedApplication(reviewer, COUNSELLOR_B)).toBe(false);
    expect(canAccessAssignedApplication(counsellor, COUNSELLOR_A)).toBe(true);
    expect(canAccessAssignedApplication(counsellor, COUNSELLOR_B)).toBe(false);
    expect(canAccessAssignedApplication(admin, null)).toBe(true);
    expect(canAccessAssignedApplication(admin, COUNSELLOR_B)).toBe(true);
    expect(canAccessAssignedApplication(manager, COUNSELLOR_B)).toBe(true);
    expect(() => assertCanAccessAssignedApplication(counsellor, COUNSELLOR_B)).toThrow(AppError);
  });

  it("forces counsellor list scope while Managers browse the full portfolio", () => {
    const counsellorScope = resolveApplicationListOwnerFilter(ctxFor(COUNSELLOR_A));
    expect(counsellorScope).toEqual({
      forcedOwnerId: COUNSELLOR_A,
      hideUnassigned: true,
    });
    expect(isCounsellorApplicationScoped(ctxFor(COUNSELLOR_A))).toBe(true);

    const manager = ctxFor(COUNSELLOR_A, {
      admissionsRole: "ADMISSIONS_MANAGER",
      canViewUnassignedLeads: true,
    });
    expect(resolveApplicationListOwnerFilter(manager)).toEqual({
      forcedOwnerId: null,
      hideUnassigned: false,
    });
    expect(mustHideUnassignedApplications(manager)).toBe(false);

    expect(canAccessAssignedLead(manager, COUNSELLOR_B)).toBe(true);
    expect(canAccessAssignedLead(manager, COUNSELLOR_A)).toBe(true);
    expect(resolveCounsellorListOwnerFilter(manager)).toEqual({
      forcedOwnerId: null,
      rejectUnassignedQueue: false,
    });
    expect(isCounsellorLeadScoped(manager)).toBe(false);
  });
});
