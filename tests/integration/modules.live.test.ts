import { afterAll, describe, expect, it } from "vitest";
import {
  liveIdentitiesConfigured,
  signInAndUserId,
  signInIdentity,
} from "../helpers/live-supabase";

describe.skipIf(!liveIdentitiesConfigured())("live module access", () => {
  const granted: { userId: string; module: string }[] = [];

  afterAll(async () => {
    if (granted.length === 0) return;
    const admin = await signInIdentity("superAdmin");
    for (const row of granted) {
      await admin
        .from("user_module_access")
        .update({ status: "INACTIVE" })
        .eq("user_id", row.userId)
        .eq("module", row.module);
    }
  });

  it("SEC-MOD-02 student cannot self-assign Admissions or Placements", async () => {
    const { client, userId } = await signInAndUserId("studentA");
    const profile = await client.from("users").select("institution_id").eq("id", userId).single();
    expect(profile.error).toBeNull();

    const insertAdmissions = await client.from("user_module_access").insert({
      institution_id: profile.data?.institution_id,
      user_id: userId,
      module: "ADMISSIONS",
      status: "ACTIVE",
    });
    expect(insertAdmissions.error).toBeTruthy();

    const insertPlacements = await client.from("user_module_access").insert({
      institution_id: profile.data?.institution_id,
      user_id: userId,
      module: "PLACEMENTS",
      status: "ACTIVE",
    });
    expect(insertPlacements.error).toBeTruthy();
  });

  it("SEC-MOD-03 student cannot elevate into Admissions admin or become module admin", async () => {
    const student = await signInIdentity("studentA");
    const { data, error } = await student
      .from("user_module_access")
      .select("module, status")
      .eq("status", "ACTIVE");
    expect(error).toBeNull();
    const modules = (data ?? []).map((row) => row.module);
    expect(modules).toContain("ACADEMICS");
    expect(modules).not.toContain("ADMISSIONS");

    const admissions = await student.rpc("current_user_has_module", { p_module: "ADMISSIONS" });
    expect(admissions.data).toBe(false);
    const academics = await student.rpc("current_user_has_module", { p_module: "ACADEMICS" });
    expect(academics.data).toBe(true);

    const { data: isGsa } = await student.rpc("is_global_super_admin");
    expect(isGsa).toBe(false);
    const { data: isAdmAdmin } = await student.rpc("is_module_admin", { p_module: "ADMISSIONS" });
    expect(isAdmAdmin).toBe(false);
    const { data: isPlcAdmin } = await student.rpc("is_module_admin", { p_module: "PLACEMENTS" });
    expect(isPlcAdmin).toBe(false);
  });

  it("MOD-08 Super Admin can grant a second module without duplicating identity", async () => {
    const { client: admin, userId: adminId } = await signInAndUserId("superAdmin");
    const { userId } = await signInAndUserId("coordinatorProgrammeA");
    const userRow = await admin.from("users").select("id, institution_id").eq("id", userId).single();
    expect(userRow.error).toBeNull();

    const grant = await admin.from("user_module_access").upsert(
      {
        institution_id: userRow.data?.institution_id,
        user_id: userId,
        module: "ADMISSIONS",
        status: "ACTIVE",
        granted_by: adminId,
      },
      { onConflict: "user_id,module" },
    );
    expect(grant.error).toBeNull();
    granted.push({ userId, module: "ADMISSIONS" });

    const coordinator = await signInIdentity("coordinatorProgrammeA");
    const allowed = await coordinator.rpc("current_user_has_module", { p_module: "ADMISSIONS" });
    expect(allowed.data).toBe(true);

    const students = await admin.from("student_profiles").select("id", { count: "exact", head: true });
    expect(students.error).toBeNull();
  });

  it("Phase 1/8F Super Admin has ACADEMICS+ADMISSIONS grants; GSA bypasses PLACEMENTS without a grant row", async (ctx) => {
    // Post-migration contract from 20260916200000_admissions_access_foundation.sql
    // plus Phase 8F current_user_has_module GSA bypass.
    const { client: admin, userId } = await signInAndUserId("superAdmin");
    const probe = await admin.from("admissions_staff_memberships").select("id").limit(1);
    if (probe.error) {
      ctx.skip(
        "Admissions Phase 1 migration is not applied to this development database yet. Static migration tests still enforce the grant contract.",
      );
    }

    const { data, error } = await admin
      .from("user_module_access")
      .select("module, status")
      .eq("status", "ACTIVE")
      .eq("user_id", userId);
    expect(error).toBeNull();
    const modules = (data ?? []).map((row) => row.module);
    expect(modules).toContain("ACADEMICS");
    expect(modules).toContain("ADMISSIONS");
    // Placements remains opt-in in user_module_access (no auto-grant row).
    expect(modules).not.toContain("PLACEMENTS");

    const admissions = await admin.rpc("current_user_has_module", { p_module: "ADMISSIONS" });
    expect(admissions.data).toBe(true);
    const academics = await admin.rpc("current_user_has_module", { p_module: "ACADEMICS" });
    expect(academics.data).toBe(true);
    // GLOBAL_SUPER_ADMIN may enter any active module without a grant row.
    const placements = await admin.rpc("current_user_has_module", { p_module: "PLACEMENTS" });
    expect(placements.data).toBe(true);
  });
});
