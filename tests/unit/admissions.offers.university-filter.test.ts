import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  OFFER_UNIVERSITY_UNSET,
  offerAwardingUniversityLabel,
  offerMatchesListFilters,
  presentOfferForList,
  type OfferListFilterRow,
} from "@/lib/admissions/offer-list";
import { admissionOfferListFilterSchema } from "@/lib/validation/admissions";

const ALAGAPPA = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const NOW = Date.parse("2026-10-11T12:00:00.000Z");

function offer(partial: Partial<OfferListFilterRow> & Pick<OfferListFilterRow, "id">): OfferListFilterRow {
  return {
    status: "ISSUED",
    valid_until: "2026-12-01T00:00:00.000Z",
    offer_number: partial.id,
    awarding_university_id: ALAGAPPA,
    snapshot_awarding_university_name: null,
    snapshot_awarding_university_code: null,
    application_number: "APP-1",
    applicant_name: "Applicant",
    programme_name: "BBA",
    snapshot_applicant_name: null,
    snapshot_application_number: null,
    ...partial,
  };
}

describe("admissionOfferListFilterSchema", () => {
  it("accepts All Universities, a UUID, and University Not Set", () => {
    expect(admissionOfferListFilterSchema.parse({}).awardingUniversityId).toBe("");
    expect(
      admissionOfferListFilterSchema.parse({ awardingUniversityId: ALAGAPPA }).awardingUniversityId,
    ).toBe(ALAGAPPA);
    expect(
      admissionOfferListFilterSchema.parse({ awardingUniversityId: "NONE" }).awardingUniversityId,
    ).toBe("NONE");
    expect(
      admissionOfferListFilterSchema.parse({ awardingUniversityId: " none " }).awardingUniversityId,
    ).toBe("");
  });

  it("treats blank and malformed university values as All Universities", () => {
    expect(
      admissionOfferListFilterSchema.parse({ awardingUniversityId: "" }).awardingUniversityId,
    ).toBe("");
    expect(
      admissionOfferListFilterSchema.parse({ awardingUniversityId: "   " }).awardingUniversityId,
    ).toBe("");
    expect(
      admissionOfferListFilterSchema.parse({ awardingUniversityId: "not-a-uuid" }).awardingUniversityId,
    ).toBe("");
    expect(
      admissionOfferListFilterSchema.parse({ awardingUniversityId: 12 }).awardingUniversityId,
    ).toBe("");
  });

  it("keeps status, search, and expiring soon with a university", () => {
    expect(
      admissionOfferListFilterSchema.parse({
        status: "ISSUED",
        search: " OFF-1 ",
        expiringSoon: "true",
        awardingUniversityId: ALAGAPPA,
      }),
    ).toMatchObject({
      status: "ISSUED",
      search: "OFF-1",
      expiringSoon: true,
      awardingUniversityId: ALAGAPPA,
    });
  });

  it("rejects unknown keys", () => {
    const result = admissionOfferListFilterSchema.safeParse({
      status: "ISSUED",
      unexpectedField: "value",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.code === "unrecognized_keys")).toBe(true);
    }
  });
});

describe("offer list university display and filters", () => {
  const universities = [{ id: ALAGAPPA, name: "Alagappa University" }];

  it("prefers the stored snapshot over the current master name", () => {
    expect(
      offerAwardingUniversityLabel(
        offer({
          id: "issued",
          awarding_university_id: ALAGAPPA,
          snapshot_awarding_university_name: "Historical College",
          snapshot_awarding_university_code: "HC",
        }),
        [{ id: ALAGAPPA, name: "Renamed University" }],
      ),
    ).toBe("Historical College (HC)");
  });

  it("resolves a draft name from configuration and leaves null offers unset", () => {
    expect(
      offerAwardingUniversityLabel(
        offer({
          id: "draft",
          status: "DRAFT",
          awarding_university_id: ALAGAPPA,
          snapshot_awarding_university_name: null,
        }),
        universities,
      ),
    ).toBe("Alagappa University");
    expect(
      offerAwardingUniversityLabel(
        offer({
          id: "reissued-draft",
          status: "DRAFT",
          awarding_university_id: null,
          snapshot_awarding_university_name: null,
        }),
        universities,
      ),
    ).toBe("University Not Set");
  });

  it("keeps separate offer versions and applies status after logical expiry", () => {
    const versions = [
      offer({ id: "v1", status: "WITHDRAWN", offer_number: "OFF-1", application_number: "APP-9" }),
      offer({
        id: "v2",
        status: "DRAFT",
        offer_number: "OFF-2",
        application_number: "APP-9",
        awarding_university_id: null,
      }),
      offer({
        id: "v3",
        status: "ISSUED",
        offer_number: "OFF-3",
        application_number: "APP-9",
        valid_until: "2026-10-01T00:00:00.000Z",
      }),
    ].map((row) => presentOfferForList(row, NOW));

    expect(versions.map((row) => row.id)).toEqual(["v1", "v2", "v3"]);
    expect(versions[2]?.status).toBe("EXPIRED");
    expect(
      versions.filter((row) => offerMatchesListFilters(row, { status: "EXPIRED" }, NOW)).map((row) => row.id),
    ).toEqual(["v3"]);
    expect(
      versions.filter((row) => offerMatchesListFilters(row, { status: "ISSUED" }, NOW)),
    ).toEqual([]);
    expect(
      versions
        .filter((row) => row.awarding_university_id == null)
        .map((row) => row.id),
    ).toEqual(["v2"]);
    expect(OFFER_UNIVERSITY_UNSET).toBe("NONE");
  });

  it("combines search, status, and expiring soon on the classified rows", () => {
    const soon = "2026-10-15T00:00:00.000Z";
    const rows = [
      presentOfferForList(
        offer({
          id: "soon",
          status: "ISSUED",
          valid_until: soon,
          applicant_name: "Late Match",
          awarding_university_id: ALAGAPPA,
        }),
        NOW,
      ),
      presentOfferForList(
        offer({
          id: "later",
          status: "ISSUED",
          valid_until: "2026-12-01T00:00:00.000Z",
          applicant_name: "Late Match",
          awarding_university_id: OTHER,
        }),
        NOW,
      ),
      presentOfferForList(
        offer({
          id: "past",
          status: "ISSUED",
          valid_until: "2026-10-01T00:00:00.000Z",
          applicant_name: "Late Match",
        }),
        NOW,
      ),
    ];
    expect(
      rows.filter((row) =>
        offerMatchesListFilters(row, { search: "late match", expiringSoon: true }, NOW),
      ).map((row) => row.id),
    ).toEqual(["soon"]);
    expect(
      rows.filter((row) => offerMatchesListFilters(row, { status: "EXPIRED" }, NOW)).map((row) => row.id),
    ).toEqual(["past"]);
  });
});

describe("offers list service contract", () => {
  const src = readFileSync(
    path.resolve(process.cwd(), "src/server/services/admissions/offers.ts"),
    "utf8",
  );
  const listStart = src.indexOf("export async function listOffers");
  const listEnd = src.indexOf("export async function listApplicationOffers");
  const listFn = src.slice(listStart, listEnd);

  it("filters the stored offer university inside bounded retrieval", () => {
    expect(listFn).toContain("collectBoundedPages");
    expect(listFn).toContain("OFFER_LIST_BATCH_SIZE");
    expect(listFn).toContain("expectedTotal");
    expect(listFn).toContain('.eq("institution_id", institutionId)');
    expect(listFn).toContain('.eq("awarding_university_id", data.awardingUniversityId)');
    expect(listFn).toContain('.is("awarding_university_id", null)');
    expect(listFn).toContain('.order("created_at", { ascending: false })');
    expect(listFn).toContain('.order("id", { ascending: false })');
    expect(listFn).not.toContain("admission_applications.awarding_university_id");
    expect(listFn).toContain("isAdmissionOfferLogicallyExpired");
    expect(listFn).not.toContain("applyLogicalExpiry");
    expect(listFn).not.toContain("admission_offer_apply_logical_expiry");
  });
});
