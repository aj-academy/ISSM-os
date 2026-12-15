import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const workspace = read("src/components/admissions/crm-work-queue-workspace.tsx");
const page = read("src/app/(protected)/admissions/work/page.tsx");
const activitiesPage = read("src/app/(protected)/admissions/activities/page.tsx");
const nav = read("src/lib/navigation/module-links.ts");
const leadDetail = read("src/components/admissions/lead-crm-workspace.tsx");
const commandCenter = read("src/components/admissions/command-center.tsx");
const commandCenterService = read("src/server/services/admissions/reporting/index.ts");

describe("admissions CRM work queue UI contracts", () => {
  it("renders TODAY/OVERDUE/UPCOMING/COMPLETED buckets with My Work / Team Work scopes", () => {
    expect(workspace).toContain("TODAY");
    expect(workspace).toContain("OVERDUE");
    expect(workspace).toContain("UPCOMING");
    expect(workspace).toContain("COMPLETED");
    expect(workspace).toContain("My Work");
    expect(workspace).toContain("Team Work");
    expect(workspace).toContain("canManageLeadOps");
    expect(workspace).toContain("Awaiting First Contact");
    expect(workspace).toContain("Due Today");
    expect(workspace).toContain("auto-rows-fr");
    expect(workspace).toContain("min-h-[4.75rem]");
    expect(workspace).toContain('grid w-full grid-cols-2 gap-2');
    expect(workspace).toContain("You're clear for today");
    expect(workspace).toContain("No overdue items");
    expect(workspace).toContain("Nothing upcoming");
    expect(workspace).toContain("No completed items");
  });

  it("keeps advanced filters behind a Filters popup with apply/reset draft behavior", () => {
    expect(workspace).toContain("Filter My Work");
    expect(workspace).toContain("AdmissionsModal");
    expect(workspace).toContain("Apply Filters");
    expect(workspace).toContain("Clear All");
    expect(workspace).toContain("Clear Filters");
    expect(workspace).toContain("No work items match these filters.");
    expect(workspace).toContain("Filters (${activeFilterCount})");
    expect(workspace).toContain("openFilters");
    expect(workspace).toContain("applyFilters");
    expect(workspace).toContain("setDraft");
    // Permanent Activity / Counsellor dropdowns must not live on the page chrome.
    expect(workspace).not.toContain('htmlFor="activityType"');
    expect(workspace).not.toContain('htmlFor="counsellorId"');
    expect(workspace).toContain("showTeamCounsellor");
  });

  it("merges follow-ups and tasks into one queue with quick actions", () => {
    expect(workspace).toContain("AdmissionWorkQueueItem");
    expect(workspace).toContain("completeFollowupAction");
    expect(workspace).toContain("completeCrmTaskAction");
    expect(workspace).toContain("cancelFollowupAction");
    expect(workspace).toContain("cancelCrmTaskAction");
  });

  it("wires the /admissions/work route with guarded staff access", () => {
    expect(page).toContain("guardAdmissionsStaffRoute");
    expect(page).toContain("getWorkQueue");
    expect(page).toContain("getWorkQueueCounts");
    expect(page).not.toContain("DashboardShell");
    expect(nav).toContain('key: "work"');
  });

  it("distinguishes load failure, access denied, config, and empty queue states", () => {
    expect(workspace).toContain("AdmissionsErrorState");
    expect(workspace).toContain('title="Unable to load work queue"');
    expect(workspace).toContain('title="Access denied"');
    expect(workspace).toContain('title="Database is not configured"');
    expect(workspace).toContain("onRetry={() => router.refresh()}");
    expect(workspace).toContain("blockQueueBody");
    expect(workspace).toContain("secondaryError");
    expect(workspace).not.toContain('title="Unable to load work queue" description={loadError}');
    expect(page).toContain("accessDenied");
    expect(page).toContain("secondaryError");
    expect(page).toContain("Promise.allSettled");
    expect(page).toContain('error.code === "FORBIDDEN"');
  });

  it("redirects the legacy activities route to the work queue", () => {
    expect(activitiesPage).toContain('redirect("/admissions/work")');
  });

  it("replaces Follow-ups/Activities nav links with Follow-ups / My Work and Calls entries", () => {
    expect(nav).toContain('href: "/admissions/work"');
    expect(nav).toContain('label: "Follow-ups / My Work"');
    expect(nav).toContain('href: "/admissions/calls"');
    expect(nav).toContain('label: "Calls / Activities"');
    expect(nav).not.toContain('key: "follow-ups"');
    expect(nav).not.toContain('key: "activities"');
    expect(nav).not.toContain('href: "/admissions/activities"');
  });

  it("removes the CRM Operations placeholder from lead detail and shows real calls", () => {
    expect(leadDetail).not.toContain("Coming in CRM Operations Phase");
    expect(leadDetail).toContain("Log Call outcome");
    expect(leadDetail).toContain("Schedule follow-up");
    expect(leadDetail).toContain("Create task");
  });

  it("merges assignment, follow-up, call and task events into one lead timeline", () => {
    const timeline = read("src/lib/admissions/lead-activity-timeline.ts");
    expect(leadDetail).toContain("buildLeadActivityEntries");
    expect(timeline).toContain("assignmentEvents.map");
    expect(timeline).toContain("followups");
    expect(timeline).toContain("calls.map");
    expect(timeline).toContain("tasks.map");
  });

  it("links command center metrics to the work queue and exposes task/callback counts", () => {
    expect(commandCenter).toContain("/admissions/work");
    expect(commandCenter).toContain("Open tasks");
    expect(commandCenter).toContain("Calls due today");
    expect(commandCenter).toContain("followUpType=CALL");
    expect(commandCenter).toContain("activityType=TASK&bucket=TODAY");
    expect(commandCenter).toContain("All open / in-progress");
    expect(commandCenterService).toContain("openTasks");
    expect(commandCenterService).toContain("tasksDueToday");
    expect(commandCenterService).toContain("callbacksDue");
  });
});
