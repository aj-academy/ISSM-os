"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import { WeekCalendarGrid } from "@/components/timetable/week-calendar-grid";
import { Button } from "@/components/ui/button";
import { formatDisplayDate } from "@/lib/datetime/display-format";
import {
  buildCivilMonthMatrix,
  defaultCivilWeekStart,
  isCivilDate,
  isoWeekdayFromCivilDate,
  mondayOfCivilWeek,
  monthStartCivilDate,
} from "@/lib/timetable/day-of-week";
import type { EffectiveOccurrence, IsoWeekday } from "@/types/timetable";

const MONTH_OPTIONS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export function MyTimetableCalendar({
  week,
  weekStart,
  selectedDate: initialSelectedDate = "",
  basePath,
  showFaculty,
  allowAttendance = false,
}: {
  week: EffectiveOccurrence[];
  weekStart: string | null;
  selectedDate?: string;
  basePath: string;
  showFaculty: boolean;
  allowAttendance?: boolean;
}) {
  const router = useRouter();
  const [view, setView] = useState<"week" | "calendar">("week");
  const [selectedDate, setSelectedDate] = useState<string>(
    isCivilDate(initialSelectedDate) ? initialSelectedDate : "",
  );
  const [calendarAnchor, setCalendarAnchor] = useState<string>(
    isCivilDate(initialSelectedDate)
      ? initialSelectedDate
      : (weekStart ?? defaultCivilWeekStart()),
  );
  const [detail, setDetail] = useState<EffectiveOccurrence | null>(null);

  const visibleOccurrences = useMemo(() => {
    if (!isCivilDate(selectedDate)) return week;
    return week.filter((row) => row.date === selectedDate);
  }, [selectedDate, week]);

  const month = useMemo(
    () => buildCivilMonthMatrix(calendarAnchor || weekStart || defaultCivilWeekStart()),
    [calendarAnchor, weekStart],
  );
  const monthByDate = useMemo(() => {
    const map = new Map<string, EffectiveOccurrence[]>();
    for (const row of week) {
      const list = map.get(row.date) ?? [];
      list.push(row);
      map.set(row.date, list);
    }
    return map;
  }, [week]);

  const calendarYearOptions = useMemo(() => {
    const baseYear = month.year;
    return [baseYear - 2, baseYear - 1, baseYear, baseYear + 1, baseYear + 2];
  }, [month.year]);

  function navigateDate(nextDate: string, nextWeek?: string) {
    const params = new URLSearchParams();
    const targetWeek = nextWeek ?? (isCivilDate(nextDate) ? mondayOfCivilWeek(nextDate) : weekStart);
    if (targetWeek) params.set("week", targetWeek);
    if (isCivilDate(nextDate)) params.set("date", nextDate);
    router.push(`${basePath}?${params.toString()}`);
  }

  function handleDateSelect(nextDate: string, nextView: "week" | "calendar" = view) {
    if (!isCivilDate(nextDate)) {
      setSelectedDate("");
      navigateDate("", weekStart ?? undefined);
      return;
    }
    setSelectedDate(nextDate);
    setCalendarAnchor(nextDate);
    setView(nextView);
    navigateDate(nextDate);
  }

  const selectedWeekday = isCivilDate(selectedDate)
    ? isoWeekdayFromCivilDate(selectedDate)
    : null;
  const visibleDays: IsoWeekday[] =
    selectedWeekday && selectedWeekday >= 1 && selectedWeekday <= 6
      ? [selectedWeekday]
      : [1, 2, 3, 4, 5, 6];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="flex flex-wrap items-end gap-2">
          <label className="space-y-1 text-[12px] font-medium text-[var(--issm-muted)]">
            <span className="block">Select date</span>
            <input
              type="date"
              aria-label="Select date"
              value={selectedDate || weekStart || ""}
              onChange={(event) => handleDateSelect(event.target.value)}
              className="h-9 rounded-md border border-input bg-white px-3 text-[13px] text-[var(--issm-ink)]"
            />
          </label>
          {isCivilDate(selectedDate) ? (
            <Button
              type="button"
              size="compact"
              variant="outline"
              onClick={() => {
                setSelectedDate("");
                navigateDate("", weekStart ?? undefined);
              }}
            >
              Show full week
            </Button>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-1" role="toolbar" aria-label="Timetable view">
          <Button
            type="button"
            size="compact"
            variant={view === "week" ? "default" : "outline"}
            aria-pressed={view === "week"}
            onClick={() => setView("week")}
          >
            Week
          </Button>
          <Button
            type="button"
            size="compact"
            variant={view === "calendar" ? "default" : "outline"}
            aria-pressed={view === "calendar"}
            onClick={() => setView("calendar")}
          >
            Calendar
          </Button>
        </div>
      </div>

      {view === "calendar" ? (
        <div className="issm-timetable-scroll space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[14px] font-semibold text-[var(--issm-ink)]">{month.label}</p>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Calendar month"
                value={String(month.monthIndex)}
                onChange={(event) => {
                  const nextAnchor = monthStartCivilDate(month.year, Number(event.target.value));
                  setCalendarAnchor(nextAnchor);
                  setSelectedDate("");
                  navigateDate("", mondayOfCivilWeek(nextAnchor));
                }}
                className="h-9 rounded-md border border-input bg-white px-2.5 text-[13px]"
              >
                {MONTH_OPTIONS.map((label, idx) => (
                  <option key={label} value={String(idx)}>
                    {label}
                  </option>
                ))}
              </select>
              <select
                aria-label="Calendar year"
                value={String(month.year)}
                onChange={(event) => {
                  const nextAnchor = monthStartCivilDate(Number(event.target.value), month.monthIndex);
                  setCalendarAnchor(nextAnchor);
                  setSelectedDate("");
                  navigateDate("", mondayOfCivilWeek(nextAnchor));
                }}
                className="h-9 rounded-md border border-input bg-white px-2.5 text-[13px]"
              >
                {calendarYearOptions.map((y) => (
                  <option key={y} value={String(y)}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-[var(--issm-muted)]">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((label) => (
              <div key={label}>{label}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {month.weeks.flat().map((cell) => {
              const classes = monthByDate.get(cell.date) ?? [];
              const isSelected = selectedDate === cell.date;
              return (
                <button
                  key={cell.date}
                  type="button"
                  className={`min-h-[72px] rounded-md border p-1.5 text-left ${
                    isSelected
                      ? "border-[var(--issm-brand)] bg-[#fff5f7]"
                      : cell.inMonth
                        ? "border-[var(--issm-line)] bg-white"
                        : "border-[var(--issm-line)] bg-[#f7f8fb] text-[var(--issm-muted)]"
                  }`}
                  onClick={() => handleDateSelect(cell.date, "calendar")}
                >
                  <p className="text-[12px] font-semibold">{Number(cell.date.slice(8, 10))}</p>
                  <p className="text-[11px] text-[var(--issm-muted)]">
                    {classes.length} {classes.length === 1 ? "class" : "classes"}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {view === "week" || isCivilDate(selectedDate) ? (
        <div className="space-y-2">
          {isCivilDate(selectedDate) ? (
            <p className="text-[13px] font-semibold text-[var(--issm-ink)]">
              Classes on {formatDisplayDate(selectedDate)}
            </p>
          ) : null}
          <WeekCalendarGrid
            occurrences={visibleOccurrences}
            weekStart={weekStart}
            days={visibleDays}
            showFaculty={showFaculty}
            onClassClick={setDetail}
          />
        </div>
      ) : null}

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
            {showFaculty ? (
              <p>
                <span className="text-[var(--issm-muted)]">Faculty</span>
                <br />
                {detail.facultyName}
              </p>
            ) : (
              <p className="sm:col-span-2">
                <span className="text-[var(--issm-muted)]">Class</span>
                <br />
                {detail.batchName} | {detail.semesterName} | {detail.sectionName}
                {detail.campusName ? (
                  <>
                    <br />
                    {detail.campusName}
                  </>
                ) : null}
              </p>
            )}
            <p>
              <span className="text-[var(--issm-muted)]">Date</span>
              <br />
              {formatDisplayDate(detail.date)}
            </p>
            <p>
              <span className="text-[var(--issm-muted)]">Time</span>
              <br />
              {detail.startTime.slice(0, 5)}–{detail.endTime.slice(0, 5)}
            </p>
            <p>
              <span className="text-[var(--issm-muted)]">Publication</span>
              <br />
              {detail.publicationStatus === "DRAFT" ? "Draft (not visible to students)" : "Published"}
            </p>
            <p>
              <span className="text-[var(--issm-muted)]">Occurrence</span>
              <br />
              {detail.status}
            </p>
            {detail.room ? (
              <p>
                <span className="text-[var(--issm-muted)]">Room</span>
                <br />
                {detail.room}
              </p>
            ) : null}
          </div>
        </AcademicDialog>
      ) : null}
    </div>
  );
}
