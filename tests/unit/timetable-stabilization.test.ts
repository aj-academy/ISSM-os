import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { formatDisplayDate } from "@/lib/datetime/display-format";
import {
  DEFAULT_INSTITUTION_TIMEZONE,
  addCivilDays,
  buildCivilMonthMatrix,
  isoWeekdayFromCivilDate,
  mondayOfCivilWeek,
} from "@/lib/timetable/day-of-week";
import {
  buildStaffClassHistorySummary,
  classifyStaffClassStatus,
  createStaffClassHistoryRow,
} from "@/lib/timetable/staff-history";
import { parseTimetableContext } from "@/lib/timetable-query";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Timetable IST civil dates & weekday alignment", () => {
  it("uses Asia/Kolkata as default institution timezone", () => {
    expect(DEFAULT_INSTITUTION_TIMEZONE).toBe("Asia/Kolkata");
  });

  it("maps the week containing 2026-12-03 cleanly to Mon 30/11/26 through Sat 05/12/26", () => {
    const monday = mondayOfCivilWeek("2026-12-03");
    expect(monday).toBe("2026-11-30");
    expect(isoWeekdayFromCivilDate(monday)).toBe(1);
    expect(isoWeekdayFromCivilDate("2026-11-29")).toBe(7);

    const formatted = Array.from({ length: 6 }, (_, index) =>
      formatDisplayDate(addCivilDays(monday, index)),
    );
    expect(formatted).toEqual([
      "30/11/26",
      "01/12/26",
      "02/12/26",
      "03/12/26",
      "04/12/26",
      "05/12/26",
    ]);
  });

  it("builds civil month matrix without off-by-one UTC shift", () => {
    const matrix = buildCivilMonthMatrix("2026-12-03");
    expect(matrix.year).toBe(2026);
    expect(matrix.monthIndex).toBe(11);
    expect(matrix.label).toBe("December 2026");
    // Week 1 starts Monday 30 Nov 2026
    expect(matrix.weeks[0]?.[0]).toEqual({ date: "2026-11-30", inMonth: false });
    expect(matrix.weeks[0]?.[1]).toEqual({ date: "2026-12-01", inMonth: true });
    expect(matrix.weeks[0]?.[3]).toEqual({ date: "2026-12-03", inMonth: true });
  });

  it("parses week/calendar view, date, and staffId cleanly", () => {
    expect(parseTimetableContext({ view: "calendar", date: "2026-12-03", staffId: "s1" })).toEqual({
      programmeId: "",
      academicYearId: "",
      sectionId: "",
      staffId: "s1",
      date: "2026-12-03",
      view: "calendar",
    });
    expect(parseTimetableContext({ view: "day" }).view).toBe("week");
    expect(parseTimetableContext({ view: "month" }).view).toBe("calendar");
  });
});

describe("Staff timetable class history & verified completion", () => {
  it("never marks a past scheduled class as conducted without attendance evidence", () => {
    const pastUnverified = classifyStaffClassStatus({
      occurrenceStatus: "SCHEDULED",
      date: "2026-12-01",
      todayCivilDate: "2026-12-03",
      attendance: null,
    });
    expect(pastUnverified.classStatus).toBe("PENDING_UNVERIFIED");
    expect(pastUnverified.classStatusLabel).toBe("Pending (Unverified)");

    const draftAttendanceOnly = classifyStaffClassStatus({
      occurrenceStatus: "SCHEDULED",
      date: "2026-12-01",
      todayCivilDate: "2026-12-03",
      attendance: {
        status: "DRAFT",
        conductStatus: "CONDUCTED",
        conductingStaffName: "Dr. Rao",
      },
    });
    expect(draftAttendanceOnly.classStatus).toBe("PENDING_UNVERIFIED");
  });

  it("marks CONDUCTED only with SUBMITTED/LOCKED CONDUCTED attendance and aggregates workload hours", () => {
    const rows = [
      createStaffClassHistoryRow({
        entryId: "e1",
        assignmentId: "a1",
        date: "2026-12-01",
        startTime: "09:00",
        endTime: "10:00",
        programmeName: "MBA",
        academicYearName: "2026-2028",
        semesterName: "Sem 1",
        sectionName: "A",
        subjectName: "Finance",
        assignedStaffName: "Dr. Rao",
        occurrenceStatus: "SCHEDULED",
        todayCivilDate: "2026-12-03",
        attendance: {
          status: "SUBMITTED",
          conductStatus: "CONDUCTED",
          conductingStaffName: "Dr. Rao",
        },
      }),
      createStaffClassHistoryRow({
        entryId: "e2",
        assignmentId: "a1",
        date: "2026-12-02",
        startTime: "10:00",
        endTime: "11:30",
        programmeName: "MBA",
        academicYearName: "2026-2028",
        semesterName: "Sem 1",
        sectionName: "A",
        subjectName: "Finance",
        assignedStaffName: "Dr. Rao",
        occurrenceStatus: "SCHEDULED",
        todayCivilDate: "2026-12-03",
        attendance: null,
      }),
      createStaffClassHistoryRow({
        entryId: "e3",
        assignmentId: "a1",
        date: "2026-12-03",
        startTime: "14:00",
        endTime: "15:00",
        programmeName: "MBA",
        academicYearName: "2026-2028",
        semesterName: "Sem 1",
        sectionName: "A",
        subjectName: "Finance",
        assignedStaffName: "Dr. Rao",
        occurrenceStatus: "CANCELLED",
        todayCivilDate: "2026-12-03",
        attendance: null,
      }),
    ];

    const result = buildStaffClassHistorySummary({
      staffId: "staff-1",
      staffName: "Dr. Rao",
      rows,
    });
    expect(result.summary.totalScheduled).toBe(2);
    expect(result.summary.classesConducted).toBe(1);
    expect(result.summary.pendingClasses).toBe(1);
    expect(result.summary.cancelledClasses).toBe(1);
    expect(result.summary.totalTeachingHoursLabel).toBe("2.5 hrs");
    expect(result.summary.conductedTeachingHoursLabel).toBe("1 hrs");
    expect(result.rows[0]?.displayDate).toBe("01/12/26");
    expect(result.rows[0]?.dayLabel).toBe("Tuesday");
    expect(result.rows[1]?.classStatusLabel).toBe("Pending (Unverified)");
  });
});

describe("Timetable UI & navigation contracts", () => {
  it("removes Previous, Today, Next, Day, and Month buttons while keeping Week, Calendar, and 4 aligned filters", () => {
    const manager = read("src/components/timetable/manager-workspace.tsx");
    const myCal = read("src/components/timetable/my-timetable-calendar.tsx");

    for (const src of [manager, myCal]) {
      expect(src).not.toMatch(/>\s*Previous\s*</);
      expect(src).not.toMatch(/>\s*Today\s*</);
      expect(src).not.toMatch(/>\s*Next\s*</);
      expect(src).not.toMatch(/>\s*Month\s*</);
      expect(src).not.toContain('setView("day")');
      expect(src).not.toContain('setView("month")');
      expect(src).toContain("Week");
      expect(src).toContain("Calendar");
      expect(src).toContain('type="date"');
    }

    expect(manager).toContain('data-timetable-filters="four-column"');
    expect(manager).toContain("lg:grid-cols-4");
    expect(manager).toContain('aria-label="Programme"');
    expect(manager).toContain('aria-label="Academic Year"');
    expect(manager).toContain('aria-label="Section"');
    expect(manager).toContain('aria-label="Staff"');
  });

  it("formats WeekCalendarGrid headers via addCivilDays and formatDisplayDate (no UTC toISOString shift)", () => {
    const grid = read("src/components/timetable/week-calendar-grid.tsx");
    expect(grid).toContain("addCivilDays(weekStart, day - 1)");
    expect(grid).toContain("formatDisplayDate(");
    expect(grid).not.toContain('new Date(`${weekStart}T00:00:00`)');
  });
});
