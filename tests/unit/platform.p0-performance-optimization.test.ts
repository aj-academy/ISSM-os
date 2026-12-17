import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearRealtimeTokenClientCache,
  fetchRealtimeTokenConfig,
} from "@/lib/notifications/realtime-token-client";

const ROOT = path.resolve(__dirname, "../..");

function read(rel: string) {
  return readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");
}

describe("P0 platform performance optimization regressions", () => {
  describe("require-user.ts auth/authz hardening", () => {
    const src = read("src/server/authz/require-user.ts");

    it("never retries PostgreSQL statement timeout (57014) in identity or speculative reloads", () => {
      expect(src).toContain("isStatementTimeoutError(result.error)");
      expect(src).toContain("hasStatementTimeoutCause(speculativeOutcome.error)");
      expect(src).not.toMatch(/isTransientDbFailure\s*=[\s\S]*?code === "57014"/);
    });

    it("does not issue an extra supabase.auth.getUser() call after retry exhaustion", () => {
      expect(src).toContain("lastAuthProbeResult");
      expect(src).not.toMatch(/\.catch\(async[\s\S]*?supabase\.auth\.getUser\(\)/);
    });

    it("preserves transient auth failure handling without forcing logout", () => {
      expect(src).toContain("isTransientSessionFailure(status)");
      expect(src).toContain("Authentication service temporarily unavailable. Please retry.");
    });
  });

  describe("AdmissionsNotificationProvider stability and deduplication", () => {
    const provider = read(
      "src/components/notifications/admissions-notification-provider.tsx",
    );

    it("keeps a single stable realtime subscription per session without items.length churn", () => {
      expect(provider).not.toContain("items.length, resetLocalState");
      expect(provider).toContain("}, [enabled, institutionId, userId]);");
      expect(provider).toContain("inflightRefreshRef");
      expect(provider).toContain("FAILURE_BACKOFF_STEPS_MS");
      expect(provider).toContain("/api/notifications?limit=15&page=1&skipTotal=1");
    });
  });

  describe("realtime-token-client.ts token reuse and failure backoff", () => {
    beforeEach(() => {
      clearRealtimeTokenClientCache();
    });

    it("reuses valid tokens and stops hammering the API after 404/401/403 or 503 failures", async () => {
      const hardFailFetcher = vi.fn(async () => new Response(null, { status: 404 })) as unknown as typeof fetch;

      const r1 = await fetchRealtimeTokenConfig({
        userId: "u-1",
        institutionId: "i-1",
        now: 1_000,
        fetcher: hardFailFetcher,
      });
      const r2 = await fetchRealtimeTokenConfig({
        userId: "u-1",
        institutionId: "i-1",
        now: 5_000,
        fetcher: hardFailFetcher,
      });
      expect(r1).toBeNull();
      expect(r2).toBeNull();
      expect(hardFailFetcher).toHaveBeenCalledTimes(1);

      clearRealtimeTokenClientCache();

      const transientFetcher = vi.fn(async () => new Response(null, { status: 503 })) as unknown as typeof fetch;
      await fetchRealtimeTokenConfig({
        userId: "u-2",
        institutionId: "i-1",
        now: 10_000,
        fetcher: transientFetcher,
      });
      // Within 10s backoff window -> suppressed
      await fetchRealtimeTokenConfig({
        userId: "u-2",
        institutionId: "i-1",
        now: 15_000,
        fetcher: transientFetcher,
      });
      expect(transientFetcher).toHaveBeenCalledTimes(1);

      // After 10s backoff expires -> retries once, then backs off 30s
      await fetchRealtimeTokenConfig({
        userId: "u-2",
        institutionId: "i-1",
        now: 21_000,
        fetcher: transientFetcher,
      });
      await fetchRealtimeTokenConfig({
        userId: "u-2",
        institutionId: "i-1",
        now: 40_000,
        fetcher: transientFetcher,
      });
      expect(transientFetcher).toHaveBeenCalledTimes(2);
    });
  });

  describe("notification inbox, bell and RLS InitPlan migration", () => {
    it("reuses session.dataClass in v1-inbox and realtime-token and supports skipTotal", () => {
      const inbox = read("src/server/services/notifications/v1-inbox.ts");
      expect(inbox).toContain("knownDataClass?: string | null");
      expect(inbox).toContain("session.dataClass");
      expect(inbox).toContain("skipTotal?: boolean");

      const rtRoute = read("src/app/api/notifications/realtime-token/route.ts");
      expect(rtRoute).toContain("session.dataClass");

      const bell = read("src/components/notifications/notification-bell.tsx");
      expect(bell).toContain("bellInflight");
    });

    it("excludes 57014 from student-workspace enrolment retries", () => {
      const sw = read("src/server/services/student-management/student-workspace.ts");
      expect(sw).toContain("isStatementTimeoutError(error)");
      expect(sw).toContain("shouldRetryTransientRead(error)");
    });

    it("wraps hot RLS helpers in scalar subqueries (InitPlan) for notifications and staff memberships", () => {
      const sql = read(
        "supabase/migrations/20261217120000_p0_notifications_and_memberships_rls_initplan.sql",
      );
      expect(sql).toContain("user_id = (select auth.uid())");
      expect(sql).toContain("institution_id = (select public.current_app_user_institution_id())");
      expect(sql).toContain("(select public.current_app_user_is_active())");
      expect(sql).toContain("(select public.is_admissions_lead_ops_manager())");
      expect(sql).toContain("(select public.is_admissions_super_admin())");
    });
  });
});
