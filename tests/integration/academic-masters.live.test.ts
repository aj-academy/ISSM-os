import { describe, expect, it } from "vitest";
import {
  liveIdentitiesConfigured,
  loadTestFixtures,
  signInIdentity,
} from "../helpers/live-supabase";

describe.skipIf(!liveIdentitiesConfigured())("live academic master database checks", () => {
  it("MASTER-01 Super Admin can read TEST_PROGRAMME_A", async () => {
    const superAdmin = await signInIdentity("superAdmin");
    const { data, error } = await superAdmin.from("programmes").select("code, name").eq("code", "TEST_PA");
    expect(error).toBeNull();
    expect(data?.[0]?.name).toBe("TEST_PROGRAMME_A");
  });

  it("MASTER-02 duplicate programme code is blocked", async () => {
    const fixtures = await loadTestFixtures();
    const { data: institution } = await fixtures.admin.from("institutions").select("id").eq("short_name", "ISSM").single();
    const duplicate = await fixtures.admin.from("programmes").insert({
      institution_id: institution?.id,
      code: "TEST_PA",
      name: "TEST_PROGRAMME_A_DUP",
      status: "ACTIVE",
    });
    expect(duplicate.error).toBeTruthy();
  });

  it("student cannot insert academic masters", async () => {
    const student = await signInIdentity("studentA");
    const { error } = await student.from("programmes").insert({
      code: "TEST_HACK",
      name: "Hacked",
      status: "ACTIVE",
    });
    expect(error).toBeTruthy();
  });

  it("coordinator A can read programme A masters and not write them", async () => {
    const coordinator = await signInIdentity("coordinatorProgrammeA");
    const read = await coordinator.from("programmes").select("code").eq("code", "TEST_PA");
    expect(read.data?.[0]?.code).toBe("TEST_PA");
    const write = await coordinator.from("programmes").insert({
      code: "TEST_COORD_WRITE",
      name: "TEST write",
      status: "ACTIVE",
    });
    expect(write.error).toBeTruthy();
  });
});
