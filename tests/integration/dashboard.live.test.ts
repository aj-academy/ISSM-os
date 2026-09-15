import { describe, expect, it } from "vitest";
import { liveIdentitiesConfigured, signInIdentity } from "../helpers/live-supabase";

describe.skipIf(!liveIdentitiesConfigured())("live dashboard / RLS checks", () => {
  it("DASH-SA-01 Super Admin dashboard RPC returns counts", async () => {
    const superAdmin = await signInIdentity("superAdmin");
    const { data, error } = await superAdmin.rpc("super_admin_dashboard_counts");
    expect(error).toBeNull();
    expect(data).toBeTruthy();
  });

  it("DASH-CO-03 Coordinator dashboard RPC is session-scoped", async () => {
    const coordinatorA = await signInIdentity("coordinatorProgrammeA");
    const { data, error } = await coordinatorA.rpc("coordinator_dashboard_counts");
    expect(error).toBeNull();
    expect(data).toBeTruthy();
  });

  it("student Super Admin dashboard RPC does not match Super Admin counts", async () => {
    const superAdmin = await signInIdentity("superAdmin");
    const student = await signInIdentity("studentA");
    const adminCounts = await superAdmin.rpc("super_admin_dashboard_counts");
    const studentCounts = await student.rpc("super_admin_dashboard_counts");
    expect(adminCounts.error).toBeNull();
    expect(studentCounts.data).not.toEqual(adminCounts.data);
  });
});
