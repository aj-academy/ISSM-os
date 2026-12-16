import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { canManageAdmissionsTeam } from "@/lib/admissions/access";
import { admissionsStaffRemoveSchema } from "@/lib/validation/admissions";
import {
  ADMISSIONS_STAFF_AUDIT_ACTIONS,
  ADMISSIONS_STAFF_REMOVAL_REASON,
  admissionsStaffActiveWorkTotal,
} from "@/types/admissions";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const workspace = read("src/components/admissions/team-workspace.tsx");
const page = read("src/app/(protected)/admissions/team/page.tsx");
const actions = read("src/server/actions/admissions.ts");
const memberships = read("src/server/services/admissions/memberships.ts");
const removal = read("src/server/services/admissions/staff-removal.ts");
const migration = "supabase/migrations/20261018120000_admissions_staff_membership_remove.sql";
const globals = read("src/app/globals.css");

describe("admissions team UI cleanup", () => {
  it("renders compact team chrome with header, summary, assign row, and toolbar", () => {
    expect(workspace).toContain('title="Team Access"');
    expect(workspace).toContain("Manage Admissions staff, roles and access.");
    expect(workspace).toContain("+ Add Staff");
    expect(workspace).toContain("AdmissionsStatCard");
    expect(workspace).toContain("Assign Admissions Role");
    expect(workspace).toContain("Staff Member");
    expect(workspace).toContain("Admissions Role");
    expect(workspace).toContain("Assign Role");
    expect(workspace).toContain("Search by name or email");
    expect(workspace).toContain("Filters");
    expect(workspace).toContain("Assigned Work");
    expect(workspace).toContain("max-w-6xl");
  });

  it("uses compact action menu and Change Role modal instead of stacked row controls", () => {
    expect(workspace).toContain("Change Role");
    expect(workspace).toContain("Change Admissions Role");
    expect(workspace).toContain("Update Role");
    expect(workspace).toContain("TeamRowMenu");
    expect(workspace).toContain("MoreHorizontal");
    expect(workspace).toContain("Remove from Admissions");
    expect(workspace).not.toContain("<summary");
    expect(workspace).not.toContain("window.confirm");
    expect(workspace).not.toMatch(/\bDelete\b/);
  });

  it("keeps deactivate and suspend as distinct confirmations", () => {
    expect(workspace).toContain("Deactivate");
    expect(workspace).toContain("Suspend");
    expect(workspace).toContain("Temporary restriction");
    expect(workspace).toContain("Long-term / offboarding state");
  });

  it("supports empty states, pagination disable, and mobile cards", () => {
    expect(workspace).toContain("No Admissions team members found.");
    expect(workspace).toContain("No staff match these filters.");
    expect(workspace).toContain("Clear Filters");
    expect(workspace).toContain("md:hidden");
    expect(workspace).toContain("hidden md:block");
    expect(workspace).toContain("disabled");
    expect(workspace).toContain("DataTablePagination");
    expect(workspace).toContain("getPageHref");
  });

  it("shows mutation loading labels", () => {
    expect(workspace).toContain("Assigning role...");
    expect(workspace).toContain("Updating role...");
    expect(workspace).toContain("Deactivating...");
    expect(workspace).toContain("Suspending...");
    expect(workspace).toContain("Reassigning...");
    expect(workspace).toContain("Removing...");
  });

  it("loads status counts and reassignment targets on the team page", () => {
    expect(page).toContain("getAdmissionsStaffStatusCounts");
    expect(page).toContain("listAdmissionsStaffReassignmentTargets");
    expect(page).toContain("reassignmentTargets");
    expect(page).toContain("statusCounts");
  });

  it("keeps Admissions sidebar sticky with independent nav scroll", () => {
    expect(globals).toContain(".issm-shell-admissions .issm-sidebar");
    expect(globals).toContain("height: 100dvh");
    expect(globals).toContain("overflow: hidden");
    expect(globals).toContain(".issm-shell-admissions .issm-sidebar > .min-h-0");
    expect(globals).toContain("overflow-y: auto");
    expect(globals).toContain(".issm-shell-admissions .issm-side-user");
    expect(globals).toContain("flex-shrink: 0");
  });
});

describe("admissions staff membership remove", () => {
  it("ships additive remove migration without table DELETE grants", () => {
    expect(existsSync(path.resolve(process.cwd(), migration))).toBe(true);
    const sql = read(migration);
    expect(sql).toContain("remove_admissions_staff_membership");
    expect(sql).toContain("ADMISSIONS_MEMBERSHIP_REMOVED");
    expect(sql).toContain("ADMISSIONS_SELF_REMOVE");
    expect(sql).toContain("ADMISSIONS_LAST_ADMIN");
    expect(sql).toContain("STAFF_HAS_ACTIVE_WORK");
    expect(sql).toContain("admissions_staff_has_blocking_active_work");
    expect(sql).toContain("admissions_is_last_active_admin_membership");
    expect(sql).toContain("admissions_lock_admin_lifecycle");
    expect(sql).toContain("update_admissions_staff_membership_role");
    expect(sql).toContain("on delete set null");
    expect(sql).toContain("set search_path = public");
    expect(sql).toContain("security definer");
    expect(sql).not.toMatch(/grant delete on table public\.admissions_staff_memberships/i);
    expect(sql).toContain("Never deletes public.users");
  });

  it("RPC last-admin guard also covers role downgrade and status change", () => {
    const sql = read(migration);
    expect(sql).toContain("Downgrading the final ACTIVE Admissions Admin");
    expect(sql).toContain("Blocks downgrading the last ACTIVE Admissions Admin");
    expect(sql.indexOf("admissions_lock_admin_lifecycle")).toBeGreaterThan(-1);
    expect(sql).toContain("Authoritative TOCTOU re-check");
  });

  it("wires preview + remove actions and membership-only semantics", () => {
    expect(actions).toContain("previewAdmissionsStaffRemovalAction");
    expect(actions).toContain("removeAdmissionsStaffAction");
    expect(actions).toContain("Staff member removed from Admissions.");
    expect(removal).toContain("remove_admissions_staff_membership");
    expect(removal).toContain("ADMISSIONS_STAFF_REMOVAL_REASON");
    expect(removal).toContain("assignedLeads");
    expect(removal).toContain("openFollowUps");
    expect(removal).toContain("openTasks");
    expect(removal).toContain("assertAssigneeEligible");
    expect(removal).toContain("You cannot change or remove your own Admissions membership.");
    expect(ADMISSIONS_STAFF_REMOVAL_REASON).toBe("STAFF_REMOVAL");
    expect(ADMISSIONS_STAFF_AUDIT_ACTIONS).toContain("ADMISSIONS_MEMBERSHIP_REMOVED");
  });

  it("blocks remove when active work exists unless reassignment target is provided", () => {
    expect(removal).toContain(
      "Unable to remove this staff member because they still own active Admissions work.",
    );
    expect(removal).toContain("reassignToUserId");
    expect(workspace).toContain("Reassign & Remove");
    expect(workspace).toContain("Reassign all active work to");
    expect(workspace).toContain(
      "This removes the staff member from Admissions only. Their user account and other module access will remain.",
    );
    expect(removal).toContain("STAFF_HAS_ACTIVE_WORK");
    const parsed = admissionsStaffRemoveSchema.parse({
      id: "11111111-1111-4111-8111-111111111111",
      reassignToUserId: "22222222-2222-4222-8222-222222222222",
    });
    expect(parsed.reassignToUserId).toBe("22222222-2222-4222-8222-222222222222");
    expect(
      admissionsStaffActiveWorkTotal({
        assignedLeads: 18,
        openFollowUps: 5,
        openTasks: 3,
        applications: 0,
        counsellingSessions: 0,
        feeDiscussions: 0,
        activePanelAssignments: 2,
      }),
    ).toBe(28);
  });

  it("retains assignment history reason STAFF_REMOVAL on reassignment", () => {
    expect(removal).toContain("admission_lead_assignment_events");
    expect(removal).toContain("LEAD_REASSIGNED");
    expect(removal).toContain("CRM_TASK_REASSIGNED");
    expect(removal).toContain("STAFF_REMOVAL");
  });

  it("authorizes team remove only for GSA / ADMISSIONS MODULE_ADMIN paths", () => {
    expect(canManageAdmissionsTeam(["GLOBAL_SUPER_ADMIN"], true, [])).toBe(true);
    expect(
      canManageAdmissionsTeam([], true, [{ module: "ADMISSIONS", role: "MODULE_ADMIN" }]),
    ).toBe(true);
    expect(canManageAdmissionsTeam([], true, [])).toBe(false);
    expect(removal).toContain("requireAdmissionsSuperAdmin");
    expect(memberships).toContain("requireAdmissionsSuperAdmin");
    expect(workspace).toContain("Remove from Admissions");
  });

  it("orders team list with status then name and counts assigned leads", () => {
    const workloadCounts = read("src/server/services/admissions/workload-counts.ts");
    expect(memberships).toContain('order("status"');
    expect(memberships).toContain("assigned_lead_count");
    expect(memberships).toContain("countActiveAssignedLeadsByUsers");
    expect(workloadCounts).toContain("ACTIVE_WORKLOAD_STATUSES");
    expect(memberships).toContain("getAdmissionsStaffStatusCounts");
  });
});
