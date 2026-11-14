import { describe, expect, it } from "vitest";
import {
  DEFAULT_WEBSITE_LEAD_MAPPINGS,
  WEBSITE_LEAD_CONTRACT_VERSION,
  enrichWebsiteEnquirySummary,
  extractWebsiteLeadAttribution,
  optionalClientUuid,
  sanitizeWebsiteLeadPayload,
  websiteLeadFormOrCampaign,
} from "@/lib/admissions/website-lead-contract";
import { applyFieldMappings } from "@/lib/admissions/lead-intake-helpers";
import { websiteLeadNotificationsAreGated } from "@/lib/admissions/website-lead-communication-boundary";

describe("website lead contract", () => {
  it("strips privileged override attempts without mutating the original", () => {
    const original = {
      full_name: "Asha",
      institution_id: "spoof-inst",
      source: "META_LEAD_ADS",
      assigned_to_user_id: "counsellor-1",
      api_key: "should-not-travel",
      mobile: "9876543210",
    };
    const clean = sanitizeWebsiteLeadPayload(original);
    expect(clean.institution_id).toBeUndefined();
    expect(clean.source).toBeUndefined();
    expect(clean.assigned_to_user_id).toBeUndefined();
    expect(clean.api_key).toBeUndefined();
    expect(clean.full_name).toBe("Asha");
    expect(original.institution_id).toBe("spoof-inst");
  });

  it("maps Forminator homepage + enquiry field names", () => {
    const home = applyFieldMappings(
      {
        "name-1": "Kabir Rao",
        "email-1": "kabir@example.com",
        "phone-2": "9812345678",
        "select-1": "MBA",
        "checkbox-1[]": "By clicking on submit…",
      },
      [...DEFAULT_WEBSITE_LEAD_MAPPINGS],
    );
    expect(home).toMatchObject({
      firstName: "Kabir",
      lastName: "Rao",
      email: "kabir@example.com",
      mobile: "9812345678",
      programmeCode: "MBA",
    });

    const enquiry = applyFieldMappings(
      {
        "name-1": "Riya Shah",
        "email-1": "riya@example.com",
        "phone-1": "9876501234",
        "textarea-1": "Need brochure",
      },
      [...DEFAULT_WEBSITE_LEAD_MAPPINGS],
    );
    expect(enquiry).toMatchObject({
      firstName: "Riya",
      lastName: "Shah",
      mobile: "9876501234",
      enquirySummary: "Need brochure",
    });
  });

  it("captures supplied attribution only and resolves consent states", () => {
    const granted = extractWebsiteLeadAttribution({
      form_id: "2313",
      landing_page: "https://issm.in/",
      referer_url: "https://www.google.com/",
      utm_source: "google",
      gclid: "Cj0TEST",
      consent_given: true,
      consent_timestamp: "2026-11-11T07:00:00.000Z",
    });
    expect(granted.consentState).toBe("granted");
    expect(granted.receiptRef).toMatchObject({
      contract_version: WEBSITE_LEAD_CONTRACT_VERSION,
      form_id: "2313",
      landing_page: "https://issm.in/",
      referrer: "https://www.google.com/",
      utm_source: "google",
      gclid: "Cj0TEST",
      consent_state: "granted",
    });
    expect(granted.receiptRef.utm_campaign).toBeUndefined();

    expect(extractWebsiteLeadAttribution({ consent_given: false }).consentState).toBe("denied");
    expect(extractWebsiteLeadAttribution({}).consentState).toBe("unknown");
  });

  it("enriches enquiry summaries and accepts only UUID client ids", () => {
    const attr = extractWebsiteLeadAttribution({ form_id: "2255", consent_given: true, utm_source: "meta" });
    expect(enrichWebsiteEnquirySummary("Hello", attr)).toContain("form:2255");
    expect(enrichWebsiteEnquirySummary("Hello", attr)).toContain("consent:granted");
    expect(optionalClientUuid("not-a-uuid")).toBeNull();
    expect(optionalClientUuid("11111111-1111-4111-8111-111111111111")).toBe(
      "11111111-1111-4111-8111-111111111111",
    );
    expect(websiteLeadFormOrCampaign({ page: "home-popup" })).toBe("home-popup");
  });

  it("keeps outbound website notifications gated by default", () => {
    expect(websiteLeadNotificationsAreGated()).toBe(true);
  });
});
