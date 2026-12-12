/**
 * Contract tests for P0 single-pass queue counts + Duplicate Inbox InitPlan migration.
 * Does not apply SQL. Production allowlist must stay empty for this file until reviewed.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATION =
  "supabase/migrations/20261212150000_admissions_p0_queue_counts_and_dup_inbox_initplan.sql";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8").replace(/\r\n/g, "\n");
}

describe("count_admission_lead_queues_scoped migration contracts", () => {
  const sql = read(MIGRATION);

  it("is SECURITY DEFINER with service_role-only execute", () => {
    expect(sql).toContain("SECURITY DEFINER");
    expect(sql).toContain("count_admission_lead_queues_scoped");
    expect(sql).toContain(
      "REVOKE ALL ON FUNCTION public.count_admission_lead_queues_scoped",
    );
    expect(sql).toContain("FROM PUBLIC, anon, authenticated;");
    expect(sql).toContain("TO service_role;");
    expect(sql).toContain("Never grant to authenticated/anon.");
    const grantStart = sql.indexOf(
      "GRANT EXECUTE ON FUNCTION public.count_admission_lead_queues_scoped",
    );
    const grantBlock = sql.slice(grantStart, sql.indexOf(";", grantStart) + 1);
    expect(grantBlock).toContain("TO service_role;");
    expect(grantBlock).not.toContain("authenticated");
  });

  it("clamps by actor, assignee, institution, and scope_id REAL/TEST filters", () => {
    expect(sql).toContain("p_actor_user_id");
    expect(sql).toContain("p_assigned_to_user_id");
    expect(sql).toContain("p_scope_ids");
    expect(sql).toContain("p_include_unscoped");
    expect(sql).toContain("l.institution_id = p_institution_id");
    expect(sql).toContain("l.deleted_at IS NULL");
  });

  it("InitPlan-wraps Duplicate Inbox SELECT with ops/source-manager authz only", () => {
    expect(sql).toContain("admission_lead_duplicate_submissions_select");
    const policyStart = sql.indexOf("CREATE POLICY admission_lead_duplicate_submissions_select");
    expect(policyStart).toBeGreaterThanOrEqual(0);
    const policyBody = sql.slice(policyStart, sql.indexOf(";", policyStart) + 1);
    expect(policyBody).toContain(
      "institution_id = (SELECT public.current_app_user_institution_id())",
    );
    expect(policyBody).toContain("(SELECT public.is_admissions_lead_ops_manager())");
    expect(policyBody).toContain("(SELECT public.is_admissions_lead_source_manager())");
    // Exact QA/Prod contract: no recorded_by column and no counsellor/leads-reader expansion.
    expect(policyBody).not.toContain("recorded_by");
    expect(policyBody).not.toContain("is_admissions_leads_reader");
    expect(policyBody).not.toContain("auth.uid()");
  });

  it("queue RPC stays service_role-only after app authz (no authenticated execute)", () => {
    expect(sql).toMatch(
      /REVOKE ALL ON FUNCTION public\.count_admission_lead_queues_scoped[\s\S]*FROM PUBLIC, anon, authenticated;/,
    );
    const grantStart = sql.indexOf(
      "GRANT EXECUTE ON FUNCTION public.count_admission_lead_queues_scoped",
    );
    const grantBlock = sql.slice(grantStart, sql.indexOf(";", grantStart) + 1);
    expect(grantBlock).toContain("TO service_role;");
    expect(grantBlock).not.toContain("authenticated");
    // Caller must supply actor + assignee clamp + REAL/TEST scope filters.
    expect(sql).toContain("p_actor_user_id IS NULL");
    expect(sql).toContain("p_assigned_to_user_id IS NULL");
    expect(sql).toContain("p_include_unscoped");
  });

  it("adds assignee follow-up covering index", () => {
    expect(sql).toContain("admission_leads_active_assignee_followup_idx");
    expect(sql).toContain("WHERE deleted_at IS NULL");
  });

  it("is not yet on the Production migration allowlist", () => {
    const allowlist = read("scripts/production-migration-allowlist.txt");
    expect(allowlist).not.toContain("20261212150000_admissions_p0_queue_counts_and_dup_inbox_initplan.sql");
  });
});

describe("admissions app wiring for scoped queue RPC + embed-free Lead Detail", () => {
  it("countLeadQueues prefers scoped RPC then serializes indexed head fallback", () => {
    const leads = read("src/server/services/admissions/leads.ts");
    expect(leads).toContain("count_admission_lead_queues_scoped");
    expect(leads).toContain("p_actor_user_id");
    expect(leads).toContain("LEAD_DESK_PAGE_SELECT");
    expect(leads).toContain("hydrateLeadDeskPageRows");
    // Lead Detail must not use nested PostgREST embeds on the hot path.
    const getLead = leads.slice(leads.indexOf("export async function getLead"));
    const getLeadBody = getLead.slice(0, getLead.indexOf("export async function getLeadByConvertedApplicationId"));
    expect(getLeadBody).toContain("LEAD_DESK_PAGE_SELECT");
    expect(getLeadBody).not.toContain("LEAD_LIST_SELECT");
    expect(getLeadBody).toContain("loadServiceLeadReadAccess");
  });

  it("scoped queue RPC is invoked only after loadServiceLeadReadAccess authz", () => {
    const leads = read("src/server/services/admissions/leads.ts");
    const fn = leads.slice(leads.indexOf("async function countLeadQueuesByIndexedHeadCounts"));
    const body = fn.slice(0, fn.indexOf("export type CountLeadQueuesOptions"));
    const authzAt = body.indexOf("loadServiceLeadReadAccess");
    const rpcAt = body.indexOf('rpc(\n      "count_admission_lead_queues_scoped"');
    const rpcAtAlt = body.indexOf('rpc("count_admission_lead_queues_scoped"');
    const rpcIndex = rpcAt >= 0 ? rpcAt : rpcAtAlt;
    expect(authzAt).toBeGreaterThanOrEqual(0);
    expect(rpcIndex).toBeGreaterThan(authzAt);
    expect(body).toContain("p_assigned_to_user_id: access.assignedToUserId");
    expect(body).toContain("p_scope_ids: access.scopeIds");
    expect(body).toContain("p_include_unscoped: access.includeUnscoped");
    expect(body).toContain("p_actor_user_id: userId");
    expect(body).toContain("p_counsellor_scoped: counsellorScopedInput");
    expect(body).toContain("p_exclude_unassigned: excludeUnassigned");
    expect(body).toContain("buildLeadQueueCountCacheKeyParts");
  });

  it("Duplicate Inbox queue-counts use service-role after authz", () => {
    const inbox = read("src/server/services/admissions/lead-duplicate-inbox.ts");
    const fn = inbox.slice(inbox.indexOf("export async function countDuplicateInboxQueues"));
    const body = fn.slice(0, fn.indexOf("export async function resolveDuplicateSubmission"));
    expect(body).toContain("assertCanViewDuplicateInbox");
    expect(body).toContain("createServiceRoleClient");
  });
});
