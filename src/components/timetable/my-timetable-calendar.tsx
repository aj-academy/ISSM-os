"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import { WeekCalendarGrid } from "@/components/timetable/week-calendar-grid";
import { Button } from "@/components/ui/button";
import type { EffectiveOccurrence, IsoWeekday } from "@/types/timetable";

function shiftWeek(weekStart: string | null, days: number) {
  const base = weekStart ? new Date(`${weekStart}T00:00:00`) : new Date();
  if (!weekStart) {
    const day = base.getDay();
    const mondayOffset = day === 0 ? -6 : 1 - day;
    base.setDate(base.getDate() + mondayOffset);
  }
  base.setDate(base.getDate() + days);
  return base.toISOString().slice(0, 10);
}

export function MyTimetableCalendar({
  week,
  weekStart,
  basePath,
  showFaculty,
  allowAttendance = false,
}: {
  week: EffectiveOccurrence[];
  weekStart: string | null;
  basePath: string;
  showFaculty: boolean;
  allowAttendance?: boolean;
}) {
  const router = useRouter();
  const [view, setView] = useState<"week" | "day">("week");
  const [selectedDay, setSelectedDay] = useState<IsoWeekday>(() => {
    const js = new Date().getDay();
    return (js === 0 ? 7 : js) as IsoWeekday;
  });
  const [detail, setDetail] = useState<EffectiveOccurrence | null>(null);

  const dayFiltered = useMemo(() => {
    if (view !== "day") return week;
    return week.filter((row) => {
      const d = new Date(`${row.date}T00:00:00`);
      const js = d.getDay();
      const iso = (js === 0 ? 7 : js) as IsoWeekday;
      return iso === selectedDay;
    });
  }, [selectedDay, view, week]);

  function goWeek(next: string) {
    const params = new URLSearchParams();
    params.set("week", next);
    router.push(`${basePath}?${params.toString()}`);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="compact" variant={view === "week" ? "default" : "outline"} onClick={() => setView("week")}>
          Week
        </Button>
        <Button type="button" size="compact" variant={view === "day" ? "default" : "outline"} onClick={() => setView("day")}>
          Day
        </Button>
        <Button type="button" size="compact" variant="outline" onClick={() => goWeek(shiftWeek(weekStart, -7))}>
          Previous
        </Button>
        <Button type="button" size="compact" variant="outline" onClick={() => goWeek(shiftWeek(null, 0))}>
          Today
        </Button>
        <Button type="button" size="compact" variant="outline" onClick={() => goWeek(shiftWeek(weekStart, 7))}>
          Next
        </Button>
      </div>
      {view === "day" ? (
        <div className="flex flex-wrap gap-1">
          {([1, 2, 3, 4, 5, 6] as IsoWeekday[]).map((day) => (
            <Button
              key={day}
              type="button"
              size="compact"
              variant={selectedDay === day ? "default" : "outline"}
              onClick={() => setSelectedDay(day)}
            >
              {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][day - 1]}
            </Button>
          ))}
        </div>
      ) : null}
      <WeekCalendarGrid
        occurrences={dayFiltered}
        weekStart={weekStart}
        days={view === "day" ? [selectedDay] : [1, 2, 3, 4, 5, 6]}
        showFaculty={showFaculty}
        onClassClick={setDetail}
      />

      {detail ? (
        <AcademicDialog
          title={detail.subjectName}
          size="workspace"
          onClose={() => setDetail(null)}
          footer={
            <>
              <Button type="button" size="compact" variant="outline" onClick={() => setDetail(null)}>
                Close
              </Button>
              {allowAttendance && detail.status !== "CANCELLED" ? (
                <Button
                  type="button"
                  size="compact"
                  asChild
                  title="Open period attendance for this class date"
                  aria-label={`Class Finished / attendance for ${detail.subjectName}`}
                >
                  <Link href={`/academics/faculty/attendance?date=${detail.date}&mode=period`}>
                    Class Finished
                  </Link>
                </Button>
              ) : null}
            </>
          }
        >
          <div className="grid gap-2 text-sm sm:grid-cols-2">
            <p>
              <span className="text-[var(--issm-muted)]">{showFaculty ? "Faculty" : "Section"}</span>
              <br />
              {showFaculty ? detail.facultyName : detail.sectionName}
            </p>
            <p>
              <span className="text-[var(--issm-muted)]">Date</span>
              <br />
              {detail.date}
            </p>
            <p>
              <span className="text-[var(--issm-muted)]">Time</span>
              <br />
              {detail.startTime.slice(0, 5)}–{detail.endTime.slice(0, 5)}
            </p>
            <p>
              <span className="text-[var(--issm-muted)]">Status</span>
              <br />
              {detail.status}
            </p>
          </div>
        </AcademicDialog>
      ) : null}
    </div>
  );
}
