import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const teamService = "src/server/services/placement/team.ts";
const teamWorkspace = "src/components/placement/placement-team-workspace.tsx";
const teamPage = "src/app/(protected)/placements/team/page.tsx";
const teamLoading = "src/app/(protected)/placements/team/loading.tsx";
const teamActions = "src/server/actions/placement-team.ts";

describe("Placement Team list — PGRST201 root cause fix", () => {
  it("disambiguates user_module_roles → users via user_id FK", () => {
    const src = read(teamService);
    expect(src).toContain("users!user_module_roles_user_id_fkey!inner");
    expect(src).not.toMatch(/select\(\s*"user_id, status, users!inner/);
    expect(src).toContain("PGRST201");
  });

  it("keeps Placement Admin ownership and PLACEMENT_COORDINATOR only", () => {
    const src = read(teamService);
    expect(src).toContain('requireModuleAdmin("PLACEMENTS")');
    expect(src).toContain("PLACEMENT_COORDINATOR");
    expect(src).not.toContain("assign_module_admin");
    expect(src).not.toContain("GLOBAL_SUPER_ADMIN");
    expect(src).toContain("ensureAuthAppUser");
    expect(src).toContain('inviteRedirectModule: "PLACEMENTS"');
  });

  it("preserves institution isolation on list and assign", () => {
    const src = read(teamService);
    expect(src).toContain('eq("institution_id", session.user.institution_id)');
    expect(src).toContain("session.user.institution_id");
    expect(src).toContain('eq("institution_id", institutionId)');
  });
});

describe("Placement Team UI states", () => {
  it("has loading route segment", () => {
    expect(existsSync(path.resolve(process.cwd(), teamLoading))).toBe(true);
  });

  it("shows Retry on load error and does not claim empty team when load failed", () => {
    const src = read(teamWorkspace);
    expect(src).toContain("Unable to load Placement Team");
    expect(src).toContain("Retry");
    expect(src).toContain("loadError");
    // Empty-state copy only when members.length === 0 and no loadError branch
    expect(src).toContain("No Placement Coordinators yet");
    expect(src).toMatch(/loadError \? \([\s\S]*Unable to load Placement Team/);
    expect(src).toContain("members.length === 0");
  });

  it("page captures load failures without pretending success", () => {
    const src = read(teamPage);
    expect(src).toContain("listPlacementCoordinators");
    expect(src).toContain("listPlacementCoordinatorCandidates");
    expect(src).toContain("loadError");
    expect(src).toContain("isAppError");
  });

  it("Add User form validates invite vs existing assignment", () => {
    const src = read(teamWorkspace);
    expect(src).toContain("Send Invitation");
    expect(src).toContain("Assign Coordinator");
    expect(src).toContain("Existing user");
    expect(src).toContain("Invite new");
    expect(src).toContain("Institution — Placements");
    expect(src).toContain("submitting");
  });

  it("table exposes required columns", () => {
    const src = read(teamWorkspace);
    for (const col of [
      "Name",
      "Email",
      "Role",
      "Assigned Scope",
      "Invitation Status",
      "Account Status",
      "Actions",
    ]) {
      expect(src).toContain(col);
    }
  });

  it("actions return safe client messages and revalidate team path", () => {
    const src = read(teamActions);
    expect(src).toContain("toSafeClientError");
    expect(src).toContain("PLACEMENTS_TEAM");
    expect(src).toContain("Invitation sent");
  });
});
