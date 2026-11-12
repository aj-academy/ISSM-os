"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import { TimetableCreateForm, TimetableEditForm } from "@/components/timetable/timetable-form";
import { ExceptionForms, PublishArchiveButtons } from "@/components/timetable/timetable-actions";
import { WeekCalendarGrid } from "@/components/timetable/week-calendar-grid";
import { WeeklyDraftEditor } from "@/components/timetable/weekly-draft-editor";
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
  const startOffset = (first.getDay() + 6) % 7;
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
  return { weeks, label: base.toLocaleString(undefined, { month: "long", year: "numeric" }) };
}

type ViewMode = "day" | "week" | "month";

export function TimetableManagerWorkspace({
  basePath = "/academics/admin/timetable",
  items,
  assignments,
  week,
  weekStart,
  initialProgrammeId = "",
  initialAcademicYearId = "",
  initialSectionId = "",
  initialView = "week",
  loadError,
  programmes = [],
  semesters = [],
  sections = [],
  academicYears = [],
  specializations = [],
  description = "Choose Programme, Academic Year, and Section, then view or schedule classes on the calendar.",
  lockClassContext = false,
  allowBatchPrepare: _allowBatchPrepare = false,
}: {
  basePath?: string;
  items: Array<TimetableEntry & { label?: TimetableClassLabel }>;
  assignments: Array<{
    id: string;
    label: string;
    programmeId: string;
    batchId: string;
    semesterId: string;
    sectionId: string;
    subjectId?: string;
    subjectName?: string;
    facultyProfileId?: string;
    facultyName?: string;
  }>;
  week: EffectiveOccurrence[];
  weekStart: string | null;
  initialProgrammeId?: string;
  initialAcademicYearId?: string;
  initialSectionId?: string;
  initialView?: ViewMode;
  loadError?: string;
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
  description?: string;
  specializations?: Array<{ id: string; label: string; programmeId?: string }>;
  /** When true, Programme / Academic Year / Section are owned by the parent workspace. */
  lockClassContext?: boolean;
  /** Optional week batch editor (save_timetable_draft_batch) without forcing the scheduling wizard. */
  allowBatchPrepare?: boolean;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [pendingNav, startTransition] = useTransition();
  /** Primary path is the clickable weekly assignment grid; calendar is a secondary view. */
  const [surface, setSurface] = useState<"grid" | "calendar">("grid");

  // Draft filters (editable before Apply)
  const [draftProgrammeId, setDraftProgrammeId] = useState(initialProgrammeId);
  const [draftAcademicYearId, setDraftAcademicYearId] = useState(initialAcademicYearId);
  const [draftSectionId, setDraftSectionId] = useState(initialSectionId);

  // Applied context drives calendar data (from URL / server props)
  const appliedSectionId = initialSectionId;
  const appliedProgrammeId = initialProgrammeId;
  const appliedAcademicYearId = initialAcademicYearId;

  const [view, setView] = useState<ViewMode>(initialView);
  const [selectedDay, setSelectedDay] = useState<IsoWeekday>(1);
  const [addOpen, setAddOpen] = useState(false);
  const [slotPrefill, setSlotPrefill] = useState<{
    weekday: IsoWeekday;
    startTime: string;
    endTime: string;
    date?: string;
  } | null>(null);
  const [detail, setDetail] = useState<EffectiveOccurrence | null>(null);
  const [lifecycleOpen, setLifecycleOpen] = useState<"edit" | "reschedule" | "cancel" | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyItems, setHistoryItems] = useState<
    Array<{ id: string; summary: string; actorLabel: string; at: string }>
  >([]);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const yearOptions = useMemo(() => {
    if (!draftProgrammeId) return academicYears;
    const yearIds = new Set(
      sections
        .filter((row) => {
          const assignment = assignments.find((a) => a.sectionId === row.id);
          return (
            assignment?.programmeId === draftProgrammeId || row.programmeId === draftProgrammeId
          );
        })
        .map((row) => row.academicYearId)
        .filter(Boolean) as string[],
    );
    const filtered = academicYears.filter((row) => yearIds.has(row.id));
    return filtered.length > 0 ? filtered : academicYears;
  }, [academicYears, assignments, draftProgrammeId, sections]);

  const sectionOptions = useMemo(() => {
    // Show all sections in the selected programme/year — do not require prior teaching
    // assignments or the cascade becomes empty and period clicks never enable.
    let mapped = [...sections];
    if (draftProgrammeId) {
      mapped = mapped.filter((row) => {
        const assignment = assignments.find((a) => a.sectionId === row.id);
        return assignment?.programmeId === draftProgrammeId || row.programmeId === draftProgrammeId;
      });
    }
    if (draftAcademicYearId) {
      mapped = mapped.filter(
        (row) => !row.academicYearId || row.academicYearId === draftAcademicYearId,
      );
    }
    return mapped;
  }, [assignments, draftAcademicYearId, draftProgrammeId, sections]);

  const sectionAssignmentCount = useMemo(
    () => assignments.filter((row) => row.sectionId === (appliedSectionId || draftSectionId)).length,
    [assignments, appliedSectionId, draftSectionId],
  );

  const appliedSection = sections.find((row) => row.id === appliedSectionId);
  const appliedAssignment = assignments.find((row) => row.sectionId === appliedSectionId);
  const specializationLabel = specializations.find(
    (row) => row.programmeId === (appliedAssignment?.programmeId ?? appliedProgrammeId),
  )?.label;

  const contextParts = appliedSectionId
    ? [
        programmes.find((row) => row.id === (appliedAssignment?.programmeId ?? appliedProgrammeId))
          ?.label,
        academicYears.find(
          (row) => row.id === (appliedSection?.academicYearId ?? appliedAcademicYearId),
        )?.label,
        semesters.find((row) => row.id === appliedAssignment?.semesterId)?.label,
        appliedSection?.label,
        specializationLabel,
      ].filter(Boolean)
    : [];

  const dayFiltered = useMemo(() => {
    if (view !== "day") return week;
    return week.filter((row) => {
      const d = new Date(`${row.date}T00:00:00`);
      const js = d.getDay();
      const iso = (js === 0 ? 7 : js) as IsoWeekday;
      return iso === selectedDay;
    });
  }, [selectedDay, view, week]);

  const month = useMemo(
    () => monthMatrix(weekStart ?? new Date().toISOString().slice(0, 10)),
    [weekStart],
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

  function buildHref(next: {
    week?: string | null;
    programmeId?: string;
    academicYearId?: string;
    sectionId?: string;
    view?: ViewMode;
  }) {
    // Preserve scheduling workspace params (step/batch/semester) when embedded.
    const params = new URLSearchParams(searchParams.toString());
    const weekValue = next.week ?? weekStart;
    if (weekValue) params.set("week", weekValue);
    else params.delete("week");
    const programme = next.programmeId ?? appliedProgrammeId;
    const academicYear = next.academicYearId ?? appliedAcademicYearId;
    const section = next.sectionId ?? appliedSectionId;
    const nextView = next.view ?? view;
    if (programme) params.set("programmeId", programme);
    else params.delete("programmeId");
    if (academicYear) params.set("academicYearId", academicYear);
    else params.delete("academicYearId");
    if (section) params.set("sectionId", section);
    else params.delete("sectionId");
    if (nextView && nextView !== "week") params.set("view", nextView);
    else params.delete("view");
    const qs = params.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  }

  function navigate(href: string) {
    startTransition(() => {
      router.push(href);
    });
  }

  function softRefresh() {
    startTransition(() => {
      router.refresh();
    });
  }

  function applyContext() {
    if (!draftSectionId) return;
    navigate(
      buildHref({
        programmeId: draftProgrammeId,
        academicYearId: draftAcademicYearId,
        sectionId: draftSectionId,
        week: weekStart,
        view,
      }),
    );
  }

  function clearContext() {
    setDraftProgrammeId("");
    setDraftAcademicYearId("");
    setDraftSectionId("");
    navigate(buildHref({ programmeId: "", academicYearId: "", sectionId: "", week: weekStart, view }));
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
  const contextActive = Boolean(appliedSectionId);
  const emptyMessage = !contextActive
    ? "Select an academic context to view or create the timetable."
    : week.length === 0
      ? "No classes scheduled for this section yet. Click an empty time slot to create one."
      : null;

  return (
    <div
      className="min-w-0 max-w-full space-y-4"
      data-timetable-context={lockClassContext ? "locked" : "standalone"}
    >
      <Card className="min-w-0 overflow-hidden">
        <CardHeader className={lockClassContext ? "space-y-1 p-4 pb-2" : undefined}>
          <CardTitle className={lockClassContext ? "text-[16px]" : undefined}>Timetable</CardTitle>
          <CardDescription>{description}</CardDescription>
          {lockClassContext ? (
            <p className="text-[12px] text-[var(--issm-muted)]">
              Place several periods on the weekly grid, validate them, then save the draft together. A conflict saves nothing. Published classes are not replaced.
            </p>
          ) : null}
        </CardHeader>
        <CardContent className={lockClassContext ? "space-y-3 p-4 pt-0" : "space-y-4"}>
          <div className="issm-stack">
            {lockClassContext ? null : (
              <>
            <label className="space-y-1 text-[12px] text-[var(--issm-muted)]">
              Programme
              <select
                value={draftProgrammeId}
                onChange={(event) => {
                  const next = event.target.value;
                  setDraftProgrammeId(next);
                  setDraftAcademicYearId("");
                  setDraftSectionId("");
                  // Drop applied calendar immediately so prior section data never lingers.
                  if (appliedSectionId) {
                    navigate(
                      buildHref({
                        programmeId: next,
                        academicYearId: "",
                        sectionId: "",
                        week: weekStart,
                        view,
                      }),
                    );
                  }
                }}
                className="block h-[34px] w-full min-w-0 rounded-md border border-input px-3 text-[13px] text-[var(--issm-ink)] sm:min-w-[160px]"
              >
                <option value="">Select…</option>
                {programmes.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-[12px] text-[var(--issm-muted)]">
              Academic Year
              <select
                value={draftAcademicYearId}
                onChange={(event) => {
                  const next = event.target.value;
                  setDraftAcademicYearId(next);
                  setDraftSectionId("");
                  if (appliedSectionId) {
                    navigate(
                      buildHref({
                        programmeId: draftProgrammeId,
                        academicYearId: next,
                        sectionId: "",
                        week: weekStart,
                        view,
                      }),
                    );
                  }
                }}
                className="block h-[34px] w-full min-w-0 rounded-md border border-input px-3 text-[13px] text-[var(--issm-ink)] sm:min-w-[140px]"
              >
                <option value="">Select…</option>
                {yearOptions.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-[12px] text-[var(--issm-muted)]">
              Section
              <select
                value={draftSectionId}
                onChange={(event) => {
                  const next = event.target.value;
                  setDraftSectionId(next);
                  if (!next) return;
                  navigate(
                    buildHref({
                      programmeId: draftProgrammeId,
                      academicYearId: draftAcademicYearId,
                      sectionId: next,
                      week: weekStart,
                      view: "week",
                    }),
                  );
                  setSurface("grid");
                  setView("week");
                }}
                className="block h-[34px] w-full min-w-0 rounded-md border border-input px-3 text-[13px] text-[var(--issm-ink)] sm:min-w-[120px]"
              >
                <option value="">Select…</option>
                {sectionOptions.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.label}
                  </option>
                ))}
              </select>
            </label>
            <Button
              type="button"
              size="compact"
              disabled={!draftSectionId || pendingNav}
              onClick={() => {
                applyContext();
                setSurface("grid");
                setView("week");
              }}
            >
              {pendingNav ? "Loading…" : "Open timetable"}
            </Button>
            <Button type="button" size="compact" variant="outline" disabled={pendingNav} onClick={clearContext}>
              Clear
            </Button>
              </>
            )}
            <div className="flex flex-wrap gap-1">
              {(["day", "week", "month"] as const).map((mode) => (
                <Button
                  key={mode}
                  type="button"
                  size="compact"
                  variant={view === mode ? "default" : "outline"}
                  onClick={() => {
                    setView(mode);
                    if (contextActive) {
                      navigate(buildHref({ view: mode }));
                    }
                  }}
                >
                  {mode[0]!.toUpperCase() + mode.slice(1)}
                </Button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1">
              <Button
                type="button"
                size="compact"
                variant="outline"
                onClick={() =>
                  navigate(
                    buildHref({
                      week: shiftWeek(weekStart, view === "month" ? -28 : -7),
                    }),
                  )
                }
              >
                Previous
              </Button>
              <Button
                type="button"
                size="compact"
                variant="outline"
                onClick={() => navigate(buildHref({ week: shiftWeek(null, 0) }))}
              >
                Today
              </Button>
              <Button
                type="button"
                size="compact"
                variant="outline"
                onClick={() =>
                  navigate(
                    buildHref({
                      week: shiftWeek(weekStart, view === "month" ? 28 : 7),
                    }),
                  )
                }
              >
                Next
              </Button>
            </div>
          </div>

          {!lockClassContext && contextParts.length > 0 ? (
            <p className="text-[13px] text-[var(--issm-muted)]">{contextParts.join(" · ")}</p>
          ) : null}
          {!lockClassContext && contextParts.length === 0 ? (
            <p className="text-[13px] text-[var(--issm-muted)]">
              Select Academic Year → Programme → Section, then open the timetable to click a period.
            </p>
          ) : null}
          {contextActive && sectionAssignmentCount === 0 ? (
            <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] text-amber-950" role="status">
              No subject–faculty teaching assignments exist for this section yet. Create Subject +
              Faculty mappings under Mappings / Allocate before period cells can be saved. You can
              still open cells to inspect the editor.
            </p>
          ) : null}

          {loadError ? (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-[13px]">
              <p className="text-destructive">Unable to load this timetable. Try again.</p>
              <Button type="button" size="compact" variant="outline" onClick={softRefresh}>
                Retry
              </Button>
            </div>
          ) : null}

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

          {contextActive ? (
            <div
              className="inline-flex rounded-md border border-[var(--issm-line)] bg-white p-0.5"
              role="tablist"
              aria-label="Timetable surface"
            >
              {(
                [
                  ["grid", "Assign periods"],
                  ["calendar", "Calendar"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={surface === id}
                  onClick={() => setSurface(id)}
                  className={`rounded-[5px] px-3 py-1.5 text-[13px] font-semibold ${
                    surface === id
                      ? "bg-[var(--issm-ink)] text-white"
                      : "text-[var(--issm-muted)] hover:bg-accent"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}

          {(lockClassContext || (contextActive && surface === "grid" && view === "week")) &&
          appliedSectionId ? (
            <WeeklyDraftEditor
              sectionId={appliedSectionId}
              weekStart={weekStart ?? shiftWeek(null, 0)}
              assignments={assignments}
              entries={items}
            />
          ) : null}

          {view === "month" && surface === "calendar" ? (
            <div className="issm-timetable-scroll space-y-2">
              <p className="text-[14px] font-semibold">{month.label}</p>
              <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-[var(--issm-muted)]">
                {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((label) => (
                  <div key={label}>{label}</div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1">
                {month.weeks.flat().map((cell) => {
                  const classes = contextActive ? (monthByDate.get(cell.date) ?? []) : [];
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
                        navigate(
                          buildHref({
                            week: shiftWeek(cell.date, -((js + 6) % 7)),
                            view: "day",
                          }),
                        );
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
          ) : surface === "calendar" || !contextActive || view === "day" ? (
            <div className="relative">
              {pendingNav ? (
                <div className="pointer-events-none absolute inset-0 z-10 rounded-md bg-white/55" aria-hidden />
              ) : null}
              <WeekCalendarGrid
                occurrences={contextActive ? dayFiltered : []}
                weekStart={weekStart}
                days={view === "day" ? [selectedDay] : [1, 2, 3, 4, 5, 6]}
                onEmptySlot={
                  contextActive
                    ? ({ weekday, startTime, endTime, date }) => {
                        setSlotPrefill({ weekday, startTime, endTime, date });
                        setAddOpen(true);
                      }
                    : undefined
                }
                onClassClick={contextActive ? setDetail : undefined}
              />
              {emptyMessage ? (
                <p className="mt-2 text-center text-[13px] text-[var(--issm-muted)]">{emptyMessage}</p>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {addOpen && contextActive ? (
        <AcademicDialog title="Assign Class" size="workspace" onClose={() => setAddOpen(false)}>
          <TimetableCreateForm
            assignments={assignments}
            programmes={programmes}
            semesters={semesters}
            sections={sections}
            academicYears={academicYears}
            initialAcademicYearId={appliedAcademicYearId || appliedSection?.academicYearId || undefined}
            initialSectionId={appliedSectionId}
            initialWeekday={slotPrefill?.weekday}
            initialStartTime={slotPrefill?.startTime}
            initialEndTime={
              slotPrefill?.endTime ??
              (slotPrefill?.startTime
                ? addMinutesToTime(slotPrefill.startTime, PERIOD_MINUTES)
                : undefined)
            }
            initialEffectiveFrom={slotPrefill?.date ?? weekStart ?? undefined}
            compactContext
            onCreated={() => {
              setAddOpen(false);
              softRefresh();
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
              <Button
                type="button"
                size="compact"
                variant="outline"
                onClick={() => void openHistory(detail.entryId)}
              >
                History
              </Button>
              {detail.status !== "CANCELLED" ? (
                <>
                  {detailEntry ? (
                    <Button
                      type="button"
                      size="compact"
                      variant="outline"
                      onClick={() => setLifecycleOpen("edit")}
                    >
                      Edit
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    size="compact"
                    variant="outline"
                    onClick={() => setLifecycleOpen("reschedule")}
                  >
                    Reschedule
                  </Button>
                  <Button
                    type="button"
                    size="compact"
                    variant="outline"
                    onClick={() => setLifecycleOpen("cancel")}
                  >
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
                {academicYears.find((row) => row.id === appliedSection?.academicYearId)?.label ?? "—"}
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
                  onDone={() => {
                    setDetail(null);
                    softRefresh();
                  }}
                />
              </div>
            ) : null}

            {lifecycleOpen === "edit" && detailEntry ? (
              <div className="rounded-md border border-[var(--issm-line)] p-3">
                <p className="mb-2 text-[13px] font-semibold">Edit class</p>
                <TimetableEditForm
                  entry={detailEntry}
                  assignments={assignments}
                  onSaved={() => {
                    setLifecycleOpen(null);
                    setDetail(null);
                    softRefresh();
                  }}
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
                    softRefresh();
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
