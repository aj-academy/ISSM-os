import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8").replace(/\r\n/g, "\n");
}

describe("Production performance optimization 2026-12-27", () => {
  it("splits unread counts so expiration does not use the OR predicate", () => {
    const inbox = read("src/server/services/notifications/v1-inbox.ts");
    const countFn = inbox.slice(
      inbox.indexOf("async function countOwnUnreadNotificationsExact"),
      inbox.indexOf("export async function countOwnUnreadNotifications"),
    );
    expect(countFn).toContain("notifications_count_own_unread");
    expect(countFn).toContain('.is("expires_at", null)');
    expect(countFn).toContain('.gt("expires_at", input.nowIso)');
    expect(countFn).not.toContain("expires_at.is.null,expires_at.gt");
    const unreadSql = read("supabase/migrations/20261227123000_notifications_count_own_unread_rpc.sql");
    expect(unreadSql).toContain("security invoker");
    expect(unreadSql).toContain("expires_at is null");
    expect(unreadSql).toContain("from public, anon");
    const route = read("src/app/api/notifications/route.ts");
    expect(route).toContain("await requireActiveUser()");
  });

  it("loads Command Center leads through a scoped SECURITY INVOKER RPC with OFFSET fallback", () => {
    const sql = read("supabase/migrations/20261227120000_admissions_command_center_filtered_leads_rpc.sql");
    const population = read("src/server/services/admissions/command-center-population.ts");
    expect(sql).toContain("security invoker");
    expect(sql).toContain("is_admissions_leads_reader()");
    expect(sql).toContain("revoke all on function public.command_center_list_filtered_leads");
    expect(sql).toContain("from public, anon");
    expect(sql).toContain("grant execute on function public.command_center_list_filtered_leads");
    expect(sql).toContain("to authenticated");
    expect(sql).toContain("p_after_created_at");
    expect(sql).toContain("limit v_limit");
    expect(population).toContain("command_center_list_filtered_leads");
    expect(population).toContain("p_after_created_at");
    expect(population).toContain("createAuthenticatedServerClient");
    expect(population).toContain('.range(from, to)');
    expect(population).not.toContain("createServiceRoleClient");
  });

  it("counts follow-up work-queue buckets in one INVOKER RPC and keeps TEAM authorization", () => {
    const sql = read("supabase/migrations/20261227121000_admissions_followup_work_queue_bucket_counts.sql");
    const followups = read("src/server/services/admissions/lead-followups.ts");
    const workQueue = read("src/server/services/admissions/work-queue.ts");
    expect(sql).toContain("security invoker");
    expect(sql).toContain("is_admissions_lead_ops_manager()");
    expect(sql).toContain("from public, anon");
    expect(followups).toContain("admissions_count_followup_work_queue_buckets");
    expect(workQueue).toContain("countFollowupWorkQueueBuckets");
    expect(workQueue).not.toContain("countFollowupsForWorkQueue(query, leadIds)");
  });

  it("InitPlan-wraps faculty SELECT helpers without changing campus or data_class predicates", () => {
    const sql = read("supabase/migrations/20261227122000_academics_faculty_select_rls_initplan.sql");
    expect(sql).toContain("(select public.current_app_user_is_active())");
    expect(sql).toContain("institution_id = (select public.current_app_user_institution_id())");
    expect(sql).toContain("(select public.is_academic_admin())");
    expect(sql).toContain("not (select public.is_global_super_admin())");
    expect(sql).toContain("user_id = (select auth.uid())");
    expect(sql).toContain("public.current_app_user_has_campus_access(access_row.campus_id)");
    expect(sql).toContain("public.user_id_data_class_visible(user_id)");
    expect(sql).not.toContain("student_profiles.data_class");
    expect(sql).not.toContain("grant select");
  });

  it("selects fee-discussion columns that exist on admission_fee_discussions", () => {
    const workspace = read("src/server/services/admissions/discussion-workspace-list.ts");
    expect(workspace).toContain("FEE_DISCUSSION_WORKSPACE_SELECT");
    expect(workspace).toContain("discussionWorkspaceDiscussionSelect");
    expect(workspace).toContain(
      '"id, application_id, status, scheduled_at, discussed_at, updated_at, created_at"',
    );
    const feeSelect = workspace.slice(
      workspace.indexOf("FEE_DISCUSSION_WORKSPACE_SELECT"),
      workspace.indexOf("export function discussionWorkspaceDiscussionSelect"),
    );
    expect(feeSelect).not.toContain("next_action_notes");
  });

  it("rejects blank UUIDs on desk, campus, and faculty recipient entry points", () => {
    expect(read("src/app/api/admissions/leads/desk/route.ts")).toContain("isUuid(leadId)");
    expect(read("src/app/api/academics/notifications/direct-faculty/recipients/route.ts")).toContain(
      "parseUuid(rawCampusId)",
    );
    expect(read("src/server/services/notifications/direct-faculty.ts")).toContain(
      "Invalid campus filter.",
    );
    expect(read("src/app/api/academics/admin/dashboard/overview/route.ts")).toContain(
      "Select a valid campus.",
    );
  });

  it("does not add login_username, fee next_action_notes, or anon grants in this package", () => {
    const allowlist = read("scripts/production-migration-allowlist.txt");
    expect(allowlist).not.toContain("20261227120000_admissions_command_center_filtered_leads_rpc.sql");
    expect(allowlist).not.toContain("20261112110000_users_login_username.sql");
    expect(read("supabase/migrations/20261112110000_users_login_username.sql")).toContain(
      "do not apply to Production/QA without separate approval",
    );
  });
});
