"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import { TimetableCreateForm } from "@/components/timetable/timetable-form";
import { ExceptionForms, PublishArchiveButtons } from "@/components/timetable/timetable-actions";
import { WeekCalendarGrid } from "@/components/timetable/week-calendar-grid";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PERIOD_MINUTES, addMinutesToTime } from "@/lib/timetable/periods";
import { loadTimetableHistoryAction } from "@/server/actions/timetable-history";
import type { EffectiveOccurrence, TimetableEntry, TimetableClassLabel, IsoWeekday } from "@/types/timetable";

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

function monthMatrix(anchor: string) {
  const base = new Date(`${anchor}T00:00:00`);
  const year = base.getFullYear();
  const month = base.getMonth();
  const first = new Date(year, month, 1);
  const startOffset = (first.getDay() + 6) % 7; // Monday-first
  const start = new Date(first);
  start.setDate(first.getDate() - startOffset);
  const weeks: Array<Array<{ date: string; inMonth: boolean }>> = [];
  for (let w = 0; w < 6; w += 1) {
    const row: Array<{ date: string; inMonth: boolean }> = [];
    for (let d = 0; d < 7; d += 1) {
      const cell = new Date(start);
      cell.setDate(start.getDate() + w * 7 + d);
      row.push({
        date: cell.toISOString().slice(0, 10),
        inMonth: cell.getMonth() === month,
      });
    }
    weeks.push(row);
  }
  return { year, month, weeks, label: base.toLocaleString(undefined, { month: "long", year: "numeric" }) };
}

export function TimetableManagerWorkspace({
  items,
  assignments,
  week,
  weekStart,
  programmes = [],
  semesters = [],
  sections = [],
  academicYears = [],
}: {
  items: Array<TimetableEntry & { label?: TimetableClassLabel }>;
  assignments: Array<{
    id: string;
    label: string;
    programmeId: string;
    batchId: string;
    semesterId: string;
    sectionId: string;
  }>;
  week: EffectiveOccurrence[];
  weekStart: string | null;
  programmes?: Array<{ id: string; label: string }>;
  semesters?: Array<{ id: string; label: string; programmeId?: string }>;
  sections?: Array<{
    id: string;
    label: string;
    batchId?: string;
    semesterId?: string;
    academicYearId?: string | null;
    programmeId?: string;
  }>;
  academicYears?: Array<{ id: string; label: string }>;
}) {
  const router = useRouter();
  const [programmeId, setProgrammeId] = useState("");
  const [academicYearId, setAcademicYearId] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [view, setView] = useState<"week" | "day" | "month">("week");
  const [selectedDay, setSelectedDay] = useState<IsoWeekday>(1);
  const [addOpen, setAddOpen] = useState(false);
  const [slotPrefill, setSlotPrefill] = useState<{
    weekday: IsoWeekday;
    startTime: string;
    endTime: string;
    date?: string;
  } | null>(null);
  const [detail, setDetail] = useState<EffectiveOccurrence | null>(null);
  const [lifecycleOpen, setLifecycleOpen] = useState<"reschedule" | "cancel" | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyItems, setHistoryItems] = useState<
    Array<{ id: string; summary: string; actorLabel: string; at: string }>
  >([]);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const yearOptions = useMemo(() => {
    if (!programmeId) return academicYears;
    const yearIds = new Set(
      sections
        .filter((row) => {
          const assignment = assignments.find((a) => a.sectionId === row.id);
          return assignment?.programmeId === programmeId;
        })
        .map((row) => row.academicYearId)
        .filter(Boolean) as string[],
    );
    const filtered = academicYears.filter((row) => yearIds.has(row.id));
    return filtered.length > 0 ? filtered : academicYears;
  }, [academicYears, assignments, programmeId, sections]);

  const sectionOptions = useMemo(() => {
    let mapped = sections.filter((row) => assignments.some((assignment) => assignment.sectionId === row.id));
    if (programmeId) {
      mapped = mapped.filter((row) => {
        const assignment = assignments.find((a) => a.sectionId === row.id);
        return assignment?.programmeId === programmeId || row.programmeId === programmeId;
      });
    }
    if (academicYearId) {
      mapped = mapped.filter((row) => !row.academicYearId || row.academicYearId === academicYearId);
    }
    return mapped;
  }, [academicYearId, assignments, programmeId, sections]);

  const selectedSection = sectionOptions.find((row) => row.id === sectionId);
  const selectedAssignment = assignments.find((row) => row.sectionId === sectionId);
  const contextParts = [
    programmes.find((row) => row.id === (selectedAssignment?.programmeId ?? programmeId))?.label,
    academicYears.find((row) => row.id === (selectedSection?.academicYearId ?? academicYearId))?.label,
    semesters.find((row) => row.id === selectedAssignment?.semesterId)?.label,
    selectedSection?.label,
  ].filter(Boolean);

  const filteredWeek = useMemo(() => {
    if (!sectionId) return week;
    const sectionName = selectedSection?.label;
    return week.filter((row) => !sectionName || row.sectionName === sectionName);
  }, [sectionId, selectedSection?.label, week]);

  const dayFiltered = useMemo(() => {
    if (view !== "day") return filteredWeek;
    return filteredWeek.filter((row) => {
      const d = new Date(`${row.date}T00:00:00`);
      const js = d.getDay();
      const iso = (js === 0 ? 7 : js) as IsoWeekday;
      return iso === selectedDay;
    });
  }, [filteredWeek, selectedDay, view]);

  const month = useMemo(() => monthMatrix(weekStart ?? new Date().toISOString().slice(0, 10)), [weekStart]);
  const monthByDate = useMemo(() => {
    const map = new Map<string, EffectiveOccurrence[]>();
    for (const row of filteredWeek) {
      const list = map.get(row.date) ?? [];
      list.push(row);
      map.set(row.date, list);
    }
    return map;
  }, [filteredWeek]);

  const summary = useMemo(() => {
    const sectionCount = sectionOptions.length;
    const classCount = filteredWeek.filter((row) => row.status !== "CANCELLED").length;
    const faculty = new Set(filteredWeek.map((row) => row.facultyName).filter(Boolean));
    const subjects = new Set(filteredWeek.map((row) => row.subjectName).filter(Boolean));
    return { sectionCount, classCount, faculty: faculty.size, subjects: subjects.size };
  }, [filteredWeek, sectionOptions.length]);

  function goWeek(next: string) {
    const params = new URLSearchParams();
    params.set("week", next);
    router.push(`/academics/admin/timetable?${params.toString()}`);
  }

  async function openHistory(entryId: string) {
    setHistoryOpen(true);
    setHistoryError(null);
    setHistoryItems([]);
    const result = await loadTimetableHistoryAction(entryId);
    if (!result.ok) {
      setHistoryError(result.message ?? "History unavailable.");
      return;
    }
    setHistoryItems(result.items ?? []);
  }

  const detailEntry = detail ? items.find((row) => row.id === detail.entryId) : null;
  const canEditGrid = Boolean(sectionId);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Timetable</CardTitle>
          <CardDescription>
            Programme → Academic Year → Section. Manage classes on the calendar.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <select
              value={programmeId}
              onChange={(event) => {
                setProgrammeId(event.target.value);
                setAcademicYearId("");
                setSectionId("");
              }}
              className="h-[34px] rounded-md border border-input px-3 text-[13px]"
            >
              <option value="">Programme</option>
              {programmes.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.label}
                </option>
              ))}
            </select>
            <select
              value={academicYearId}
              onChange={(event) => {
                setAcademicYearId(event.target.value);
                setSectionId("");
              }}
              className="h-[34px] rounded-md border border-input px-3 text-[13px]"
            >
              <option value="">Academic Year</option>
              {yearOptions.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.label}
                </option>
              ))}
            </select>
            <select
              value={sectionId}
              onChange={(event) => setSectionId(event.target.value)}
              className="h-[34px] rounded-md border border-input px-3 text-[13px]"
            >
              <option value="">Section</option>
              {sectionOptions.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.label}
                </option>
              ))}
            </select>
            <div className="flex gap-1">
              {(["day", "week", "month"] as const).map((mode) => (
                <Button
                  key={mode}
                  type="button"
                  size="compact"
                  variant={view === mode ? "default" : "outline"}
                  onClick={() => setView(mode)}
                >
                  {mode[0]!.toUpperCase() + mode.slice(1)}
                </Button>
              ))}
            </div>
            <div className="flex gap-1">
              <Button
                type="button"
                size="compact"
                variant="outline"
                onClick={() => goWeek(shiftWeek(weekStart, view === "month" ? -28 : -7))}
              >
                Previous
              </Button>
              <Button type="button" size="compact" variant="outline" onClick={() => goWeek(shiftWeek(null, 0))}>
                Today
              </Button>
              <Button
                type="button"
                size="compact"
                variant="outline"
                onClick={() => goWeek(shiftWeek(weekStart, view === "month" ? 28 : 7))}
              >
                Next
              </Button>
            </div>
          </div>

          {contextParts.length > 0 ? (
            <p className="text-[13px] text-[var(--issm-muted)]">{contextParts.join(" · ")}</p>
          ) : (
            <p className="text-[13px] text-[var(--issm-muted)]">
              Select a Section to edit the weekly calendar. Programme and Academic Year filters narrow options.
            </p>
          )}

          {!sectionId ? (
            <div className="grid gap-3 sm:grid-cols-4">
              {[
                { label: "Sections", value: summary.sectionCount },
                { label: "Scheduled classes", value: summary.classCount },
                { label: "Faculty", value: summary.faculty },
                { label: "Subjects", value: summary.subjects },
              ].map((card) => (
                <div key={card.label} className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-3">
                  <p className="text-[12px] text-[var(--issm-muted)]">{card.label}</p>
                  <p className="mt-1 text-[20px] font-semibold text-[var(--issm-ink)]">{card.value}</p>
                </div>
              ))}
              <p className="sm:col-span-4 text-[13px] text-[var(--issm-muted)]">
                Choose one Section to open the editable calendar. Multi-section editing is not mixed into a single grid.
              </p>
            </div>
          ) : null}

          {sectionId && view === "day" ? (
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

          {sectionId && view === "month" ? (
            <div className="space-y-2">
              <p className="text-[14px] font-semibold">{month.label}</p>
              <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-[var(--issm-muted)]">
                {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((label) => (
                  <div key={label}>{label}</div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1">
                {month.weeks.flat().map((cell) => {
                  const classes = monthByDate.get(cell.date) ?? [];
                  const visible = classes.slice(0, 2);
                  return (
                    <button
                      key={cell.date}
                      type="button"
                      className={`min-h-[88px] rounded-md border border-[var(--issm-line)] p-1.5 text-left ${
                        cell.inMonth ? "bg-white" : "bg-[#f7f8fb] text-[var(--issm-muted)]"
                      }`}
                      onClick={() => {
                        const d = new Date(`${cell.date}T00:00:00`);
                        const js = d.getDay();
                        setSelectedDay((js === 0 ? 7 : js) as IsoWeekday);
                        setView("day");
                        goWeek(shiftWeek(cell.date, -((js + 6) % 7)));
                      }}
                    >
                      <p className="text-[12px] font-semibold">{Number(cell.date.slice(8, 10))}</p>
                      <p className="text-[11px] text-[var(--issm-muted)]">{classes.length} classes</p>
                      {visible.map((row) => (
                        <p key={`${row.entryId}-${row.startTime}`} className="truncate text-[10px]">
                          {row.startTime.slice(0, 5)} {row.subjectName}
                        </p>
                      ))}
                      {classes.length > 2 ? (
                        <p className="text-[10px] text-[var(--issm-muted)]">+{classes.length - 2} more</p>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {sectionId && view !== "month" ? (
            <WeekCalendarGrid
              occurrences={dayFiltered}
              weekStart={weekStart}
              days={view === "day" ? [selectedDay] : [1, 2, 3, 4, 5, 6]}
              onEmptySlot={({ weekday, startTime, endTime, date }) => {
                if (!canEditGrid) return;
                setSlotPrefill({ weekday, startTime, endTime, date });
                setAddOpen(true);
              }}
              onClassClick={setDetail}
            />
          ) : null}
        </CardContent>
      </Card>

      {addOpen ? (
        <AcademicDialog title="Add class" size="workspace" onClose={() => setAddOpen(false)}>
          <TimetableCreateForm
            assignments={assignments}
            programmes={programmes}
            semesters={semesters}
            sections={sections}
            academicYears={academicYears}
            initialAcademicYearId={academicYearId || undefined}
            initialSectionId={sectionId || undefined}
            initialWeekday={slotPrefill?.weekday}
            initialStartTime={slotPrefill?.startTime}
            initialEndTime={slotPrefill?.endTime ?? (slotPrefill?.startTime ? addMinutesToTime(slotPrefill.startTime, PERIOD_MINUTES) : undefined)}
            compactContext
            onCreated={() => {
              setAddOpen(false);
              router.refresh();
            }}
          />
        </AcademicDialog>
      ) : null}

      {detail ? (
        <AcademicDialog
          title={detail.subjectName}
          size="workspace"
          onClose={() => {
            setDetail(null);
            setLifecycleOpen(null);
          }}
          footer={
            <>
              <Button
                type="button"
                size="compact"
                variant="outline"
                onClick={() => {
                  setDetail(null);
                  setLifecycleOpen(null);
                }}
              >
                Close
              </Button>
              <Button type="button" size="compact" variant="outline" onClick={() => void openHistory(detail.entryId)}>
                History
              </Button>
              {detail.status !== "CANCELLED" ? (
                <>
                  <Button type="button" size="compact" variant="outline" onClick={() => setLifecycleOpen("reschedule")}>
                    Reschedule
                  </Button>
                  <Button type="button" size="compact" variant="outline" onClick={() => setLifecycleOpen("cancel")}>
                    Cancel class
                  </Button>
                </>
              ) : null}
            </>
          }
        >
          <div className="space-y-4">
            <div className="grid gap-2 text-sm sm:grid-cols-2">
              <p>
                <span className="text-[var(--issm-muted)]">Faculty</span>
                <br />
                {detail.facultyName}
              </p>
              <p>
                <span className="text-[var(--issm-muted)]">Programme</span>
                <br />
                {detail.programmeName}
              </p>
              <p>
                <span className="text-[var(--issm-muted)]">Academic Year</span>
                <br />
                {academicYears.find((row) => row.id === selectedSection?.academicYearId)?.label ?? "—"}
              </p>
              <p>
                <span className="text-[var(--issm-muted)]">Semester</span>
                <br />
                {detail.semesterName}
              </p>
              <p>
                <span className="text-[var(--issm-muted)]">Section</span>
                <br />
                {detail.sectionName}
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
              {detail.room ? (
                <p>
                  <span className="text-[var(--issm-muted)]">Room</span>
                  <br />
                  {detail.room}
                </p>
              ) : null}
              <p>
                <span className="text-[var(--issm-muted)]">Status</span>
                <br />
                {detail.status}
              </p>
            </div>

            {detailEntry ? (
              <div className="rounded-md border border-[var(--issm-line)] p-3">
                <p className="mb-2 text-[13px] font-semibold">Publish / Archive</p>
                <PublishArchiveButtons
                  id={detailEntry.id}
                  version={detailEntry.version}
                  status={detailEntry.status}
                />
              </div>
            ) : null}

            {lifecycleOpen === "reschedule" || lifecycleOpen === "cancel" ? (
              <div className="rounded-md border border-[var(--issm-line)] p-3">
                <p className="mb-2 text-[13px] font-semibold">
                  {lifecycleOpen === "reschedule" ? "Reschedule" : "Cancel class"}
                </p>
                <ExceptionForms
                  entryId={detail.entryId}
                  mode={lifecycleOpen}
                  defaultDate={detail.date}
                  defaultStart={detail.startTime.slice(0, 5)}
                  defaultEnd={detail.endTime.slice(0, 5)}
                  onDone={() => {
                    setLifecycleOpen(null);
                    setDetail(null);
                    router.refresh();
                  }}
                />
              </div>
            ) : null}
          </div>
        </AcademicDialog>
      ) : null}

      {historyOpen ? (
        <AcademicDialog title="Class history" size="workspace" onClose={() => setHistoryOpen(false)}>
          {historyError ? <p className="text-sm text-destructive">{historyError}</p> : null}
          {!historyError && historyItems.length === 0 ? (
            <p className="text-sm text-muted-foreground">No history entries yet.</p>
          ) : null}
          <ul className="space-y-3">
            {historyItems.map((item) => (
              <li key={item.id} className="border-b border-[var(--issm-line)] pb-3 text-sm">
                <p className="font-medium">{item.summary}</p>
                <p className="text-[12px] text-[var(--issm-muted)]">
                  {new Date(item.at).toLocaleString()} · {item.actorLabel}
                </p>
              </li>
            ))}
          </ul>
        </AcademicDialog>
      ) : null}
    </div>
  );
}
