import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  hasActiveAuthUserChanged,
  parseStoredActiveAuthUser,
  SIGNED_OUT_SENTINEL,
} from "@/lib/auth/active-identity-sync";
import { AppError } from "@/lib/errors/app-error";

vi.mock("server-only", () => ({}));

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const ADMIN_ID = "73a3f720-89ea-4bb5-a8f2-bdf81fd9cb7a";
const OTHER_ADMIN_ID = "ffde43c1-1476-4298-829c-adcb0c2b236a";
const COUNSELLOR_ID = "ff02ba03-2ec2-4dd3-aa4f-6244bd8ae6b6";

describe("cross-tab active auth identity sync", () => {
  it("detects when another tab signs in as a different user or signs out", () => {
    expect(hasActiveAuthUserChanged(ADMIN_ID, ADMIN_ID)).toBe(false);
    expect(hasActiveAuthUserChanged(ADMIN_ID, COUNSELLOR_ID)).toBe(true);
    expect(hasActiveAuthUserChanged(ADMIN_ID, null)).toBe(true);
    expect(parseStoredActiveAuthUser(SIGNED_OUT_SENTINEL)).toBeNull();
    expect(parseStoredActiveAuthUser("")).toBeNull();
    expect(parseStoredActiveAuthUser(null)).toBeNull();
    expect(parseStoredActiveAuthUser(COUNSELLOR_ID)).toBe(COUNSELLOR_ID);
  });

  it("mounts AuthIdentityGuard unconditionally in ProtectedLayout and broadcasts sign-out", () => {
    const layout = read("src/app/(protected)/layout.tsx");
    const guard = read("src/components/auth/auth-identity-guard.tsx");
    const signOut = read("src/components/layout/sign-out-button.tsx");
    const authActions = read("src/server/auth/actions.ts");

    expect(layout).toContain("AuthIdentityGuard");
    expect(layout).toContain("renderedUserId={renderedUserId}");
    expect(guard).toContain("broadcastActiveAuthUser(renderedUserId)");
    expect(guard).toContain("getCurrentAuthUserIdAction");
    expect(guard).toContain('window.addEventListener("storage"');
    expect(guard).not.toContain('window.addEventListener("focus"');
    expect(guard).toContain('document.addEventListener("visibilitychange"');
    // Explicit user action only — auto-reload caused multi-tab ping-pong.
    expect(guard).toContain("window.location.reload()");
    expect(guard).toContain("blockForStaleIdentity");
    expect(guard).toContain("skipAnnounce");
    expect(signOut).toContain("broadcastActiveAuthUser(null)");
    expect(authActions).toContain("export async function getCurrentAuthUserIdAction");
  });

  it("rejects stale Admin tab mutations with FORBIDDEN when browser session switched to Counsellor", async () => {
    const { assertLeadAssignmentActorMatchesSession } = await import(
      "@/server/authz/admissions"
    );
    type Ctx = Parameters<typeof assertLeadAssignmentActorMatchesSession>[0];

    const counsellorCtx = {
      session: { user: { id: COUNSELLOR_ID, institution_id: "inst-1" }, roles: [], moduleRoles: [] },
      canManageLeadOps: false,
      canAssignLeads: false,
      canViewUnassignedLeads: false,
    } as unknown as Ctx;

    expect(() => assertLeadAssignmentActorMatchesSession(counsellorCtx, ADMIN_ID)).toThrow(AppError);
    try {
      assertLeadAssignmentActorMatchesSession(counsellorCtx, ADMIN_ID);
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe("FORBIDDEN");
      expect((error as AppError).safeMessage).toMatch(/active session switched/i);
    }

    const otherAdminCtx = {
      session: { user: { id: OTHER_ADMIN_ID, institution_id: "inst-1" }, roles: [], moduleRoles: [] },
      canManageLeadOps: true,
      canAssignLeads: true,
      canViewUnassignedLeads: true,
    } as unknown as Ctx;

    try {
      assertLeadAssignmentActorMatchesSession(otherAdminCtx, ADMIN_ID);
      expect.unreachable("Expected CONFLICT error");
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe("CONFLICT");
    }

    // Matching session passes cleanly.
    expect(() => assertLeadAssignmentActorMatchesSession(otherAdminCtx, OTHER_ADMIN_ID)).not.toThrow();
    expect(() => assertLeadAssignmentActorMatchesSession(otherAdminCtx, null)).not.toThrow();
  });

  it("wires expectedActorUserId from Leads page through LeadAssignDialog to assignment actions", () => {
    const page = read("src/app/(protected)/admissions/leads/page.tsx");
    const workspace = read("src/components/admissions/leads-workspace.tsx");
    const dialog = read("src/components/admissions/lead-assign-dialog.tsx");
    const service = read("src/server/services/admissions/lead-assignment.ts");

    expect(page).toContain("currentUserId={ctx.session.user.id}");
    expect(workspace).toContain("expectedActorUserId={currentUserId}");
    expect(dialog).toContain('bulkData.set("expectedActorUserId"');
    expect(dialog).toContain('reassignData.set("expectedActorUserId"');
    expect(dialog).toContain('assignData.set("expectedActorUserId"');
    expect(service).toContain("requireAdmissionsReassignLeads(params.expectedActorUserId)");
    expect(service).toContain("requireAdmissionsAssignLeads(extractOptionalActorUserId(input))");
  });
});
