import { describe, expect, it } from "vitest";
import {
  createIntakeHarness as createHarness,
  intakePayload as payload,
} from "../helpers/intake-harness";

describe("Website lead intake — programme optional", () => {
  it("creates a lead when programme_code is omitted (programme_id null)", async () => {
    const h = createHarness();
    // Default harness resolveProgramme → { ok: true, programmeId: null, offeringId: null }
    const result = await h.engine.process(
      payload({
        provider: "WEBSITE_API",
        source: "WEBSITE",
        idempotencyKey: "website:unassigned-programme-1",
        externalLeadId: "unassigned-programme-1",
        formOrCampaign: "Application.php",
        programmeCode: undefined,
        enquirySummary: "University interest: Malaysia | Programme interest: MBA",
      }),
    );
    expect(result.result).toBe("CREATED");
    expect(h.leads).toHaveLength(1);
    expect(h.leads[0]!.programme_id).toBeNull();
    expect(h.leads[0]!.source).toBe("WEBSITE");
  });

  it("still rejects an explicit unknown programme_code without creating a lead", async () => {
    const h = createHarness();
    h.faults.programme = { ok: false, reason: "UNKNOWN_PROGRAMME" };
    const result = await h.engine.process(
      payload({
        provider: "WEBSITE_API",
        source: "WEBSITE",
        idempotencyKey: "website:unknown-programme-1",
        externalLeadId: "unknown-programme-1",
        programmeCode: "NOT_A_REAL_CODE",
      }),
    );
    expect(result.result).toBe("INVALID");
    expect(result.reason).toBe("UNKNOWN_PROGRAMME");
    expect(h.leads).toHaveLength(0);
  });

  it("duplicate idempotency does not create a second unassigned lead", async () => {
    const h = createHarness();
    const body = payload({
      provider: "WEBSITE_API",
      source: "WEBSITE",
      idempotencyKey: "website:unassigned-dup-1",
      externalLeadId: "unassigned-dup-1",
      programmeCode: undefined,
    });
    const first = await h.engine.process(body);
    const second = await h.engine.process(body);
    expect(first.result).toBe("CREATED");
    expect(second.result).toBe("CREATED");
    expect(second.replayed).toBe(true);
    expect(h.leads).toHaveLength(1);
    expect(h.leads[0]!.programme_id).toBeNull();
  });
});
