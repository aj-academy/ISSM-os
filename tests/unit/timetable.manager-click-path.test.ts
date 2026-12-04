import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Timetable manager single-screen calendar path", () => {
  it("keeps a calendar-first Timetable without Assign Periods tab", () => {
    const workspace = read("src/components/timetable/manager-workspace.tsx");
    expect(workspace).toContain('data-timetable-surface="calendar"');
    expect(workspace).toContain("WeekCalendarGrid");
    expect(workspace).toContain("TimetableSlotAssignDialog");
    expect(workspace).toContain('data-action="ASSIGN_TIMETABLE"');
    expect(workspace).toContain("Assign Timetable");
    expect(workspace).toContain("pendingAllocations");
    expect(workspace).not.toContain("Assign periods");
    expect(workspace).not.toContain('surface === "grid"');
    expect(workspace).not.toContain("Open timetable");
    expect(workspace).not.toContain("const [surface, setSurface]");
  });

  it("blank cells stay empty and open the assignment dialog on click", () => {
    const grid = read("src/components/timetable/week-calendar-grid.tsx");
    expect(grid).toContain("onEmptySlot");
    expect(grid).not.toContain("Click to assign");
    expect(grid).not.toMatch(/>\s*Assign\s*</);
    expect(grid).not.toContain("Plus");
    const dialog = read("src/components/timetable/timetable-slot-assign-dialog.tsx");
    expect(dialog).toContain("TIMETABLE_DURATION_OPTIONS");
    expect(dialog).toContain("45");
    expect(dialog).toContain("60");
    expect(dialog).toContain("75");
    expect(dialog).toContain("90");
    expect(dialog).toContain("120");
    expect(dialog).toContain("Add to Timetable");
    expect(dialog).toContain("End time");
  });

  it("duration-aware blocks use start/end height, not duplicate 45-minute cells", () => {
    const grid = read("src/components/timetable/week-calendar-grid.tsx");
    expect(grid).toContain("((end - start) / PERIOD_MINUTES) * PX_PER_PERIOD");
    expect(grid).toContain("data-pending");
  });

  it("batch Assign Timetable uses atomic RPC path and fails closed when RPC is missing", () => {
    const batch = read("src/server/services/timetable/draft-batch.ts");
    expect(batch).toContain('rpc("save_timetable_draft_batch"');
    expect(batch).toContain("isMissingDraftBatchRpcError");
    expect(batch).not.toContain(".insert(rows)");
    expect(batch).toContain("No periods were saved");
    expect(batch).toContain("Nothing was saved");
  });

  it("faculty My Timetable includes own DRAFT and PUBLISHED without auto-publish emails", () => {
    const resolve = read("src/server/services/timetable/resolve.ts");
    expect(resolve).toContain("resolveOwnFacultyWeek");
    expect(resolve).toMatch(
      /resolveOwnFacultyWeek[\s\S]*statuses:\s*\["DRAFT",\s*"PUBLISHED"\]/,
    );
    const workspace = read("src/components/timetable/manager-workspace.tsx");
    expect(workspace).toContain("saveTimetableDraftBatchAction");
    expect(workspace).not.toContain("publishTimetableAction");
  });

  it("removes Academic Scheduling from admin nav and redirects the old route", () => {
    const nav = read("src/lib/navigation/academics-admin-links.ts");
    expect(nav).toContain("/academics/admin/timetable");
    expect(nav).not.toContain("/academics/admin/scheduling");
    const scheduling = read("src/app/(protected)/academics/admin/scheduling/page.tsx");
    expect(scheduling).toContain("redirect");
    expect(scheduling).toContain("/academics/admin/timetable");
  });
});
