import { describe, expect, it } from "vitest";
import {
  liveIdentitiesConfigured,
  signInAndUserId,
  signInIdentity,
} from "../helpers/live-supabase";

const CONCURRENT_KEYS = ["studentA", "facultyA", "coordinatorProgrammeA"] as const;

describe.skipIf(!liveIdentitiesConfigured())("live auth audit", () => {
  it("AUD-AUTH-01 concurrent AUTH_LOGIN and AUTH_LOGOUT succeed for distinct sessions", async () => {
    const results = await Promise.all(
      CONCURRENT_KEYS.map(async (key) => {
        const { client, userId } = await signInAndUserId(key);
        const login = await client.rpc("record_auth_audit", { p_action: "AUTH_LOGIN" });
        const logout = await client.rpc("record_auth_audit", { p_action: "AUTH_LOGOUT" });
        return { key, userId, login, logout };
      }),
    );

    for (const row of results) {
      expect(row.login.error, row.key).toBeNull();
      expect(row.logout.error, row.key).toBeNull();
    }

    const admin = await signInIdentity("superAdmin");
    for (const row of results) {
      const { data, error } = await admin
        .from("audit_logs")
        .select("id, action, actor_user_id")
        .eq("actor_user_id", row.userId)
        .in("action", ["AUTH_LOGIN", "AUTH_LOGOUT"])
        .order("created_at", { ascending: false })
        .limit(6);
      expect(error).toBeNull();
      const actions = (data ?? []).map((item) => item.action);
      expect(actions).toContain("AUTH_LOGIN");
      expect(actions).toContain("AUTH_LOGOUT");
    }
  });

  it("AUD-AUTH-02 same-user concurrent auth audits do not fail login recording", async () => {
    const { client, userId } = await signInAndUserId("studentA");
    const burst = await Promise.all([
      client.rpc("record_auth_audit", { p_action: "AUTH_LOGIN" }),
      client.rpc("record_auth_audit", { p_action: "AUTH_LOGIN" }),
      client.rpc("record_auth_audit", { p_action: "AUTH_LOGOUT" }),
    ]);
    expect(burst.every((row) => row.error === null)).toBe(true);

    const admin = await signInIdentity("superAdmin");
    const { count, error } = await admin
      .from("audit_logs")
      .select("id", { count: "exact", head: true })
      .eq("actor_user_id", userId)
      .in("action", ["AUTH_LOGIN", "AUTH_LOGOUT"]);
    expect(error).toBeNull();
    expect((count ?? 0) >= 3).toBe(true);
  });

  it("SEC-AUD-01 student cannot insert audit_logs or record non-auth actions", async () => {
    const student = await signInIdentity("studentA");
    const direct = await student.from("audit_logs").insert({
      institution_id: "00000000-0000-0000-0000-000000000000",
      action: "AUTH_LOGIN",
      entity_type: "users",
    });
    expect(direct.error).toBeTruthy();

    const elevated = await student.rpc("record_auth_audit", { p_action: "STUDENT_CREATED" });
    expect(elevated.error).toBeTruthy();
  });
});
