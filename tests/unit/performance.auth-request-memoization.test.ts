import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string) {
  return readFileSync(path.resolve(process.cwd(), rel), "utf8");
}

describe("Performance — Admissions/auth request memoization", () => {
  it("memoizes requireAdmissionsUser with React cache (not unstable_cache)", () => {
    const src = read("src/server/authz/admissions.ts");
    expect(src).toMatch(/import\s*\{\s*cache\s*\}\s*from\s*["']react["']/);
    expect(src).toContain("export const requireAdmissionsUser = cache(");
    expect(src).not.toContain("unstable_cache");
    expect(src).not.toMatch(/Redis|lru-cache/i);
  });

  it("memoizes Admissions dashboard context and campus chrome", () => {
    const memberships = read("src/server/services/admissions/memberships.ts");
    const campuses = read("src/server/services/campuses/access.ts");
    expect(memberships).toContain("export const getAdmissionsDashboardContext = cache(");
    expect(memberships).not.toContain("unstable_cache");
    expect(campuses).toContain("export const loadDashboardCampusView = cache(");
    expect(campuses).not.toContain("unstable_cache");
  });

  it("batches Admissions membership role probes for login landing", () => {
    const loginRole = read("src/server/authz/login-role.ts");
    const landing = read("src/server/authz/post-login-landing.ts");
    expect(loginRole).toContain("export const listActiveAdmissionsStaffRolesForUser = cache(");
    expect(loginRole).toContain("listActiveAdmissionsStaffRolesForUser(session.user.id)");
    expect(loginRole).not.toMatch(/\.eq\("role_code", role\)[\s\S]*maybeSingle/);
    expect(landing).toContain("listActiveAdmissionsStaffRolesForUser");
    expect(landing).not.toContain("createAuthenticatedServerClient");
  });

  it("Admissions layout prefers context load before guard fallback", () => {
    const layout = read("src/app/(protected)/admissions/layout.tsx");
    const fnStart = layout.indexOf("export default async function AdmissionsLayout");
    const body = layout.slice(fnStart);
    const contextIdx = body.indexOf("await getAdmissionsDashboardContext");
    const guardIdx = body.indexOf("await guardAdmissionsStaffRoute");
    expect(contextIdx).toBeGreaterThanOrEqual(0);
    expect(guardIdx).toBeGreaterThan(contextIdx);
  });
});
