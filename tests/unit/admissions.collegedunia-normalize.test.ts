import { describe, expect, it } from "vitest";
import {
  COLLEGEDUNIA_LEAD_CONTRACT_VERSION,
  DEFAULT_COLLEGEDUNIA_LEAD_MAPPINGS,
  collegeduniaReceiptRef,
  normalizeCollegeduniaLeadPayload,
  resolveCollegeduniaProgrammeCode,
  sanitizeCollegeduniaLeadPayload,
} from "@/lib/admissions/collegedunia-normalize";

describe("collegedunia normalize (proposed contract)", () => {
  it("strips privileged override attempts without mutating the original", () => {
    const original = {
      full_name: "Asha Rao",
      institution_id: "spoof-inst",
      source: "WEBSITE",
      assigned_to_user_id: "counsellor-1",
      api_key: "should-not-travel",
      service_role_key: "sr-secret",
      mobile: "9876543210",
      external_lead_id: "cd-1",
    };
    const clean = sanitizeCollegeduniaLeadPayload(original);
    expect(clean.institution_id).toBeUndefined();
    expect(clean.source).toBeUndefined();
    expect(clean.assigned_to_user_id).toBeUndefined();
    expect(clean.api_key).toBeUndefined();
    expect(clean.service_role_key).toBeUndefined();
    expect(clean.full_name).toBe("Asha Rao");
    expect(original.source).toBe("WEBSITE");
  });

  it("normalises proposed fields and preserves city/state/campaign/medium", () => {
    const { normalized, error } = normalizeCollegeduniaLeadPayload(
      {
        external_lead_id: "cd-100",
        full_name: "Kabir Rao",
        email: "kabir@example.com",
        mobile: "9812345678",
        course: "MBA Finance",
        city: "Hyderabad",
        state: "Telangana",
        utm_medium: "cpc",
        utm_campaign: "spring-2026",
        consent_given: true,
        submitted_at: "2026-11-20T08:00:00.000Z",
      },
      [...DEFAULT_COLLEGEDUNIA_LEAD_MAPPINGS],
      [],
    );
    expect(error).toBeUndefined();
    expect(normalized).toMatchObject({
      externalLeadId: "cd-100",
      firstName: "Kabir",
      lastName: "Rao",
      mobile: "9812345678",
      email: "kabir@example.com",
      courseRaw: "MBA Finance",
      programmeCode: null,
      city: "Hyderabad",
      state: "Telangana",
      utmMedium: "cpc",
      utmCampaign: "spring-2026",
      consentState: "granted",
    });
    expect(normalized!.enquirySummary).toContain("Course interest: MBA Finance");
    expect(normalized!.enquirySummary).toContain("City: Hyderabad");
    expect(normalized!.enquirySummary).toContain("State: Telangana");
    expect(normalized!.programmeCode).toBeNull();
  });

  it("requires external lead id and rejects denial of consent", () => {
    expect(
      normalizeCollegeduniaLeadPayload(
        { full_name: "A", mobile: "9876543210" },
        [...DEFAULT_COLLEGEDUNIA_LEAD_MAPPINGS],
      ).error,
    ).toBe("MISSING_EXTERNAL_LEAD_ID");

    const denied = normalizeCollegeduniaLeadPayload(
      {
        external_lead_id: "cd-deny",
        full_name: "Asha Rao",
        mobile: "9876543210",
        consent_given: false,
      },
      [...DEFAULT_COLLEGEDUNIA_LEAD_MAPPINGS],
    );
    expect(denied.normalized?.consentState).toBe("denied");
  });

  it("maps recognised courses and leaves unknown courses programme-neutral", () => {
    const maps = [{ external_value: "MBA", programme_code: "ISSM-MBA" }];
    expect(
      resolveCollegeduniaProgrammeCode({
        courseRaw: "MBA",
        mappedProgrammeCode: "MBA",
        programmeMaps: maps,
      }),
    ).toEqual({ programmeCode: "ISSM-MBA", mapped: true });

    expect(
      resolveCollegeduniaProgrammeCode({
        courseRaw: "Unknown Course XYZ",
        mappedProgrammeCode: "Unknown Course XYZ",
        programmeMaps: maps,
      }),
    ).toEqual({ programmeCode: null, mapped: false });

    const mapped = normalizeCollegeduniaLeadPayload(
      {
        external_lead_id: "cd-map",
        full_name: "Asha Rao",
        mobile: "9876543210",
        course: "MBA",
      },
      [...DEFAULT_COLLEGEDUNIA_LEAD_MAPPINGS],
      maps,
    );
    expect(mapped.normalized?.programmeCode).toBe("ISSM-MBA");
    expect(mapped.normalized?.courseRaw).toBe("MBA");
  });

  it("builds receipt ref with attribution without inventing campaign ids", () => {
    const { normalized } = normalizeCollegeduniaLeadPayload(
      {
        external_lead_id: "cd-ref",
        full_name: "Asha Rao",
        mobile: "9876543210",
        utm_medium: "affiliate",
        utm_campaign: "cd-camp-1",
        city: "Pune",
      },
      [...DEFAULT_COLLEGEDUNIA_LEAD_MAPPINGS],
    );
    const ref = collegeduniaReceiptRef(normalized!);
    expect(ref).toMatchObject({
      contract_version: COLLEGEDUNIA_LEAD_CONTRACT_VERSION,
      channel: "collegedunia",
      provider: "COLLEGEDUNIA",
      utm_medium: "affiliate",
      utm_campaign: "cd-camp-1",
      city: "Pune",
    });
    expect(ref.gclid).toBeUndefined();
  });
});
