import { describe, expect, it } from "vitest";
import {
  DEFAULT_SHIKSHA_LEAD_MAPPINGS,
  SHIKSHA_LEAD_CONTRACT_VERSION,
  extractShikshaExternalLeadId,
  normalizeShikshaLeadPayload,
  resolveShikshaProgrammeCode,
  sanitizeShikshaLeadPayload,
  shikshaReceiptRef,
} from "@/lib/admissions/shiksha-normalize";

describe("shiksha normalize (proposed contract)", () => {
  it("strips privileged overrides and captures partner lead_id before sanitize", () => {
    const original = {
      name: "Asha Rao",
      institution_id: "spoof-inst",
      source: "WEBSITE",
      assigned_to_user_id: "counsellor-1",
      api_key: "should-not-travel",
      lead_id: "partner-sk-9",
      mobile: "9876543210",
    };
    expect(extractShikshaExternalLeadId(original)).toBe("partner-sk-9");
    const clean = sanitizeShikshaLeadPayload(original);
    expect(clean.institution_id).toBeUndefined();
    expect(clean.source).toBeUndefined();
    expect(clean.lead_id).toBeUndefined();
    expect(clean.api_key).toBeUndefined();
    expect(original.lead_id).toBe("partner-sk-9");
  });

  it("maps owner reference fields including Faculty/Specialisation and State/City", () => {
    const { normalized, error } = normalizeShikshaLeadPayload(
      {
        external_lead_id: "sk-100",
        name: "Ravi Kumar",
        email: "ravi@example.com",
        mobile: "9812345678",
        course: "Unknown Partner Course",
        City: "Chennai",
        State: "Tamil Nadu",
        Faculty: "Management",
        Specialisation: "Marketing",
        utm_medium: "affiliate",
        utm_campaign: "mba-2026",
        consent_given: true,
        submitted_at: "2026-11-30T08:00:00.000Z",
      },
      [...DEFAULT_SHIKSHA_LEAD_MAPPINGS],
      [],
    );
    expect(error).toBeUndefined();
    expect(normalized).toMatchObject({
      externalLeadId: "sk-100",
      firstName: "Ravi",
      lastName: "Kumar",
      mobile: "9812345678",
      courseRaw: "Unknown Partner Course",
      programmeCode: null,
      city: "Chennai",
      state: "Tamil Nadu",
      faculty: "Management",
      specialisation: "Marketing",
      utmMedium: "affiliate",
      utmCampaign: "mba-2026",
      consentState: "granted",
    });
    expect(normalized!.enquirySummary).toContain("Faculty: Management");
    expect(normalized!.enquirySummary).toContain("Specialisation: Marketing");
    expect(normalized!.enquirySummary).toContain("City: Chennai");
  });

  it("maps recognised courses and leaves unknown courses programme-neutral", () => {
    const maps = [{ external_value: "MBA", programme_code: "MBA" }];
    expect(
      resolveShikshaProgrammeCode({
        courseRaw: "MBA",
        mappedProgrammeCode: "MBA",
        programmeMaps: maps,
      }),
    ).toEqual({ programmeCode: "MBA", mapped: true });
    expect(
      resolveShikshaProgrammeCode({
        courseRaw: "Mystery",
        mappedProgrammeCode: "Mystery",
        programmeMaps: maps,
      }),
    ).toEqual({ programmeCode: null, mapped: false });
  });

  it("builds receipt ref with contract version", () => {
    const { normalized } = normalizeShikshaLeadPayload(
      {
        external_lead_id: "sk-ref",
        name: "Asha Rao",
        mobile: "9876543210",
        consent_given: true,
      },
      [...DEFAULT_SHIKSHA_LEAD_MAPPINGS],
    );
    expect(shikshaReceiptRef(normalized!)).toMatchObject({
      contract_version: SHIKSHA_LEAD_CONTRACT_VERSION,
      provider: "SHIKSHA",
      channel: "shiksha",
      external_lead_id: "sk-ref",
    });
  });
});
