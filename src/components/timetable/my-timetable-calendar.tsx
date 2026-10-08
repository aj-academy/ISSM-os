"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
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
}: {
  week: EffectiveOccurrence[];
  weekStart: string | null;
  basePath: string;
  showFaculty: boolean;
}) {
  const router = useRouter();
  const [view, setView] = useState<"week" | "day">("week");
  const [selectedDay, setSelectedDay] = useState<IsoWeekday>(() => {
    const js = new Date().getDay();
    return (js === 0 ? 7 : js) as IsoWeekday;
  });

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
      />
    </div>
  );
}
