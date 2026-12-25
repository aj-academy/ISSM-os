import { describe, expect, it } from "vitest";
import {
  classifyEmailCenterType,
  civilDateInTimeZone,
  emailCenterDeliveryNote,
  resolveEmailCenterRecipient,
  resolveEmailCenterSubject,
} from "@/lib/admissions/email-center/classify";
import {
  emailCenterFiltersToParams,
  parseEmailCenterFilters,
} from "@/lib/admissions/email-center/filters";
import {
  attachTemplateToJob,
  buildTemplateMap,
  EMAIL_CENTER_JOBS_SELECT,
  isFragileEmailCenterJobSelect,
  uniqueTemplateIds,
} from "@/lib/admissions/email-center/job-query";
import { resolveInstitutionDateRange } from "@/lib/admissions/institution-date-range";
import { escapeCsvCell, toCsv } from "@/lib/imports/csv";
import { getAdmissionsNavLinks } from "@/lib/navigation/module-links";
import { deriveAdmissionsChrome } from "@/lib/navigation/admissions-chrome";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(__dirname, "../..");

function read(rel: string) {
  return readFileSync(path.join(root, rel), "utf8");
}

describe("Email Center classification", () => {
  it("classifies known template and trigger combinations", () => {
    expect(classifyEmailCenterType({ template_code: "ENQUIRY_ACKNOWLEDGEMENT" })).toBe(
      "ENQUIRY_ACKNOWLEDGEMENT",
    );
    expect(classifyEmailCenterType({ template_code: "LEAD_ASSIGNED_COUNSELLOR" })).toBe(
      "COUNSELLOR_ASSIGNMENT",
    );
    expect(classifyEmailCenterType({ recipient_type: "ASSIGNED_COUNSELLOR" })).toBe(
      "COUNSELLOR_ASSIGNMENT",
    );
    expect(classifyEmailCenterType({ template_code: "STUDENT_ONBOARDING" })).toBe("STUDENT_ONBOARDING");
    expect(classifyEmailCenterType({ trigger_source: "MANUAL" })).toBe("MANUAL");
    expect(classifyEmailCenterType({ trigger_source: "DIAGNOSTIC" })).toBe("DIAGNOSTIC");
    expect(classifyEmailCenterType({ template_code: "SMTP_LIVE_QA" })).toBe("DIAGNOSTIC");
    expect(classifyEmailCenterType({ template_code: "OFFER_ISSUED" })).toBe("OTHER");
  });

  it("resolves subject and recipient with honest fallbacks", () => {
    expect(resolveEmailCenterSubject({ custom_subject: "Hello" })).toBe("Hello");
    expect(
      resolveEmailCenterSubject({ variable_overrides: { staff_subject: "Staff subject" } }),
    ).toBe("Staff subject");
    expect(resolveEmailCenterSubject({ template_subject: "Template subject" })).toBe("Template subject");
    expect(resolveEmailCenterSubject({})).toBe("Subject not stored");
    expect(resolveEmailCenterRecipient({ recipient_address_redacted: "a***@x.com" })).toBe("a***@x.com");
    expect(resolveEmailCenterRecipient({ recipient_type: "LEAD" })).toBe("LEAD (address not stored)");
    expect(resolveEmailCenterRecipient({})).toBe("Recipient not stored");
  });

  it("does not claim inbox delivery from SMTP acceptance alone", () => {
    expect(
      emailCenterDeliveryNote({ status: "SENT", provider_message_id: "msg-1", delivered_at: null }),
    ).toContain("inbox delivery not independently confirmed");
    expect(
      emailCenterDeliveryNote({
        status: "SENT",
        provider_message_id: "msg-1",
        delivered_at: "2026-11-16T10:00:00.000Z",
      }),
    ).toBe("Inbox delivery recorded");
  });
});

describe("Email Center IST date boundaries", () => {
  it("uses Asia/Kolkata civil day edges for TODAY", () => {
    // 2026-11-16 18:30 UTC is 2026-11-17 00:00 IST
    const now = new Date("2026-11-16T18:30:00.000Z");
    const range = resolveInstitutionDateRange({
      preset: "TODAY",
      timeZone: "Asia/Kolkata",
      now,
    });
    expect(range.fromIso).toBe("2026-11-16T18:30:00.000Z");
    expect(range.toIso).toBe("2026-11-17T18:29:59.999Z");
    expect(civilDateInTimeZone("2026-11-16T18:30:00.000Z", "Asia/Kolkata")).toBe("2026-11-17");
  });

  it("parses filter presets including previous month and custom range", () => {
    const filters = parseEmailCenterFilters({
      tab: "history",
      datePreset: "PREVIOUS_MONTH",
      status: "FAILED",
      emailType: "MANUAL",
      recipient: "issm",
      page: "2",
    });
    expect(filters.tab).toBe("history");
    expect(filters.datePreset).toBe("PREVIOUS_MONTH");
    expect(filters.status).toBe("FAILED");
    expect(filters.emailType).toBe("MANUAL");
    expect(filters.recipientQuery).toBe("issm");
    expect(filters.page).toBe(2);
    const params = emailCenterFiltersToParams(filters);
    expect(params.get("tab")).toBe("history");
    expect(params.get("status")).toBe("FAILED");
  });
});

describe("Email Center Production query regression", () => {
  it("uses star select and rejects fragile template embeds / custom_subject lists", () => {
    expect(EMAIL_CENTER_JOBS_SELECT).toBe("*");
    expect(isFragileEmailCenterJobSelect("*")).toBe(false);
    expect(
      isFragileEmailCenterJobSelect(
        "id, custom_subject, admission_communication_templates ( id, code, name, subject )",
      ),
    ).toBe(true);
    expect(isFragileEmailCenterJobSelect("id, status, custom_subject")).toBe(true);

    const service = read("src/server/services/admissions/communications/email-center.ts");
    expect(service).toContain("EMAIL_CENTER_JOBS_SELECT");
    expect(service).toContain("loadTemplatesForJobs");
    expect(service).not.toMatch(/admission_communication_templates\s*\(/);
    expect(service).not.toContain("JOB_SELECT");
  });

  it("joins templates in memory and keeps honest subject fallbacks", () => {
    const templates = buildTemplateMap([
      { id: "t1", code: "ENQUIRY_ACKNOWLEDGEMENT", name: "Enquiry", subject: "Thanks for enquiring" },
    ]);
    const enriched = attachTemplateToJob(
      {
        id: "j1",
        template_id: "t1",
        variable_overrides: {},
      },
      templates,
    );
    expect(enriched.template_code).toBe("ENQUIRY_ACKNOWLEDGEMENT");
    expect(enriched.template_subject).toBe("Thanks for enquiring");
    expect(uniqueTemplateIds([{ template_id: "t1" }, { template_id: null }, { template_id: "t1" }])).toEqual([
      "t1",
    ]);
    expect(resolveEmailCenterSubject(enriched)).toBe("Thanks for enquiring");
    expect(
      resolveEmailCenterSubject(
        attachTemplateToJob({ id: "j2", template_id: "missing", variable_overrides: {} }, templates),
      ),
    ).toBe("Subject not stored");
  });

  it("page exposes Retry for load failures and keeps lead-ops gate", () => {
    const page = read("src/app/(protected)/admissions/communications/email-campaigns/page.tsx");
    const legacy = read("src/app/(protected)/admissions/email-center/page.tsx");
    expect(page).toContain("Retry");
    expect(page).toContain("canManageLeadOps");
    expect(page).toContain("Unable to load Email Campaigns");
    expect(legacy).toContain("redirectLegacyCommunicationsRoute");
  });

  it("paginates unfiltered history in SQL, merges overview windows, and ships Email Center indexes", () => {
    const service = read("src/server/services/admissions/communications/email-center.ts");
    expect(service).toContain("applyOriginSqlFilter");
    expect(service).toContain("needsInMemoryFilter");
    expect(service).toContain("mergedRange");
    expect(service).toContain('.select(EMAIL_CENTER_JOBS_SELECT, { count: "exact" })');
    const migration = read(
      "supabase/migrations/20261218120000_admissions_email_center_indexes.sql",
    );
    expect(migration).toContain("admission_communication_jobs_email_inst_created_idx");
    expect(migration).toContain("admission_communication_jobs_email_inst_status_sent_idx");
    expect(migration).toContain("admission_communication_jobs_email_inst_status_created_idx");
    expect(migration).toContain("where channel = 'EMAIL'");

    const rlsMigration = read(
      "supabase/migrations/20261218143000_admissions_email_center_rls_initplan.sql",
    );
    expect(rlsMigration).toContain("(select public.current_app_user_institution_id())");
    expect(rlsMigration).toContain("(select public.is_admissions_lead_ops_manager())");
    expect(rlsMigration).toContain("admission_communication_jobs_email_inst_scope_created_idx");
  });
});

describe("Email Center export safety", () => {
  it("escapes CSV formula injection", () => {
    expect(escapeCsvCell("=cmd")).toBe("'=cmd");
    expect(escapeCsvCell("+1")).toBe("'+1");
    expect(escapeCsvCell("-1")).toBe("'-1");
    expect(escapeCsvCell("@sum")).toBe("'@sum");
    const csv = toCsv(["Subject"], [["=HYPERLINK(\"http://evil\")"]]);
    expect(csv).toContain("'=HYPERLINK");
  });

  it("export route reuses Email Center report service and formula-safe cells", () => {
    const route = read("src/app/(protected)/admissions/email-center/export/route.ts");
    expect(route).toContain("getEmailCenterReport");
    expect(route).toContain("safeCell");
    expect(route).toContain("Asia/Kolkata");
    expect(route).toContain('format === "xlsx"');
  });
});

describe("Email Center navigation and authorization surface", () => {
  it("shows Email Center for admin/manager profiles only", () => {
    const counsellor = getAdmissionsNavLinks(false, false, "Counsellor");
    const manager = getAdmissionsNavLinks(false, true, "Admissions Manager");
    const admin = getAdmissionsNavLinks(true, true, "Admissions Admin");
    const auditor = getAdmissionsNavLinks(false, false, "Admissions Auditor");

    expect(counsellor.some((l) => l.key === "email-campaigns")).toBe(false);
    expect(auditor.some((l) => l.key === "email-campaigns")).toBe(false);
    expect(manager.some((l) => l.key === "email-campaigns")).toBe(true);
    expect(admin.some((l) => l.key === "email-campaigns")).toBe(true);
    expect(admin.find((l) => l.key === "email-campaigns")?.href).toBe("/admissions/communications/email-campaigns");
    expect(admin.find((l) => l.key === "email-campaigns")?.icon).toBe("Mail");
    expect(admin.find((l) => l.key === "email-campaigns")?.group).toBe("Communications");
  });

  it("wires chrome and page to lead-ops gate without SMTP/rule changes", () => {
    expect(deriveAdmissionsChrome("/admissions/email-center").sidebarCurrent).toBe("email-campaigns");
    expect(deriveAdmissionsChrome("/admissions/communications/email-campaigns").sidebarCurrent).toBe("email-campaigns");
    const page = read("src/app/(protected)/admissions/communications/email-campaigns/page.tsx");
    expect(page).toContain("canManageLeadOps");
    expect(page).toContain("getEmailCenterOverview");
    expect(page).toContain("getEmailCenterHistory");
    expect(page).toContain("getEmailCenterReport");

    const service = read("src/server/services/admissions/communications/email-center.ts");
    expect(service).toContain("requireAdmissionsLeadOpsManager");
    expect(service).toContain('.eq("channel", "EMAIL")');
    expect(service).toContain('.eq("institution_id", input.institutionId)');
    expect(service).not.toContain("nodemailer");
    expect(service).not.toContain("createAdmissionCommunicationJobQueue");
  });
});
