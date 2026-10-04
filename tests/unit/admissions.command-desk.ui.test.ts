import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("admissions calls / command desk UI contracts", () => {
  it("exposes a dedicated calls route over existing listCalls service", () => {
    const page = read("src/app/(protected)/admissions/calls/page.tsx");
    const workspace = read("src/components/admissions/calls-workspace.tsx");
    const nav = read("src/lib/navigation/module-links.ts");
    expect(page).toContain("guardAdmissionsStaffRoute");
    expect(page).toContain("listCalls");
    expect(page).not.toContain("DashboardShell");
    expect(nav).toContain('key: "calls"');
    expect(nav).toContain('href: "/admissions/calls"');
    expect(workspace).toContain("Calls / Activities");
    expect(workspace).toContain("ADMISSION_LEAD_CALL_OUTCOME_LABELS");
    expect(workspace).not.toMatch(/localStorage|mock call/i);
  });

  it("keeps lead workspace drawer as productivity layer over full detail", () => {
    const drawer = read("src/components/admissions/lead-workspace-drawer.tsx");
    expect(drawer).toContain("Overview");
    expect(drawer).toContain("Journey");
    expect(drawer).toContain("Communication");
    expect(drawer).toContain("Application");
    expect(drawer).toContain("AdmissionsApplicationProgress");
    expect(drawer).toContain("Full details");
    expect(drawer).toContain("Application not started");
    expect(drawer).toContain("Lead → Applicant → Application");
    expect(drawer).toContain("footer=");
    expect(drawer).toContain("Add follow-up");
    expect(drawer).toContain("Log call");
  });
});
