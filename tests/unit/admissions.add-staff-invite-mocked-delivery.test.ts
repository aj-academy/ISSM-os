/**
 * Safe Add Staff invitation scenarios with Auth invite delivery mocked.
 * Never calls real Supabase Auth SMTP and never creates Production staff.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { isIdentityVisibleToActor } from "@/lib/identity/data-class";
import { admissionsStaffInviteSchema } from "@/lib/validation/admissions";

const {
  inviteUserByEmail,
  getUserById,
  listUsers,
  usersById,
  usersByEmail,
} = vi.hoisted(() => ({
  inviteUserByEmail: vi.fn(),
  getUserById: vi.fn(),
  listUsers: vi.fn(),
  usersById: new Map<string, { id: string }>(),
  usersByEmail: new Map<string, { id: string; email: string; institution_id: string }>(),
}));

vi.mock("server-only", () => ({}));

vi.mock("@/lib/env/server", () => ({
  isServiceRoleConfigured: () => true,
}));

vi.mock("@/lib/env/app-url", () => ({
  authInviteRedirectTo: (moduleCode: string) =>
    `https://app.test/auth/callback?next=${encodeURIComponent(`/reset-password?module=${moduleCode}`)}`,
}));

vi.mock("@/lib/logger/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

vi.mock("@/server/db/service-role-client", () => ({
  createServiceRoleClient: () => ({
    auth: {
      admin: {
        inviteUserByEmail,
        getUserById,
        listUsers,
      },
    },
    from: (table: string) => {
      if (table !== "users") {
        throw new Error(`unexpected table ${table}`);
      }
      const state: {
        eqFilters: Record<string, string>;
        idEq?: string;
        mode: "byId" | "byEmail";
      } = { eqFilters: {}, mode: "byId" };

      const api = {
        select: () => api,
        eq: (col: string, value: string) => {
          state.eqFilters[col] = value;
          if (col === "id") {
            state.idEq = value;
            state.mode = "byId";
          }
          if (col === "institution_id") state.mode = "byEmail";
          return api;
        },
        ilike: () => api,
        maybeSingle: async () => {
          if (state.mode === "byId" && state.idEq) {
            return { data: usersById.get(state.idEq) ?? null, error: null };
          }
          return { data: null, error: null };
        },
        then: undefined as undefined,
      };

      Object.assign(api, {
        then(
          onFulfilled?: ((value: { data: unknown; error: null }) => unknown) | null,
          onRejected?: ((reason: unknown) => unknown) | null,
        ) {
          const institutionId = state.eqFilters.institution_id;
          const rows = [...usersByEmail.values()].filter(
            (row) => row.institution_id === institutionId,
          );
          return Promise.resolve({ data: rows, error: null }).then(
            onFulfilled ?? undefined,
            onRejected ?? undefined,
          );
        },
      });

      return api;
    },
  }),
}));

import { ensureAuthAppUser } from "@/server/services/user-provisioning/provision";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const workspace = read("src/components/admissions/team-workspace.tsx");
const staffInvite = read("src/server/services/admissions/staff-invite.ts");

const INSTITUTION = "inst-add-staff-1";
const NEW_EMAIL = "new.staff@college.example";
const EXISTING_EMAIL = "existing.staff@college.example";
const NEW_AUTH_ID = "auth-new-staff-1";
const EXISTING_AUTH_ID = "auth-existing-staff-1";

const PROTECTED_ACCOUNT_MESSAGE =
  "This email belongs to a protected account outside your data scope and cannot be modified here.";

beforeEach(() => {
  inviteUserByEmail.mockReset();
  getUserById.mockReset();
  listUsers.mockReset();
  usersById.clear();
  usersByEmail.clear();
});

describe("Add Staff scenarios — blank open / stale / incomplete (UI contracts)", () => {
  it("opening Add Staff with blank fields does not prefill a server error", () => {
    expect(workspace).toContain("setInviteSessionKey((key) => key + 1)");
    expect(workspace).toContain("key={sessionKey}");
    expect(workspace).toContain('value={email}');
    expect(workspace).toContain("lastAttemptEmailRef");
    // Server error only when current email matches the last attempted submission.
    expect(workspace).toMatch(
      /normalizeInviteEmail\(email\) === lastAttemptEmailRef\.current/,
    );
  });

  it("closing after a failed invitation and reopening remounts a clean form session", () => {
    expect(workspace).toContain("openAddStaff");
    expect(workspace).toContain("closeAddStaff");
    expect(workspace).toContain("inviteSessionKey");
    expect(workspace).toContain("<AddStaffInviteForm");
    expect(workspace).toContain("key={sessionKey}");
  });

  it("changing email after a protected-account error clears the modal error surface", () => {
    expect(workspace).toContain(PROTECTED_ACCOUNT_MESSAGE);
    expect(workspace).toContain("setClientError(null)");
    expect(workspace).toMatch(/onChange=\{\(event\) => \{[\s\S]*setEmail\(event\.target\.value\)/);
    expect(workspace).toContain("outside your REAL/TEST data scope");
  });

  it("submitting incomplete fields is blocked before the invite action", () => {
    expect(workspace).toContain("Full name, email, and Admissions role are required.");
    expect(workspace).toContain("Enter the staff member's full name.");
    expect(workspace).toContain("Enter a work email address.");
    expect(() =>
      admissionsStaffInviteSchema.parse({
        fullName: "",
        email: "incomplete@college.example",
        roleCode: "COUNSELLOR",
      }),
    ).toThrow();
  });
});

describe("Add Staff scenarios — mocked Auth invite delivery (no real email)", () => {
  it("new eligible staff invitation uses mocked inviteUserByEmail only", async () => {
    inviteUserByEmail.mockResolvedValue({
      data: { user: { id: NEW_AUTH_ID, email: NEW_EMAIL } },
      error: null,
    });
    usersById.set(NEW_AUTH_ID, { id: NEW_AUTH_ID });
    listUsers.mockResolvedValue({ data: { users: [] }, error: null });

    const identity = await ensureAuthAppUser({
      email: NEW_EMAIL,
      fullName: "New Eligible Staff",
      institutionId: INSTITUTION,
      inviteRedirectModule: "ADMISSIONS",
    });

    expect(identity).toMatchObject({
      id: NEW_AUTH_ID,
      delivery: "INVITE_SENT",
      reused: false,
      provisioned: true,
    });
    expect(inviteUserByEmail).toHaveBeenCalledTimes(1);
    expect(inviteUserByEmail.mock.calls[0]?.[0]).toBe(NEW_EMAIL);
    expect(staffInvite).toContain("ensureAuthAppUser");
    expect(staffInvite).toContain('inviteRedirectModule: "ADMISSIONS"');
  });

  it("existing eligible staff account is reused without a second invite email", async () => {
    usersByEmail.set(EXISTING_EMAIL, {
      id: EXISTING_AUTH_ID,
      email: EXISTING_EMAIL,
      institution_id: INSTITUTION,
    });
    usersById.set(EXISTING_AUTH_ID, { id: EXISTING_AUTH_ID });

    const identity = await ensureAuthAppUser({
      email: EXISTING_EMAIL,
      fullName: "Existing Eligible Staff",
      institutionId: INSTITUTION,
      existingUserId: EXISTING_AUTH_ID,
      inviteRedirectModule: "ADMISSIONS",
    });

    expect(identity).toMatchObject({
      id: EXISTING_AUTH_ID,
      delivery: "REUSED",
      reused: true,
      provisioned: false,
    });
    expect(inviteUserByEmail).not.toHaveBeenCalled();
  });

  it("protected or out-of-scope accounts remain rejected by data-class + invite guards", () => {
    expect(isIdentityVisibleToActor("REAL", "TEST")).toBe(false);
    expect(isIdentityVisibleToActor("TEST", "REAL")).toBe(false);
    expect(isIdentityVisibleToActor("REAL", "REAL")).toBe(true);
    expect(staffInvite).toContain("isUserDataClassVisibleToActor");
    expect(staffInvite).toContain(PROTECTED_ACCOUNT_MESSAGE);
    expect(staffInvite).toContain("another institution and cannot be invited here");
    expect(staffInvite).toContain("requireAdmissionsSuperAdmin");
  });
});
