"use client";

import { useMemo } from "react";
import { isoWeekdayFromCivilDate } from "@/lib/timetable/day-of-week";
import type { EffectiveOccurrence, IsoWeekday } from "@/types/timetable";
import { ISO_WEEKDAY_LABELS } from "@/types/timetable";

const DAY_ORDER: IsoWeekday[] = [1, 2, 3, 4, 5, 6];
const SLOT_START = 8; // 08:00
const SLOT_END = 17; // 17:00
const PX_PER_HOUR = 72;

function timeToMinutes(value: string) {
  const [h, m] = value.slice(0, 5).split(":").map(Number);
  return h * 60 + m;
}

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

export function WeekCalendarGrid({
  occurrences,
  weekStart,
  onEmptySlot,
  onClassClick,
  showFaculty = true,
}: {
  occurrences: EffectiveOccurrence[];
  weekStart: string | null;
  onEmptySlot?: (input: { date: string; weekday: IsoWeekday; startTime: string }) => void;
  onClassClick?: (occurrence: EffectiveOccurrence) => void;
  showFaculty?: boolean;
}) {
  const hours = useMemo(() => {
    const list: number[] = [];
    for (let hour = SLOT_START; hour < SLOT_END; hour += 1) list.push(hour);
    return list;
  }, []);

  const byWeekday = useMemo(() => {
    const map = new Map<IsoWeekday, EffectiveOccurrence[]>();
    for (const day of DAY_ORDER) map.set(day, []);
    for (const row of occurrences) {
      const weekday = isoWeekdayFromCivilDate(row.date);
      if (!map.has(weekday)) continue;
      map.get(weekday)!.push(row);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.startTime.localeCompare(b.startTime));
    }
    return map;
  }, [occurrences]);

  const datesByWeekday = useMemo(() => {
    const map = new Map<IsoWeekday, string>();
    if (!weekStart) return map;
    const base = new Date(`${weekStart}T00:00:00`);
    for (const day of DAY_ORDER) {
      const date = new Date(base);
      date.setDate(base.getDate() + (day - 1));
      map.set(day, date.toISOString().slice(0, 10));
    }
    return map;
  }, [weekStart]);

  const gridHeight = (SLOT_END - SLOT_START) * PX_PER_HOUR;

  return (
    <div className="overflow-x-auto rounded-md border border-[var(--issm-line)]">
      <div
        className="grid min-w-[900px]"
        style={{ gridTemplateColumns: `72px repeat(${DAY_ORDER.length}, minmax(120px, 1fr))` }}
      >
        <div className="sticky left-0 z-10 border-b border-[var(--issm-line)] bg-[#f7f8fb] px-2 py-2 text-[12px] font-semibold">
          Time
        </div>
        {DAY_ORDER.map((day) => (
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
          {hours.map((hour) => (
            <div
              key={hour}
              className="absolute left-0 right-0 border-t border-[var(--issm-line)] px-2 text-[11px] text-[var(--issm-muted)]"
              style={{ top: (hour - SLOT_START) * PX_PER_HOUR }}
            >
              {String(hour).padStart(2, "0")}:00
            </div>
          ))}
        </div>

        {DAY_ORDER.map((day) => {
          const classes = byWeekday.get(day) ?? [];
          const date = datesByWeekday.get(day);
          return (
            <div
              key={`col-${day}`}
              className="relative border-l border-[var(--issm-line)] bg-white"
              style={{ height: gridHeight }}
              onClick={(event) => {
                if (!onEmptySlot || !date) return;
                const rect = event.currentTarget.getBoundingClientRect();
                const y = event.clientY - rect.top;
                const hour = Math.min(
                  SLOT_END - 1,
                  Math.max(SLOT_START, SLOT_START + Math.floor(y / PX_PER_HOUR)),
                );
                onEmptySlot({
                  date,
                  weekday: day,
                  startTime: `${String(hour).padStart(2, "0")}:00`,
                });
              }}
            >
              {hours.map((hour) => (
                <div
                  key={`${day}-${hour}`}
                  className="absolute left-0 right-0 border-t border-[var(--issm-line)]/70"
                  style={{ top: (hour - SLOT_START) * PX_PER_HOUR, height: PX_PER_HOUR }}
                />
              ))}
              {classes.map((row) => {
                const start = timeToMinutes(row.startTime);
                const end = timeToMinutes(row.endTime);
                const top = ((start - SLOT_START * 60) / 60) * PX_PER_HOUR;
                const height = Math.max(28, ((end - start) / 60) * PX_PER_HOUR - 4);
                const cancelled = row.status === "CANCELLED";
                return (
                  <button
                    key={`${row.entryId}-${row.date}`}
                    type="button"
                    className={`absolute left-1 right-1 overflow-hidden rounded-md border px-2 py-1 text-left text-[11px] shadow-sm ${blockColor(row.subjectName)} ${cancelled ? "opacity-60 line-through" : ""}`}
                    style={{ top, height }}
                    onClick={(event) => {
                      event.stopPropagation();
                      onClassClick?.(row);
                    }}
                  >
                    <p className="font-semibold leading-tight">{row.subjectName}</p>
                    <p className="leading-tight opacity-90">
                      {row.startTime.slice(0, 5)}–{row.endTime.slice(0, 5)}
                    </p>
                    {showFaculty ? (
                      <p className="leading-tight opacity-80">{row.facultyName}</p>
                    ) : (
                      <p className="leading-tight opacity-80">{row.sectionName}</p>
                    )}
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
