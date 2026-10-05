import { describe, expect, it } from "vitest";
import {
  escapeLikePattern,
  normalizeOfferingCode,
  resolveApplicationOffering,
  type OfferingLookup,
  type OfferingRow,
} from "@/lib/admissions/offering-resolution";

const OPEN_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_ID = "22222222-2222-4222-8222-222222222222";
const CLOSED_ID = "33333333-3333-4333-8333-333333333333";
const PROGRAMME_ID = "44444444-4444-4444-8444-444444444444";

function lookup(overrides: Partial<OfferingLookup> = {}): OfferingLookup {
  const offerings: OfferingRow[] = [
    { id: OPEN_ID, status: "OPEN", code: "PGDM-JUL" },
    { id: OTHER_ID, status: "OPEN", code: "MBA-JUL" },
    { id: CLOSED_ID, status: "CLOSED", code: "OLD-1" },
  ];
  return {
    findOfferingById: async (id) => offerings.find((o) => o.id === id) ?? null,
    findOfferingsByCode: async (code) =>
      offerings.filter((o) => normalizeOfferingCode(o.code) === code),
    findOfferingMaps: async () => [],
    findProgrammeMaps: async () => [],
    findProgrammeIdsByCode: async () => [],
    listOpenOfferingsForProgramme: async () => [],
    ...overrides,
  };
}

describe("normalizeOfferingCode", () => {
  it("trims and lowercases like the DB unique index", () => {
    expect(normalizeOfferingCode("  PGDM-Jul ")).toBe("pgdm-jul");
    expect(normalizeOfferingCode(null)).toBe("");
  });

  it("escapes LIKE wildcards", () => {
    expect(escapeLikePattern("A_B%C\\")).toBe("A\\_B\\%C\\\\");
  });
});

describe("resolveApplicationOffering", () => {
  it("prefers offering_id over codes", async () => {
    const result = await resolveApplicationOffering(
      { offeringId: OPEN_ID, offeringCode: "MBA-JUL" },
      lookup(),
    );
    expect(result).toEqual({ ok: true, offeringId: OPEN_ID, via: "OFFERING_ID" });
  });

  it("rejects malformed and closed offering ids", async () => {
    expect(await resolveApplicationOffering({ offeringId: "nope" }, lookup())).toMatchObject({
      ok: false,
      result: "INVALID",
    });
    expect(await resolveApplicationOffering({ offeringId: CLOSED_ID }, lookup())).toMatchObject({
      ok: false,
      result: "FAILED_MAPPING",
      reason: "UNKNOWN_OR_CLOSED_OFFERING",
    });
  });

  it("resolves exact normalized offering.code", async () => {
    const result = await resolveApplicationOffering({ offeringCode: "  pgdm-jul " }, lookup());
    expect(result).toEqual({ ok: true, offeringId: OPEN_ID, via: "OFFERING_CODE" });
  });

  it("flags a closed offering matched by code", async () => {
    expect(await resolveApplicationOffering({ offeringCode: "OLD-1" }, lookup())).toMatchObject({
      ok: false,
      result: "FAILED_MAPPING",
      reason: "OFFERING_NOT_OPEN",
    });
  });

  it("falls back to external OFFERING map, preferring integration-specific rows", async () => {
    const result = await resolveApplicationOffering(
      { offeringCode: "WEB-1" },
      lookup({
        findOfferingMaps: async () => [
          { targetId: OTHER_ID, integrationSpecific: false },
          { targetId: OPEN_ID, integrationSpecific: true },
        ],
      }),
    );
    expect(result).toEqual({ ok: true, offeringId: OPEN_ID, via: "EXTERNAL_OFFERING_MAP" });
  });

  it("returns AMBIGUOUS when external maps disagree at the same specificity", async () => {
    const result = await resolveApplicationOffering(
      { offeringCode: "WEB-1" },
      lookup({
        findOfferingMaps: async () => [
          { targetId: OTHER_ID, integrationSpecific: false },
          { targetId: OPEN_ID, integrationSpecific: false },
        ],
      }),
    );
    expect(result).toMatchObject({ ok: false, result: "AMBIGUOUS" });
  });

  it("returns FAILED_MAPPING for an unknown offering_code without programme_code", async () => {
    expect(await resolveApplicationOffering({ offeringCode: "ZZZ" }, lookup())).toMatchObject({
      ok: false,
      result: "FAILED_MAPPING",
      reason: "UNKNOWN_OFFERING_CODE",
    });
  });

  it("resolves programme_code to exactly one OPEN offering", async () => {
    const result = await resolveApplicationOffering(
      { programmeCode: "PGDM" },
      lookup({
        findProgrammeIdsByCode: async () => [PROGRAMME_ID],
        listOpenOfferingsForProgramme: async () => [{ id: OPEN_ID, status: "OPEN" }],
      }),
    );
    expect(result).toEqual({ ok: true, offeringId: OPEN_ID, via: "PROGRAMME" });
  });

  it("uses the external PROGRAMME map before programmes.code", async () => {
    let usedDirect = false;
    const result = await resolveApplicationOffering(
      { programmeCode: "WEB-PGDM" },
      lookup({
        findProgrammeMaps: async () => [{ targetId: PROGRAMME_ID, integrationSpecific: false }],
        findProgrammeIdsByCode: async () => {
          usedDirect = true;
          return [];
        },
        listOpenOfferingsForProgramme: async () => [{ id: OTHER_ID, status: "OPEN" }],
      }),
    );
    expect(result).toEqual({ ok: true, offeringId: OTHER_ID, via: "PROGRAMME" });
    expect(usedDirect).toBe(false);
  });

  it("never picks arbitrarily when a programme has several OPEN offerings", async () => {
    const result = await resolveApplicationOffering(
      { programmeCode: "PGDM" },
      lookup({
        findProgrammeIdsByCode: async () => [PROGRAMME_ID],
        listOpenOfferingsForProgramme: async () => [
          { id: OPEN_ID, status: "OPEN" },
          { id: OTHER_ID, status: "OPEN" },
        ],
      }),
    );
    expect(result).toMatchObject({
      ok: false,
      result: "AMBIGUOUS",
      reason: "AMBIGUOUS_PROGRAMME_OFFERING",
    });
  });

  it("reports unknown programme and no open offering as FAILED_MAPPING", async () => {
    expect(await resolveApplicationOffering({ programmeCode: "X" }, lookup())).toMatchObject({
      result: "FAILED_MAPPING",
      reason: "UNKNOWN_PROGRAMME",
    });
    expect(
      await resolveApplicationOffering(
        { programmeCode: "X" },
        lookup({ findProgrammeIdsByCode: async () => [PROGRAMME_ID] }),
      ),
    ).toMatchObject({ result: "FAILED_MAPPING", reason: "NO_OPEN_OFFERING" });
  });

  it("tries programme_code when offering_code does not resolve", async () => {
    const result = await resolveApplicationOffering(
      { offeringCode: "ZZZ", programmeCode: "PGDM" },
      lookup({
        findProgrammeIdsByCode: async () => [PROGRAMME_ID],
        listOpenOfferingsForProgramme: async () => [{ id: OPEN_ID, status: "OPEN" }],
      }),
    );
    expect(result).toMatchObject({ ok: true, via: "PROGRAMME" });
  });

  it("is INVALID when no offering reference is supplied", async () => {
    expect(await resolveApplicationOffering({}, lookup())).toMatchObject({
      ok: false,
      result: "INVALID",
      reason: "MISSING_OFFERING",
    });
  });
});
