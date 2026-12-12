/**
 * Parity between indexed-head fallback semantics and count_admission_lead_queues_scoped.
 * Pure / contract tests — no database execution.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  bucketLeadQueueCountsFromParityRows,
  buildLeadQueueCountCacheKeyParts,
  effectiveCounsellorScoped,
  hideUnassignedBucket,
  rowMatchesAssigneeBase,
  type LeadQueueParityFlags,
  type LeadQueueParityRow,
} from "@/lib/admissions/lead-queue-count-parity";

const ACTOR = "aaaaaaaa-4444-4000-8000-000000000001";
const OTHER = "aaaaaaaa-4444-4000-8000-000000000002";
const SCOPE_REAL = "bbbbbbbb-0000-4000-8000-000000000001";
const SCOPE_TEST = "bbbbbbbb-0000-4000-8000-000000000002";
const TODAY_START = "2026-12-12T00:00:00.000Z";
const TODAY_END = "2026-12-12T23:59:59.999Z";

function flags(partial: Partial<LeadQueueParityFlags> & Pick<LeadQueueParityFlags, "profile">): LeadQueueParityFlags {
  return {
    actorUserId: ACTOR,
    assignedToUserId: null,
    counsellorScoped: false,
    excludeUnassigned: false,
    ...partial,
  };
}

const fixtureRows: LeadQueueParityRow[] = [
  {
    id: "l-actor-open",
    assigned_to_user_id: ACTOR,
    status: "FOLLOW_UP",
    next_follow_up_at: "2026-12-12T10:00:00.000Z",
    scope_id: SCOPE_REAL,
  },
  {
    id: "l-actor-overdue",
    assigned_to_user_id: ACTOR,
    status: "CONTACTED",
    next_follow_up_at: "2026-12-11T10:00:00.000Z",
    scope_id: SCOPE_REAL,
  },
  {
    id: "l-other",
    assigned_to_user_id: OTHER,
    status: "QUALIFIED",
    next_follow_up_at: null,
    scope_id: SCOPE_REAL,
  },
  {
    id: "l-unassigned-open",
    assigned_to_user_id: null,
    status: "NEW",
    next_follow_up_at: "2026-12-12T12:00:00.000Z",
    scope_id: SCOPE_REAL,
  },
  {
    id: "l-unassigned-converted",
    assigned_to_user_id: null,
    status: "CONVERTED",
    next_follow_up_at: null,
    scope_id: SCOPE_REAL,
  },
  {
    id: "l-test-scope",
    assigned_to_user_id: ACTOR,
    status: "NEW",
    next_follow_up_at: null,
    scope_id: SCOPE_TEST,
  },
  {
    id: "l-null-scope",
    assigned_to_user_id: OTHER,
    status: "NEW",
    next_follow_up_at: null,
    scope_id: null,
  },
];

function count(
  f: LeadQueueParityFlags,
  opts?: Partial<{
    scopeIds: string[];
    includeUnscoped: boolean;
    leadIds: string[] | null;
  }>,
) {
  return bucketLeadQueueCountsFromParityRows(fixtureRows, f, {
    scopeIds: opts?.scopeIds ?? [SCOPE_REAL],
    includeUnscoped: opts?.includeUnscoped ?? true,
    todayStart: TODAY_START,
    todayEnd: TODAY_END,
    leadIds: opts?.leadIds ?? null,
  });
}

describe("lead queue count assignee base parity", () => {
  it("Admin (not counsellor, can view unassigned) keeps unassigned in base", () => {
    const f = flags({ profile: "full", counsellorScoped: false, excludeUnassigned: false });
    expect(rowMatchesAssigneeBase({ assigned_to_user_id: null }, f)).toBe(true);
    expect(rowMatchesAssigneeBase({ assigned_to_user_id: OTHER }, f)).toBe(true);
    const totals = count(f);
    // REAL + null-scope rows; TEST-scope row excluded when scopeIds=[REAL].
    expect(totals.ALL).toBe(6);
    expect(totals.UNASSIGNED).toBe(1); // open NEW only
    expect(totals.ASSIGNED).toBe(4);
    expect(totals.MY).toBe(2);
    expect(totals.QUALIFIED).toBe(1);
    expect(totals.CONVERTED).toBe(1);
  });

  it("Manager with excludeUnassigned removes unassigned from ALL base rows", () => {
    const f = flags({ profile: "full", counsellorScoped: false, excludeUnassigned: true });
    expect(rowMatchesAssigneeBase({ assigned_to_user_id: null }, f)).toBe(false);
    const totals = count(f);
    expect(totals.UNASSIGNED).toBe(0);
    expect(totals.ALL).toBe(4); // actor×2, other, null-scope other — test scope excluded
    expect(hideUnassignedBucket(f)).toBe(true);
    expect(effectiveCounsellorScoped(f)).toBe(false);
    expect(totals.ASSIGNED).toBeGreaterThan(0);
  });

  it("Counsellor assigned clamp keeps only actor portfolio", () => {
    const f = flags({
      profile: "full",
      counsellorScoped: true,
      assignedToUserId: ACTOR,
      excludeUnassigned: true,
    });
    expect(rowMatchesAssigneeBase({ assigned_to_user_id: ACTOR }, f)).toBe(true);
    expect(rowMatchesAssigneeBase({ assigned_to_user_id: OTHER }, f)).toBe(false);
    expect(rowMatchesAssigneeBase({ assigned_to_user_id: null }, f)).toBe(false);
    const totals = count(f);
    expect(totals.ALL).toBe(2);
    expect(totals.MY).toBe(2);
    expect(totals.UNASSIGNED).toBe(0);
    expect(totals.ASSIGNED).toBe(0); // suppressed for counsellor
  });

  it("CounsellorScoped without assignedToUserId clamps base to actor", () => {
    const f = flags({
      profile: "full",
      counsellorScoped: true,
      assignedToUserId: null,
      excludeUnassigned: true,
    });
    expect(rowMatchesAssigneeBase({ assigned_to_user_id: ACTOR }, f)).toBe(true);
    expect(rowMatchesAssigneeBase({ assigned_to_user_id: OTHER }, f)).toBe(false);
    expect(rowMatchesAssigneeBase({ assigned_to_user_id: null }, f)).toBe(false);
  });

  it("MY always counts actor assignments, including for Admin", () => {
    const f = flags({ profile: "full", counsellorScoped: false, excludeUnassigned: false });
    const totals = count(f);
    expect(totals.MY).toBe(2);
  });

  it("dashboard profile zeros MY / ASSIGNED / QUALIFIED / CONVERTED", () => {
    const f = flags({
      profile: "dashboard",
      counsellorScoped: false,
      excludeUnassigned: false,
    });
    const totals = count(f);
    expect(totals.MY).toBe(0);
    expect(totals.ASSIGNED).toBe(0);
    expect(totals.QUALIFIED).toBe(0);
    expect(totals.CONVERTED).toBe(0);
    expect(totals.NEEDS_FOLLOW_UP).toBeGreaterThan(0);
  });

  it("REAL includeUnscoped keeps null-scope rows; TEST-only does not", () => {
    const real = count(flags({ profile: "full" }), {
      scopeIds: [SCOPE_REAL],
      includeUnscoped: true,
    });
    expect(real.ALL).toBeGreaterThan(
      count(flags({ profile: "full" }), {
        scopeIds: [SCOPE_REAL],
        includeUnscoped: false,
      }).ALL,
    );

    const testOnly = count(
      flags({
        profile: "full",
        counsellorScoped: true,
        assignedToUserId: ACTOR,
        excludeUnassigned: true,
      }),
      { scopeIds: [SCOPE_TEST], includeUnscoped: false },
    );
    expect(testOnly.ALL).toBe(1);
    expect(testOnly.MY).toBe(1);
  });

  it("empty TEST scopes yield zero when includeUnscoped=false", () => {
    const totals = count(
      flags({ profile: "full", counsellorScoped: true, assignedToUserId: ACTOR }),
      { scopeIds: [], includeUnscoped: false },
    );
    expect(totals.ALL).toBe(0);
  });

  it("drill-down leadIds restrict the universe", () => {
    const totals = count(flags({ profile: "full" }), {
      leadIds: ["l-actor-open", "l-unassigned-open"],
    });
    expect(totals.ALL).toBe(2);
    expect(totals.MY).toBe(1);
    expect(totals.UNASSIGNED).toBe(1);
  });

  it("restricted reader ASSIGNED stays available while UNASSIGNED is hidden", () => {
    const f = flags({
      profile: "full",
      counsellorScoped: false,
      excludeUnassigned: true,
      assignedToUserId: null,
    });
    expect(hideUnassignedBucket(f)).toBe(true);
    expect(effectiveCounsellorScoped(f)).toBe(false);
    const totals = count(f);
    expect(totals.UNASSIGNED).toBe(0);
    expect(totals.ASSIGNED).toBe(totals.ALL);
  });
});

describe("lead queue count cache key includes permission and date boundaries", () => {
  it("changes when excludeUnassigned, counsellorScoped, scopes, or dates change", () => {
    const base = buildLeadQueueCountCacheKeyParts({
      institutionId: "inst",
      actorUserId: ACTOR,
      profile: "full",
      assignedToUserId: null,
      counsellorScoped: false,
      excludeUnassigned: false,
      includeUnscoped: true,
      scopeIds: [SCOPE_REAL],
      todayStart: TODAY_START,
      todayEnd: TODAY_END,
    });
    const xu = buildLeadQueueCountCacheKeyParts({
      institutionId: "inst",
      actorUserId: ACTOR,
      profile: "full",
      assignedToUserId: null,
      counsellorScoped: false,
      excludeUnassigned: true,
      includeUnscoped: true,
      scopeIds: [SCOPE_REAL],
      todayStart: TODAY_START,
      todayEnd: TODAY_END,
    });
    const scoped = buildLeadQueueCountCacheKeyParts({
      institutionId: "inst",
      actorUserId: ACTOR,
      profile: "full",
      assignedToUserId: null,
      counsellorScoped: true,
      excludeUnassigned: false,
      includeUnscoped: true,
      scopeIds: [SCOPE_REAL],
      todayStart: TODAY_START,
      todayEnd: TODAY_END,
    });
    const dates = buildLeadQueueCountCacheKeyParts({
      institutionId: "inst",
      actorUserId: ACTOR,
      profile: "full",
      assignedToUserId: null,
      counsellorScoped: false,
      excludeUnassigned: false,
      includeUnscoped: true,
      scopeIds: [SCOPE_REAL],
      todayStart: "2026-12-11T00:00:00.000Z",
      todayEnd: TODAY_END,
    });
    expect(base.join("|")).not.toEqual(xu.join("|"));
    expect(base.join("|")).not.toEqual(scoped.join("|"));
    expect(base.join("|")).not.toEqual(dates.join("|"));
    expect(base.join("|")).toContain(TODAY_START);
    expect(base.join("|")).toContain("xu0");
    expect(xu.join("|")).toContain("xu1");
  });
});

describe("SQL RPC parity contracts", () => {
  const sql = readFileSync(
    path.resolve(
      process.cwd(),
      "supabase/migrations/20261212150000_admissions_p0_queue_counts_and_dup_inbox_initplan.sql",
    ),
    "utf8",
  ).replace(/\r\n/g, "\n");

  it("applies base assignee clamps instead of only zeroing UNASSIGNED", () => {
    expect(sql).toContain("p_exclude_unassigned");
    expect(sql).toContain("v_counsellor_scoped AND p_assigned_to_user_id IS NULL");
    expect(sql).toContain("l.assigned_to_user_id = p_actor_user_id");
    expect(sql).toContain("WHEN v_exclude_unassigned THEN");
    expect(sql).toContain("l.assigned_to_user_id IS NOT NULL");
  });

  it("MY always filters to p_actor_user_id", () => {
    expect(sql).toContain(
      "ELSE count(*) FILTER (WHERE l.assigned_to_user_id = p_actor_user_id)::int",
    );
    expect(sql).not.toMatch(
      /'MY', CASE[\s\S]*WHEN p_assigned_to_user_id IS NOT NULL THEN count\(\*\)::int/,
    );
  });

  it("ASSIGNED suppression uses counsellorScoped OR assignedToUserId, not excludeUnassigned", () => {
    expect(sql).toContain(
      "v_suppress_assigned boolean := v_counsellor_scoped OR (p_assigned_to_user_id IS NOT NULL)",
    );
    expect(sql).toContain(
      "v_suppress_unassigned boolean := v_counsellor_scoped OR v_exclude_unassigned",
    );
  });

  it("caller passes discrete validated authz flags from server context", () => {
    const leads = readFileSync(
      path.resolve(process.cwd(), "src/server/services/admissions/leads.ts"),
      "utf8",
    );
    expect(leads).toContain("p_counsellor_scoped: counsellorScopedInput");
    expect(leads).toContain("p_exclude_unassigned: excludeUnassigned");
    expect(leads).toContain("buildLeadQueueCountCacheKeyParts");
    expect(leads).not.toContain("p_counsellor_scoped: counsellorScoped || !canViewUnassigned");
  });

  it("preserves Duplicate Inbox ops/source-manager InitPlan policy without recorded_by", () => {
    expect(sql).toContain("(SELECT public.is_admissions_lead_ops_manager())");
    expect(sql).toContain("(SELECT public.is_admissions_lead_source_manager())");
    const policyStart = sql.indexOf("CREATE POLICY admission_lead_duplicate_submissions_select");
    const policyBody = sql.slice(policyStart, sql.indexOf(";", policyStart) + 1);
    expect(policyBody).not.toContain("recorded_by");
    expect(policyBody).not.toContain("is_admissions_leads_reader");
  });
});
