import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("application detail speed + clean tabs", () => {
  it("syncs tabs with replaceState instead of router.replace", () => {
    const tabs = read("src/components/admissions/ui/tabs.tsx");
    expect(tabs).toContain("history.replaceState");
    expect(tabs).toContain("onTabChange");
    expect(tabs).not.toContain("router.replace");
    expect(tabs).not.toContain("useRouter");
  });

  it("loads a shell journey on the detail page without the full panel fan-out", () => {
    const page = read("src/app/(protected)/admissions/applications/[applicationId]/page.tsx");
    expect(page).toContain("loadApplicationDetailShellJourney");
    expect(page).toContain("deferTabPanels");
    expect(page).toContain("initialBusinessJourney");
    expect(page).not.toContain("getApplicationInterviewPanel");
    expect(page).not.toContain("getApplicationConfirmationPanel");
    expect(page).not.toContain("Promise.allSettled");
  });

  it("exposes a tab client + API for on-demand panel payloads", () => {
    const client = read("src/lib/admissions/application-tab-client.ts");
    expect(client).toContain("fetchApplicationTabClient");
    expect(client).toContain("/api/admissions/applications/");
    expect(client).toContain("/tab");

    const route = read("src/app/api/admissions/applications/[applicationId]/tab/route.ts");
    expect(route).toContain("loadApplicationDetailTab");
    expect(route).toContain("NO_STORE_HEADERS");

    const service = read("src/server/services/admissions/application-detail-tab.ts");
    expect(service).toContain("loadApplicationDetailShellJourney");
    expect(service).toContain("loadBusinessJourneySnapshots");
  });

  it("refetches the active tab after panel mutations when deferred", () => {
    const detail = read("src/components/admissions/application-detail.tsx");
    const modal = read("src/components/admissions/application-complete-modal.tsx");
    expect(detail).toContain("refreshActiveTab");
    expect(detail).toContain("fetchApplicationTabClient");
    expect(detail).toContain("onRefresh={refreshActiveTab}");
    expect(detail).toContain("selectDetailTab");
    expect(detail).toContain("formatDisplayDateTime");
    expect(modal).toContain("AdmissionsField");
  });
});
