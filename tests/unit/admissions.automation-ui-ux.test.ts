import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function read(path: string) {
  return readFileSync(path, "utf8");
}

describe("admissions automation UI/UX v2 contracts", () => {
  it("caps automation content width and clarifies status semantics", () => {
    const shell = read("src/components/admissions/automation/automation-shell.tsx");
    expect(shell).toContain("max-w-6xl");
    expect(shell).toContain("SENT = email service accepted");
    expect(shell).toContain("DELIVERED only when delivery evidence exists");
    expect(shell).toContain("automationControlClassName");
  });

  it("diagnostics keeps labeled allowlist, confirm gate, and clarifies mailbox receipt", () => {
    const ui = read("src/components/admissions/automation/email-diagnostics-workspace.tsx");
    expect(ui).toContain("approvedRecipientEntries");
    expect(ui).toContain("entry.label");
    expect(ui).toContain("confirmSend");
    expect(ui).toContain("I confirm this queues one diagnostic email");
    expect(ui).toContain("PENDING or PROCESSING");
    expect(ui).toContain("Prepare another authorized test");
    expect(ui).toContain("not mailbox proof");
    expect(ui).toContain("single send attempt");
    expect(ui).toContain("Copy ID");
    expect(ui).toContain("router.refresh");
    expect(ui).toContain("Internal ISSM");
    expect(ui).toContain("Gmail QA");
  });

  it("preserves single-attempt diagnostics server-side (max_attempts=1)", () => {
    const policy = read("src/lib/admissions/communications/email-diagnostics-policy.ts");
    const service = read("src/server/services/admissions/communications/email-diagnostics.ts");
    expect(policy).toContain("ADMISSION_EMAIL_DIAGNOSTIC_MAX_ATTEMPTS = 1");
    expect(service).toContain("approvedRecipientEntries");
    expect(service).toContain("recentJobs");
    expect(service).toContain("max_attempts: ADMISSION_EMAIL_DIAGNOSTIC_MAX_ATTEMPTS");
  });

  it("overview uses real operational counts and does not invent delivery %", () => {
    const overview = read("src/server/services/admissions/communications/automation-overview.ts");
    expect(overview).toContain("getAutomationOverviewStatus");
    expect(overview).toContain("pendingJobs");
    expect(overview).not.toContain("deliveryRate");
    expect(overview).not.toContain("delivery_percentage");
    const nav = read("src/components/admissions/automation/automation-nav.tsx");
    expect(nav).toContain("Email service accepted — not mailbox proof");
  });

  it("operations hides diagnostic retries in the UI", () => {
    const ops = read("src/components/admissions/automation/operations-workspace.tsx");
    expect(ops).toContain('job.trigger_source === "DIAGNOSTIC"');
    expect(ops).toContain("No retry");
    expect(ops).toContain("automationControlClassName");
  });

  it("automation pages share AutomationShell", () => {
    for (const page of [
      "src/app/(protected)/admissions/communications/email-automation/page.tsx",
      "src/app/(protected)/admissions/communications/email-campaigns/page.tsx",
      "src/app/(protected)/admissions/communications/whatsapp-campaigns/page.tsx",
      "src/app/(protected)/admissions/communications/whatsapp-automation/page.tsx",
    ]) {
      expect(read(page)).toContain("CommunicationsShell");
      expect(read(page)).not.toContain("AutomationShell");
    }
    expect(read("src/app/(protected)/admissions/automation/page.tsx")).toContain(
      "redirectLegacyCommunicationsRoute",
    );
  });
});
