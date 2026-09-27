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
const leadDetail = read("src/components/admissions/lead-detail.tsx");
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
    expect(workspace).toContain("Awaiting first contact");
    expect(workspace).toContain("No leads awaiting first contact");
    expect(workspace).toContain("No work due today");
    expect(workspace).toContain("No overdue items");
    expect(workspace).toContain("Nothing upcoming");
    expect(workspace).toContain("No completed items");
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
    expect(page).toContain("sidebarCurrent={workSidebar}");
  });

  it("redirects the legacy activities route to the work queue", () => {
    expect(activitiesPage).toContain('redirect("/admissions/work")');
  });

  it("replaces Follow-ups/Activities nav links with a single My Work entry", () => {
    expect(nav).toContain('href: "/admissions/work"');
    expect(nav).toContain('label: "My Work"');
    expect(nav).not.toContain('key: "follow-ups"');
    expect(nav).not.toContain('key: "activities"');
    expect(nav).not.toContain('href: "/admissions/activities"');
  });

  it("removes the CRM Operations placeholder from lead detail and shows real calls", () => {
    expect(leadDetail).not.toContain("Coming in CRM Operations Phase");
    expect(leadDetail).toContain("Log call");
    expect(leadDetail).toContain("Schedule follow-up");
    expect(leadDetail).toContain("Create task");
  });

  it("merges assignment, follow-up, call and task events into one lead timeline", () => {
    expect(leadDetail).toContain("timelineItems");
    expect(leadDetail).toContain("assignmentEvents.map");
    expect(leadDetail).toContain("followups.map");
    expect(leadDetail).toContain("calls.map");
    expect(leadDetail).toContain("tasks.map");
  });

  it("links command center metrics to the work queue and exposes task/callback counts", () => {
    expect(commandCenter).toContain("/admissions/work");
    expect(commandCenter).toContain("Open Tasks");
    expect(commandCenter).toContain("Tasks Due Today");
    expect(commandCenter).toContain("Callbacks Due");
    expect(commandCenterService).toContain("openTasks");
    expect(commandCenterService).toContain("tasksDueToday");
    expect(commandCenterService).toContain("callbacksDue");
  });
});
