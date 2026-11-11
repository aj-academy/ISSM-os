import { describe, expect, it } from "vitest";
import {
  evaluateOutboundConsent,
  isActiveMarketingConsent,
  type EmailConsentRecord,
} from "@/lib/email/consent-policy";
import {
  academicsComposerCapabilities,
  admissionsComposerCapabilities,
  placementsComposerCapabilities,
} from "@/lib/email/module-composer-authz";
import { assertMessageClassAllowed } from "@/lib/email/message-class";
import {
  attachmentMayBeDispatched,
  isManualEmailAttachmentsEnabled,
} from "@/lib/email/manual-composer-policy";
import {
  ADMISSION_DEFAULT_AUTOMATION_RULES,
} from "@/lib/admissions/communications/default-automation-rules";
import { communicationJobIdempotencyKey } from "@/lib/admissions/domain-event-policy";
import { readFileSync } from "node:fs";
import path from "node:path";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("email consent policy", () => {
  const marketingGranted: EmailConsentRecord = {
    purpose: "MARKETING",
    channel: "EMAIL",
    status: "GRANTED",
    source: "WEB_FORM",
    grantedAt: "2026-11-01T00:00:00.000Z",
    revokedAt: null,
    evidenceRef: "form:1",
  };

  it("allows transactional by default and blocks after transactional opt-out", () => {
    expect(
      evaluateOutboundConsent({ messageClass: "TRANSACTIONAL", records: [] }).allowed,
    ).toBe(true);
    expect(
      evaluateOutboundConsent({
        messageClass: "TRANSACTIONAL",
        records: [
          {
            ...marketingGranted,
            purpose: "ALL",
            status: "REVOKED",
            revokedAt: "2026-11-02T00:00:00.000Z",
          },
        ],
      }).allowed,
    ).toBe(false);
  });

  it("requires active marketing consent for promotional mail and honors opt-out", () => {
    expect(isActiveMarketingConsent(marketingGranted)).toBe(true);
    expect(
      evaluateOutboundConsent({ messageClass: "PROMOTIONAL", records: [] }).allowed,
    ).toBe(false);
    expect(
      evaluateOutboundConsent({
        messageClass: "PROMOTIONAL",
        records: [marketingGranted],
      }).allowed,
    ).toBe(true);
    expect(
      evaluateOutboundConsent({
        messageClass: "PROMOTIONAL",
        records: [
          marketingGranted,
          { ...marketingGranted, status: "REVOKED", revokedAt: "2026-11-03T00:00:00.000Z" },
        ],
      }).allowed,
    ).toBe(false);
  });

  it("uses consent records inside assertMessageClassAllowed when provided", () => {
    expect(
      assertMessageClassAllowed({
        messageClass: "PROMOTIONAL",
        marketingConsentGranted: null,
        consentRecords: [marketingGranted],
      }).ok,
    ).toBe(true);
  });
});

describe("module composer authorization helpers", () => {
  it("gates Admissions/Academics/Placements compose capabilities", () => {
    expect(
      admissionsComposerCapabilities({
        canSendStudentRecordEmail: true,
        canWriteCustomEmailContent: true,
        canViewStudentCommunicationHistory: true,
      }).canSend,
    ).toBe(true);
    expect(
      academicsComposerCapabilities({ isAcademicStaff: true, isModuleAdmin: false }).canSend,
    ).toBe(true);
    expect(
      academicsComposerCapabilities({ isAcademicStaff: false, isModuleAdmin: false }).canSend,
    ).toBe(false);
    expect(placementsComposerCapabilities({ isPlacementOperator: true }).canAttach).toBe(true);
  });
});

describe("automation integrity", () => {
  it("keeps a single LEAD_CREATED enquiry-ack rule and stable job idempotency", () => {
    const leadCreated = ADMISSION_DEFAULT_AUTOMATION_RULES.filter(
      (rule) => rule.eventType === "LEAD_CREATED",
    );
    expect(leadCreated).toHaveLength(1);
    expect(leadCreated[0]?.recipientType).toBe("LEAD");
    expect(leadCreated[0]?.templateCode).toBe("ENQUIRY_ACKNOWLEDGEMENT");
    const key = communicationJobIdempotencyKey({
      domainEventId: "evt-1",
      ruleId: "rule-1",
      channel: "EMAIL",
      recipientKey: "lead:abc:email",
    });
    expect(key).toBe("evt-1:rule-1:EMAIL:lead:abc:email");
    expect(key).toBe(
      communicationJobIdempotencyKey({
        domainEventId: "evt-1",
        ruleId: "rule-1",
        channel: "EMAIL",
        recipientKey: "lead:abc:email",
      }),
    );
  });

  it("wires Academics/Placements native launchers and keeps Auth invites separate", () => {
    const studentPage = read("src/app/(protected)/academics/admin/students/[id]/page.tsx");
    const company = read("src/components/placement/company-profile.tsx");
    const provision = read("src/server/services/user-provisioning/provision.ts");
    expect(studentPage).toContain("AcademicStudentEmailButton");
    expect(company).toContain("PlacementCompanyEmailButton");
    expect(provision).not.toMatch(/admission_communication_jobs/);
    expect(attachmentMayBeDispatched("CLEAN")).toBe(true);
    expect(attachmentMayBeDispatched("PENDING")).toBe(false);
    expect(attachmentMayBeDispatched("QUARANTINED")).toBe(false);
    expect(isManualEmailAttachmentsEnabled(undefined)).toBe(false);
    expect(isManualEmailAttachmentsEnabled("")).toBe(false);
    expect(isManualEmailAttachmentsEnabled("false")).toBe(false);
    expect(isManualEmailAttachmentsEnabled("true")).toBe(true);
  });
});
