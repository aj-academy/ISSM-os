/**
 * Admissions domain event outbox: transactional emission, deterministic keys,
 * safe payloads, atomic claim, claim-token fencing and retry persistence.
 * SQL is checked as a contract; the in-memory outbox mirrors it through the
 * pure policy so state transitions are exercised without a database.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  ADMISSION_DOMAIN_EVENT_BASE_DELAY_SECONDS,
  ADMISSION_DOMAIN_EVENT_MAX_ATTEMPTS,
  ADMISSION_DOMAIN_EVENT_MAX_DELAY_SECONDS,
  ADMISSION_DOMAIN_EVENT_STATUSES,
  ADMISSION_DOMAIN_EVENT_TYPES,
  domainEventFailureOutcome,
  domainEventRetryDelaySeconds,
  isDomainEventClaimable,
  type AdmissionDomainEventErrorCategory,
  type AdmissionDomainEventStatus,
} from "@/lib/admissions/domain-event-policy";

vi.mock("server-only", () => ({}));
vi.mock("@/server/db/service-role-client", () => ({
  createServiceRoleClient: () => {
    throw new Error("no database in unit tests");
  },
}));

const SQL = readFileSync(
  path.resolve(process.cwd(), "supabase/migrations/20260927120000_admissions_lead_tracker_reliability.sql"),
  "utf8",
).replace(/\r\n/g, "\n");

const EXPANSION_SQL = readFileSync(
  path.resolve(process.cwd(), "supabase/migrations/20260927180000_admissions_communications_automation.sql"),
  "utf8",
).replace(/\r\n/g, "\n");

function fn(name: string) {
  const start = SQL.indexOf(`create or replace function public.${name}(`);
  expect(start, name).toBeGreaterThan(-1);
  return SQL.slice(start, SQL.indexOf("$$;", start));
}

describe("outbox SQL contract", () => {
  it("statuses match the TS policy; event types expand in the communications migration", () => {
    const status = SQL.match(/admission_domain_events_status_check check \(\s*status in \(([^)]*)\)/)?.[1] ?? "";
    expect(status.split(",").map((s) => s.trim().replace(/'/g, "")).sort()).toEqual(
      [...ADMISSION_DOMAIN_EVENT_STATUSES].sort(),
    );
    const foundationTypes =
      SQL.match(/admission_domain_events_type_check check \(\s*event_type in \(([^)]*)\)/)?.[1] ?? "";
    const foundation = foundationTypes.split(",").map((s) => s.trim().replace(/'/g, ""));
    expect(foundation).toEqual([
      "LEAD_CREATED",
      "LEAD_ASSIGNED",
      "LEAD_REASSIGNED",
      "LEAD_QUALIFIED",
      "LEAD_CONVERTED",
      "APPLICATION_CREATED",
      "APPLICATION_SUBMITTED",
    ]);
    const expandedTypes =
      EXPANSION_SQL.match(/admission_domain_events_type_check check \(\s*event_type in \(([^)]*)\)/)?.[1] ?? "";
    expect(expandedTypes.split(",").map((s) => s.trim().replace(/'/g, "")).sort()).toEqual(
      // APPLICATION_INVITED / APPLICATION_STARTED are added by the self-apply migration
      // (asserted in admissions.backend-stabilization.test.ts).
      [...ADMISSION_DOMAIN_EVENT_TYPES]
        .filter((t) => t !== "APPLICATION_INVITED" && t !== "APPLICATION_STARTED")
        .sort(),
    );
  });

  it("retry metadata columns exist and error text is bounded", () => {
    for (const column of [
      "attempt_count integer not null default 0",
      "last_attempt_at timestamptz",
      "next_attempt_at timestamptz",
      "claim_token uuid",
      "last_error_category text",
      "last_error_message text",
    ]) {
      expect(SQL).toContain(column);
    }
    expect(SQL).toContain("char_length(last_error_message) <= 500");
    expect(SQL).toContain("(status = 'PROCESSING') = (claim_token is not null)");
  });

  it("claim is atomic: FOR UPDATE SKIP LOCKED + fresh claim token + attempt increment", () => {
    const body = fn("admissions_claim_domain_events");
    expect(body).toContain("for update skip locked");
    expect(body).toContain("claim_token = gen_random_uuid()");
    expect(body).toContain("attempt_count = d.attempt_count + 1");
    expect(body).toContain("d.attempt_count < v_max");
    expect(body).toMatch(/d\.status = 'FAILED' and d\.next_attempt_at is not null and d\.next_attempt_at <= now\(\)/);
    expect(body).toMatch(/d\.status = 'PROCESSING' and d\.last_attempt_at < now\(\) - v_stale/);
    expect(body).toContain("'ATTEMPTS_EXHAUSTED'");
    expect(body).toContain("p_max_attempts integer default 8");
    expect(ADMISSION_DOMAIN_EVENT_MAX_ATTEMPTS).toBe(8);
  });

  it("PROCESSED / FAILED are only written by the current claim holder", () => {
    for (const name of ["admissions_complete_domain_event", "admissions_fail_domain_event"]) {
      const body = fn(name);
      expect(body, name).toContain("d.status = 'PROCESSING'");
      expect(body, name).toContain("d.claim_token = p_claim_token");
      expect(body, name).toContain("claim_token = null");
      expect(body, name).toContain("return found");
    }
    const writesProcessed = SQL.match(/'PROCESSED'/g) ?? [];
    expect(writesProcessed.length).toBe(2); // status check + complete function only
  });

  it("backoff formula in SQL equals the TS policy", () => {
    const body = fn("admissions_fail_domain_event");
    expect(body).toContain(
      `least(${ADMISSION_DOMAIN_EVENT_BASE_DELAY_SECONDS} * power(2, greatest(d.attempt_count - 1, 0)), ${ADMISSION_DOMAIN_EVENT_MAX_DELAY_SECONDS})`,
    );
    expect(body).toContain("left(coalesce(p_error_message, ''), 500)");
    expect(body).toContain("else 'INTERNAL_ERROR'");
  });

  it("consumption RPCs are service-role only", () => {
    for (const signature of [
      "admissions_claim_domain_events(integer, text[], integer, integer)",
      "admissions_complete_domain_event(uuid, uuid, boolean)",
      "admissions_fail_domain_event(uuid, uuid, boolean, text, text, integer)",
      "admissions_emit_domain_event(uuid, text, text, uuid, text, jsonb)",
    ]) {
      expect(SQL).toContain(`revoke all on function public.${signature}\n  from public, anon, authenticated;`);
    }
    expect(SQL).not.toMatch(/grant (insert|update|delete|all)[^;]*admission_domain_events/);
  });
});

describe("transactional emission, deterministic keys, safe payloads", () => {
  it("events are written by AFTER row triggers in the same transaction as the domain change", () => {
    expect(SQL).toContain(
      "after insert or update of assigned_to_user_id, status on public.admission_leads\nfor each row execute function public.admission_leads_emit_domain_events()",
    );
    expect(SQL).toContain(
      "after insert or update of status on public.admission_applications\nfor each row execute function public.admission_applications_emit_domain_events()",
    );
    expect(fn("admissions_emit_domain_event")).toContain("on conflict (institution_id, event_key) do nothing");
  });

  it("exactly-once transitions use aggregate-derived keys; nothing is random", () => {
    const leads = fn("admission_leads_emit_domain_events");
    const apps = fn("admission_applications_emit_domain_events");
    expect(leads).toContain("'LEAD_CREATED:' || new.id::text,");
    expect(leads).toContain("'LEAD_CONVERTED:' || new.id::text,");
    expect(apps).toContain("'APPLICATION_CREATED:' || new.id::text,");
    for (const body of [leads, apps]) {
      expect(body).not.toMatch(/gen_random_uuid|random\(\)|clock_timestamp/);
    }
  });

  it("a legitimate reassignment gets its own LEAD_REASSIGNED key (new owner + transaction)", () => {
    const leads = fn("admission_leads_emit_domain_events");
    expect(leads).toContain("new.assigned_to_user_id is distinct from old.assigned_to_user_id");
    expect(leads).toContain(
      "case when old.assigned_to_user_id is null then 'LEAD_ASSIGNED:' else 'LEAD_REASSIGNED:' end\n        || new.id::text || ':' || new.assigned_to_user_id::text || ':' || txid_current()::text",
    );
  });

  it("payloads carry references only (no contact data, secrets or raw provider payloads)", () => {
    const emitters = fn("admission_leads_emit_domain_events") + fn("admission_applications_emit_domain_events");
    const keys = [...emitters.matchAll(/jsonb_build_object\(([\s\S]*?)\)\s*\);/g)].flatMap((m) =>
      [...m[1]!.matchAll(/'([a-z_]+)'\s*,/g)].map((k) => k[1]!),
    );
    const allowed = new Set([
      "lead_id",
      "source",
      "external_provider",
      "programme_id",
      "admission_program_offering_id",
      "previous_owner_user_id",
      "new_owner_user_id",
      "previous_status",
      "converted_applicant_id",
      "converted_application_id",
      "application_id",
      "applicant_id",
      "status",
    ]);
    expect(keys.length).toBeGreaterThan(10);
    for (const key of keys) expect(allowed.has(key), key).toBe(true);
    expect(emitters).not.toMatch(/new\.(mobile|email|first_name|last_name|enquiry_summary|raw|payload)/);
  });
});

type OutboxRow = {
  id: string;
  status: AdmissionDomainEventStatus;
  attempt_count: number;
  last_attempt_at: string | null;
  next_attempt_at: string | null;
  claim_token: string | null;
  last_error_category: AdmissionDomainEventErrorCategory | null;
  last_error_message: string | null;
};

/** In-memory mirror of the SQL functions (single-threaded ⇒ each call is atomic, like SKIP LOCKED). */
function createMemoryOutbox(start: number) {
  let now = start;
  let token = 0;
  const rows = new Map<string, OutboxRow>();
  return {
    rows,
    advance(ms: number) {
      now += ms;
    },
    emit(id: string) {
      if (rows.has(id)) return false;
      rows.set(id, {
        id,
        status: "PENDING",
        attempt_count: 0,
        last_attempt_at: null,
        next_attempt_at: null,
        claim_token: null,
        last_error_category: null,
        last_error_message: null,
      });
      return true;
    },
    async claim(limit: number) {
      const claimed: OutboxRow[] = [];
      for (const row of rows.values()) {
        if (claimed.length >= limit) break;
        if (!isDomainEventClaimable(row, { now })) continue;
        row.status = "PROCESSING";
        row.attempt_count += 1;
        row.last_attempt_at = new Date(now).toISOString();
        row.next_attempt_at = null;
        row.claim_token = `token-${++token}`;
        claimed.push({ ...row });
      }
      return claimed;
    },
    complete(id: string, claimToken: string) {
      const row = rows.get(id);
      if (!row || row.status !== "PROCESSING" || row.claim_token !== claimToken) return false;
      Object.assign(row, { status: "PROCESSED", claim_token: null, last_error_category: null, last_error_message: null });
      return true;
    },
    fail(id: string, claimToken: string, retryable: boolean, category: AdmissionDomainEventErrorCategory) {
      const row = rows.get(id);
      if (!row || row.status !== "PROCESSING" || row.claim_token !== claimToken) return false;
      Object.assign(row, domainEventFailureOutcome(row, { retryable, category }, { now }), {
        claim_token: null,
        last_error_message: "temporary",
      });
      return true;
    },
  };
}

describe("outbox claiming and retry persistence (mirror)", () => {
  const T0 = Date.parse("2026-09-27T10:00:00.000Z");

  it("two concurrent workers never take the same event", async () => {
    const outbox = createMemoryOutbox(T0);
    for (let i = 0; i < 10; i += 1) outbox.emit(`e${i}`);
    const [a, b] = await Promise.all([outbox.claim(6), outbox.claim(6)]);
    const ids = [...a, ...b].map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(10);
  });

  it("emission is idempotent per event key", () => {
    const outbox = createMemoryOutbox(T0);
    expect(outbox.emit("LEAD_CREATED:lead-1")).toBe(true);
    expect(outbox.emit("LEAD_CREATED:lead-1")).toBe(false);
    expect(outbox.rows.size).toBe(1);
  });

  it("a failure persists attempt, schedule and safe error; never PROCESSED early", async () => {
    const outbox = createMemoryOutbox(T0);
    outbox.emit("e1");
    const [claimed] = await outbox.claim(1);
    expect(outbox.fail("e1", claimed!.claim_token!, true, "PROVIDER_ERROR")).toBe(true);
    const row = outbox.rows.get("e1")!;
    expect(row).toMatchObject({ status: "FAILED", attempt_count: 1, last_error_category: "PROVIDER_ERROR" });
    expect(Date.parse(row.next_attempt_at!)).toBe(T0 + 60_000);

    expect(await outbox.claim(1)).toHaveLength(0);
    outbox.advance(60_000);
    const [retry] = await outbox.claim(1);
    expect(retry?.attempt_count).toBe(2);
    expect(outbox.complete("e1", claimed!.claim_token!)).toBe(false); // stale token
    expect(outbox.rows.get("e1")!.status).toBe("PROCESSING");
    expect(outbox.complete("e1", retry!.claim_token!)).toBe(true);
    expect(outbox.rows.get("e1")!.status).toBe("PROCESSED");
  });

  it("a crashed consumer's claim is reclaimed only after the stale window", async () => {
    const outbox = createMemoryOutbox(T0);
    outbox.emit("e1");
    await outbox.claim(1);
    outbox.advance(2 * 60_000);
    expect(await outbox.claim(1)).toHaveLength(0);
    outbox.advance(9 * 60_000);
    expect((await outbox.claim(1))[0]?.attempt_count).toBe(2);
  });

  it("non-retryable and exhausted failures are terminal", async () => {
    expect(domainEventFailureOutcome({ attempt_count: 1 }, { retryable: false, category: "AUTH_ERROR" }, { now: T0 }))
      .toEqual({ status: "FAILED", next_attempt_at: null, last_error_category: "AUTH_ERROR" });
    expect(
      domainEventFailureOutcome(
        { attempt_count: ADMISSION_DOMAIN_EVENT_MAX_ATTEMPTS },
        { retryable: true, category: "PROVIDER_ERROR" },
        { now: T0 },
      ),
    ).toEqual({ status: "FAILED", next_attempt_at: null, last_error_category: "ATTEMPTS_EXHAUSTED" });
    expect([1, 2, 3, 7, 8].map(domainEventRetryDelaySeconds)).toEqual([60, 120, 240, 3600, 3600]);
  });
});

describe("outbox service wrapper", () => {
  it("passes the fixed policy, fences by token and redacts error text", async () => {
    const { createAdmissionDomainEventOutbox } = await import("@/server/services/admissions/domain-events");
    const calls: Array<[string, Record<string, unknown>]> = [];
    const outbox = createAdmissionDomainEventOutbox({
      rpc(name, args) {
        calls.push([name, args]);
        return Promise.resolve({ data: name === "admissions_claim_domain_events" ? [] : true, error: null });
      },
    });
    await outbox.claim({ eventTypes: ["LEAD_CREATED"] });
    expect(calls[0]).toEqual([
      "admissions_claim_domain_events",
      { p_limit: 25, p_event_types: ["LEAD_CREATED"], p_max_attempts: 8, p_stale_seconds: 600 },
    ]);
    expect(await outbox.complete({ id: "e1", claim_token: null })).toBe(false);
    await outbox.fail(
      { id: "e1", claim_token: "t1" },
      { retryable: true, category: "PROVIDER_ERROR", message: "POST https://api.example.com?token=abc123 failed" },
    );
    const failArgs = calls.at(-1)![1];
    expect(String(failArgs.p_error_message)).not.toContain("abc123");
    expect(String(failArgs.p_error_message)).not.toContain("api.example.com");
    expect(calls.map((c) => c[0])).not.toContain("admissions_complete_domain_event");
  });
});
