import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  campusAccessAllowed,
  resolveAuthorizedOperationalCampusId,
  resolveCampusView,
} from "@/lib/campus/view-context";

const migration = readFileSync(
  join(process.cwd(), "supabase/migrations/20261208180000_user_campus_multi_membership.sql"),
  "utf8",
);

describe("user campus multi-membership migration", () => {
  it("replaces one-active-per-user with one-active-per-user-campus", () => {
    expect(migration).toContain("drop index if exists public.user_campus_access_one_active_uidx");
    expect(migration).toContain("user_campus_access_one_active_user_campus_uidx");
    expect(migration).toContain("on public.user_campus_access (user_id, campus_id)");
  });

  it("authorizes by membership set and adds revoke", () => {
    expect(migration).toContain("current_app_user_has_any_active_campus");
    expect(migration).toContain("revoke_user_campus_access");
    expect(migration).toContain("CAMPUS_LAST_MEMBERSHIP");
    expect(migration).not.toMatch(
      /create or replace function public\.current_app_user_campus_id[\s\S]*CAMPUS_ACCESS_AMBIGUOUS/,
    );
  });

  it("keeps admissions/placements single-campus grant guard", () => {
    expect(migration).toContain("ADMISSIONS");
    expect(migration).toContain("PLACEMENTS");
    expect(migration).toContain("CAMPUS_MISMATCH");
  });
});

describe("campus access helpers for multi-membership", () => {
  it("allows any granted campus membership", () => {
    expect(
      campusAccessAllowed({
        isGlobalSuperAdmin: false,
        isSelf: false,
        rowCampusId: "must",
        grantedCampusIds: ["alu", "must"],
      }),
    ).toBe(true);
    expect(
      campusAccessAllowed({
        isGlobalSuperAdmin: false,
        isSelf: false,
        rowCampusId: "other",
        grantedCampusIds: ["alu", "must"],
      }),
    ).toBe(false);
  });

  it("resolves operational campus from cookie within authorized set", () => {
    expect(
      resolveAuthorizedOperationalCampusId({
        authorizedCampusIds: ["alu", "must"],
        cookieCampusId: "must",
      }),
    ).toBe("must");
    expect(
      resolveAuthorizedOperationalCampusId({
        authorizedCampusIds: ["alu", "must"],
        cookieCampusId: "foreign",
      }),
    ).toBeNull();
    expect(
      resolveAuthorizedOperationalCampusId({
        authorizedCampusIds: ["alu"],
        cookieCampusId: null,
      }),
    ).toBe("alu");
  });

  it("exposes staff campus selector when allowed", () => {
    const view = resolveCampusView({
      isGlobalSuperAdmin: false,
      allowStaffSelector: true,
      campuses: [
        { id: "alu", code: "ALU", name: "Alagappa", displayOrder: 1, status: "ACTIVE" },
        { id: "must", code: "MUST", name: "Malaysian", displayOrder: 2, status: "ACTIVE" },
      ],
      cookieCampusId: "alu",
    });
    expect(view?.interaction).toBe("selector");
    expect(view?.selected?.id).toBe("alu");
    expect(view?.campuses).toHaveLength(2);
  });
});
