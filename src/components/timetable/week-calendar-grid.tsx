"use client";
import { IssmPendingLabel } from "@/components/ux/issm-loader";

import { useMemo } from "react";
import { isoWeekdayFromCivilDate } from "@/lib/timetable/day-of-week";
import {
  DEFAULT_DAY_END_MINUTES,
  DEFAULT_DAY_START_MINUTES,
  PERIOD_MINUTES,
  PX_PER_PERIOD,
  addMinutesToTime,
  displayRangeForOccurrences,
  minutesToTime,
  periodLabels,
  slotStartFromOffset,
  timeToMinutes,
} from "@/lib/timetable/periods";
import type { EffectiveOccurrence, IsoWeekday } from "@/types/timetable";
import { ISO_WEEKDAY_LABELS } from "@/types/timetable";

const DEFAULT_DAYS: IsoWeekday[] = [1, 2, 3, 4, 5, 6];

function blockColor(subjectName: string) {
  const palette = [
    "bg-[#e8eef8] border-[#b8c7e0] text-[#1f2a44]",
    "bg-[#e9f5ef] border-[#b7d7c7] text-[#1f3a2f]",
    "bg-[#f7efe8] border-[#e0c7b0] text-[#3a2a1f]",
    "bg-[#f3eaf7] border-[#d0b8e0] text-[#322044]",
    "bg-[#eef6f7] border-[#b5d5da] text-[#1f3438]",
  ];
  let hash = 0;
  for (let i = 0; i < subjectName.length; i += 1) hash = (hash + subjectName.charCodeAt(i) * (i + 1)) % 997;
  return palette[hash % palette.length];
}

export type CalendarOccurrence = EffectiveOccurrence & {
  /** Client-only pending allocation awaiting Assign Timetable. */
  pending?: boolean;
};

export function WeekCalendarGrid({
  occurrences,
  weekStart,
  days = DEFAULT_DAYS,
  onEmptySlot,
  onClassClick,
  showFaculty = true,
}: {
  occurrences: CalendarOccurrence[];
  weekStart: string | null;
  days?: IsoWeekday[];
  onEmptySlot?: (input: {
    date: string;
    weekday: IsoWeekday;
    startTime: string;
    endTime: string;
  }) => void;
  onClassClick?: (occurrence: CalendarOccurrence) => void;
  showFaculty?: boolean;
}) {
  const range = useMemo(
    () => displayRangeForOccurrences(occurrences, DEFAULT_DAY_START_MINUTES, DEFAULT_DAY_END_MINUTES),
    [occurrences],
  );
  const labels = useMemo(
    () => periodLabels(range.startMinutes, range.endMinutes),
    [range.endMinutes, range.startMinutes],
  );
  const gridHeight = labels.length * PX_PER_PERIOD;

  const byWeekday = useMemo(() => {
    const map = new Map<IsoWeekday, CalendarOccurrence[]>();
    for (const day of days) map.set(day, []);
    for (const row of occurrences) {
      const weekday = isoWeekdayFromCivilDate(row.date);
      if (!map.has(weekday)) continue;
      map.get(weekday)!.push(row);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.startTime.localeCompare(b.startTime));
    }
    return map;
  }, [days, occurrences]);

  const datesByWeekday = useMemo(() => {
    const map = new Map<IsoWeekday, string>();
    if (!weekStart) return map;
    const base = new Date(`${weekStart}T00:00:00`);
    for (const day of DEFAULT_DAYS) {
      const date = new Date(base);
      date.setDate(base.getDate() + (day - 1));
      map.set(day, date.toISOString().slice(0, 10));
    }
    return map;
  }, [weekStart]);

  return (
    <div className="issm-table-scroll issm-timetable-scroll rounded-md border border-[var(--issm-line)]">
      <div
        className={`grid ${days.length > 1 ? "min-w-[720px]" : "min-w-0"}`}
        style={{
          gridTemplateColumns: `72px repeat(${days.length}, minmax(${days.length === 1 ? 0 : 120}px, 1fr))`,
        }}
      >
        <div className="sticky left-0 z-10 border-b border-[var(--issm-line)] bg-[#f7f8fb] px-2 py-2 text-[12px] font-semibold">
          Time
        </div>
        {days.map((day) => (
          <div
            key={day}
            className="border-b border-l border-[var(--issm-line)] bg-[#f7f8fb] px-2 py-2 text-center text-[12px] font-semibold"
          >
            {ISO_WEEKDAY_LABELS[day]}
            {datesByWeekday.get(day) ? (
              <span className="mt-0.5 block text-[11px] font-normal text-[var(--issm-muted)]">
                {datesByWeekday.get(day)}
              </span>
            ) : null}
          </div>
        ))}

        <div className="relative border-r border-[var(--issm-line)] bg-white" style={{ height: gridHeight }}>
          {labels.map((label, index) => (
            <div
              key={label}
              className="absolute left-0 right-0 border-t border-[var(--issm-line)] px-2 text-[11px] text-[var(--issm-muted)]"
              style={{ top: index * PX_PER_PERIOD }}
            >
              {label}
            </div>
          ))}
        </div>

        {days.map((day) => {
          const classes = byWeekday.get(day) ?? [];
          const date = datesByWeekday.get(day);
          return (
            <div
              key={`col-${day}`}
              className={`relative border-l border-[var(--issm-line)] bg-white${onEmptySlot ? " cursor-pointer" : ""}`}
              style={{ height: gridHeight }}
              role={onEmptySlot ? "button" : undefined}
              tabIndex={onEmptySlot ? 0 : undefined}
              aria-label={
                onEmptySlot
                  ? `Empty timetable slot on ${ISO_WEEKDAY_LABELS[day]}. Activate to assign a class.`
                  : undefined
              }
              onClick={(event) => {
                if (!onEmptySlot || !date) return;
                const rect = event.currentTarget.getBoundingClientRect();
                const y = event.clientY - rect.top;
                const startTime = slotStartFromOffset(
                  y,
                  range.startMinutes,
                  range.endMinutes,
                  PX_PER_PERIOD,
                );
                onEmptySlot({
                  date,
                  weekday: day,
                  startTime,
                  endTime: addMinutesToTime(startTime, PERIOD_MINUTES),
                });
              }}
              onKeyDown={(event) => {
                if (!onEmptySlot || !date) return;
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                onEmptySlot({
                  date,
                  weekday: day,
                  startTime: labels[0] ?? "09:00",
                  endTime: addMinutesToTime(labels[0] ?? "09:00", PERIOD_MINUTES),
                });
              }}
            >
              {labels.map((label, index) => (
                <div
                  key={`${day}-${label}`}
                  className="absolute left-0 right-0 border-t border-[var(--issm-line)]/70"
                  style={{ top: index * PX_PER_PERIOD, height: PX_PER_PERIOD }}
                />
              ))}
              {classes.map((row) => {
                const start = timeToMinutes(row.startTime);
                const end = timeToMinutes(row.endTime);
                const top = ((start - range.startMinutes) / PERIOD_MINUTES) * PX_PER_PERIOD;
                const height = Math.max(28, ((end - start) / PERIOD_MINUTES) * PX_PER_PERIOD - 4);
                const cancelled = row.status === "CANCELLED";
                const pending = Boolean(row.pending);
                return (
                  <button
                    key={`${row.entryId}-${row.date}`}
                    type="button"
                    data-pending={pending ? "true" : undefined}
                    className={`absolute left-1 right-1 cursor-pointer overflow-hidden rounded-md border px-2 py-1 text-left text-[11px] shadow-sm ${
                      pending
                        ? "border-amber-400 bg-amber-50 text-amber-950"
                        : blockColor(row.subjectName)
                    } ${cancelled ? "opacity-60 line-through" : ""}`}
                    style={{ top, height }}
                    onClick={(event) => {
                      event.stopPropagation();
                      onClassClick?.(row);
                    }}
                  >
                    <p className="font-semibold leading-tight">{row.subjectName}</p>
                    <p className="leading-tight opacity-90">
                      {row.startTime.slice(0, 5)}–{row.endTime.slice(0, 5)}
                      <IssmPendingLabel pending={pending} label=" · Pending"></IssmPendingLabel>
                    </p>
                    {showFaculty ? (
                      <p className="leading-tight opacity-80">{row.facultyName}</p>
                    ) : (
                      <p className="leading-tight opacity-80">{row.sectionName}</p>
                    )}
                    {row.room ? <p className="leading-tight opacity-70">{row.room}</p> : null}
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
      <p className="border-t border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-1.5 text-[11px] text-[var(--issm-muted)]">
        Periods are {PERIOD_MINUTES} minutes · Display {minutesToTime(range.startMinutes)}–
        {minutesToTime(range.endMinutes)}
      </p>
    </div>
  );
}
