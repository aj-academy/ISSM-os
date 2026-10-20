import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function read(path: string) {
  return readFileSync(path, "utf8");
}

describe("admissions automation UI/UX v2 contracts", () => {
  it("caps automation content width and clarifies status semantics", () => {
    const shell = read("src/components/admissions/automation/automation-shell.tsx");
    expect(shell).toContain("max-w-6xl");
    expect(shell).toContain("SENT = provider accepted");
    expect(shell).toContain("DELIVERED only when delivery evidence exists");
  });

  it("diagnostics guards in-flight jobs and clarifies mailbox receipt", () => {
    const ui = read("src/components/admissions/automation/email-diagnostics-workspace.tsx");
    expect(ui).toContain("Internal QA");
    expect(ui).toContain("max_attempts=1");
    expect(ui).toContain("PENDING or PROCESSING");
    expect(ui).toContain("Prepare another authorized test");
    expect(ui).toContain("not mailbox proof");
    expect(ui).toContain("Copy ID");
    expect(ui).toContain("router.refresh");
  });

  it("overview uses real operational counts and does not invent delivery %", () => {
    const overview = read("src/server/services/admissions/communications/automation-overview.ts");
    expect(overview).toContain("getAutomationOverviewStatus");
    expect(overview).toContain("pendingJobs");
    expect(overview).not.toContain("deliveryRate");
    expect(overview).not.toContain("delivery_percentage");
    const nav = read("src/components/admissions/automation/automation-nav.tsx");
    expect(nav).toContain("Provider accepted — not mailbox proof");
  });

  it("operations hides diagnostic retries in the UI", () => {
    const ops = read("src/components/admissions/automation/operations-workspace.tsx");
    expect(ops).toContain('job.trigger_source === "DIAGNOSTIC"');
    expect(ops).toContain("No retry");
  });

  it("automation pages share AutomationShell", () => {
    for (const page of [
      "src/app/(protected)/admissions/automation/page.tsx",
      "src/app/(protected)/admissions/automation/diagnostics/page.tsx",
      "src/app/(protected)/admissions/automation/rules/page.tsx",
      "src/app/(protected)/admissions/automation/templates/page.tsx",
      "src/app/(protected)/admissions/automation/channels/page.tsx",
      "src/app/(protected)/admissions/automation/operations/page.tsx",
    ]) {
      expect(read(page)).toContain("AutomationShell");
    }
  });
});
