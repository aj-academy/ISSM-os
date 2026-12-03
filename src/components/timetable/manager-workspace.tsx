"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { IssmPendingLabel } from "@/components/ux/issm-loader";
import { formatDisplayDate, formatDisplayDateTime } from "@/lib/datetime/display-format";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import { TimetableEditForm } from "@/components/timetable/timetable-form";
import { ExceptionForms, PublishArchiveButtons } from "@/components/timetable/timetable-actions";
import {
  WeekCalendarGrid,
  type CalendarOccurrence,
} from "@/components/timetable/week-calendar-grid";
import { WeeklyDraftEditor } from "@/components/timetable/weekly-draft-editor";
import {
  TimetableSlotAssignDialog,
  type TimetableSlotAssignmentInput,
} from "@/components/timetable/timetable-slot-assign-dialog";
import { useIssmConfirm } from "@/components/feedback/issm-confirm-provider";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  buildCivilMonthMatrix,
  defaultCivilWeekStart,
  isCivilDate,
  isoWeekdayFromCivilDate,
  mondayOfCivilWeek,
  monthStartCivilDate,
} from "@/lib/timetable/day-of-week";
import { intervalsOverlap } from "@/lib/timetable/periods";
import type {
  StaffClassStatus,
  StaffTimetableHistoryResult,
  StaffTimetableOption,
} from "@/lib/timetable/staff-history";
import { saveTimetableDraftBatchAction } from "@/server/actions/timetable";
import { loadTimetableHistoryAction } from "@/server/actions/timetable-history";
import type {
  EffectiveOccurrence,
  IsoWeekday,
  TimetableClassLabel,
  TimetableEntry,
} from "@/types/timetable";

type ViewMode = "week" | "calendar";

const FILTER_LABEL_CLASS =
  "block space-y-1.5 text-[12px] font-medium text-[var(--issm-muted)]";
const FILTER_SELECT_CLASS =
  "block h-9 w-full min-w-0 rounded-md border border-input bg-white px-3 text-[13px] font-normal text-[var(--issm-ink)]";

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

function staffStatusBadgeClass(status: StaffClassStatus): string {
  switch (status) {
    case "CONDUCTED":
      return "border-[#cfe8d6] bg-[#eefaf1] text-[#1f6b3a]";
    case "CANCELLED":
      return "border-[#f4d4cf] bg-[#fff7f5] text-[#7d2d25]";
    case "PENDING_UNVERIFIED":
      return "border-[#f0dfb8] bg-[#fff9eb] text-[#7c560b]";
    default:
      return "border-[var(--issm-line)] bg-[#f6f8fb] text-[var(--issm-muted)]";
  }
}

export function TimetableManagerWorkspace({
  basePath = "/academics/admin/timetable",
  items,
  assignments,
  staffOptions = [],
  week,
  weekStart,
  selectedDate: initialSelectedDate = "",
  initialProgrammeId = "",
  initialAcademicYearId = "",
  initialSectionId = "",
  initialStaffId = "",
  initialView = "week",
  staffHistory = null,
  loadError,
  programmes = [],
  semesters = [],
  sections = [],
  academicYears = [],
  specializations = [],
  description = "Choose Programme, Academic Year, Section, or Staff to view and manage timetables.",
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
  staffOptions?: StaffTimetableOption[];
  week: EffectiveOccurrence[];
  weekStart: string | null;
  selectedDate?: string;
  initialProgrammeId?: string;
  initialAcademicYearId?: string;
  initialSectionId?: string;
  initialStaffId?: string;
  initialView?: ViewMode | "day" | "month";
  staffHistory?: StaffTimetableHistoryResult | null;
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
  lockClassContext?: boolean;
  allowBatchPrepare?: boolean;
}) {
  const router = useRouter();
  const { ask, report } = useGuardedMutation();
  const { confirm } = useIssmConfirm();
  const searchParams = useSearchParams();
  const [pendingNav, startTransition] = useTransition();
  const [assignPending, startAssignTransition] = useTransition();

  const [draftProgrammeId, setDraftProgrammeId] = useState(initialProgrammeId);
  const [draftAcademicYearId, setDraftAcademicYearId] = useState(initialAcademicYearId);
  const [draftSectionId, setDraftSectionId] = useState(initialSectionId);
  const [draftStaffId, setDraftStaffId] = useState(initialStaffId);

  const appliedSectionId = initialSectionId;
  const appliedProgrammeId = initialProgrammeId;
  const appliedAcademicYearId = initialAcademicYearId;
  const appliedStaffId = initialStaffId;

  const normalizedInitialView: ViewMode =
    initialView === "calendar" || initialView === "month" ? "calendar" : "week";
  const [view, setView] = useState<ViewMode>(normalizedInitialView);
  const [selectedDate, setSelectedDate] = useState<string>(
    isCivilDate(initialSelectedDate) ? initialSelectedDate : "",
  );
  const [calendarAnchor, setCalendarAnchor] = useState<string>(
    isCivilDate(initialSelectedDate)
      ? initialSelectedDate
      : (weekStart ?? defaultCivilWeekStart()),
  );
  const [pendingAllocations, setPendingAllocations] = useState<TimetableSlotAssignmentInput[]>([]);
  const [slotPrefill, setSlotPrefill] = useState<{
    weekday: IsoWeekday;
    startTime: string;
    endTime: string;
    date: string;
  } | null>(null);
  const [editingPending, setEditingPending] = useState<TimetableSlotAssignmentInput | null>(null);
  const [assignMessage, setAssignMessage] = useState<string | null>(null);
  const [assignError, setAssignError] = useState<string | null>(null);
  const [detail, setDetail] = useState<CalendarOccurrence | null>(null);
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

  const filteredStaffOptions = useMemo(() => {
    return staffOptions.filter((row) => {
      if (draftSectionId && !row.sectionIds.includes(draftSectionId)) return false;
      if (draftAcademicYearId && !row.academicYearIds.includes(draftAcademicYearId)) return false;
      if (draftProgrammeId && !row.programmeIds.includes(draftProgrammeId)) return false;
      return true;
    });
  }, [draftAcademicYearId, draftProgrammeId, draftSectionId, staffOptions]);

  const sectionAssignmentCount = useMemo(
    () => assignments.filter((row) => row.sectionId === (appliedSectionId || draftSectionId)).length,
    [assignments, appliedSectionId, draftSectionId],
  );

  const appliedSection = sections.find((row) => row.id === appliedSectionId);
  const appliedAssignment = assignments.find((row) => row.sectionId === appliedSectionId);
  const appliedStaff = staffOptions.find((row) => row.id === appliedStaffId);
  const specializationLabel = specializations.find(
    (row) => row.programmeId === (appliedAssignment?.programmeId ?? appliedProgrammeId),
  )?.label;

  const contextParts = [
    appliedSectionId
      ? programmes.find((row) => row.id === (appliedAssignment?.programmeId ?? appliedProgrammeId))
          ?.label
      : programmes.find((row) => row.id === appliedProgrammeId)?.label,
    appliedSectionId
      ? academicYears.find(
          (row) => row.id === (appliedSection?.academicYearId ?? appliedAcademicYearId),
        )?.label
      : academicYears.find((row) => row.id === appliedAcademicYearId)?.label,
    appliedSectionId ? semesters.find((row) => row.id === appliedAssignment?.semesterId)?.label : null,
    appliedSection?.label,
    appliedSectionId ? specializationLabel : null,
    appliedStaff ? `Staff: ${appliedStaff.label}` : null,
  ].filter(Boolean);

  const contextActive = Boolean(appliedSectionId || appliedStaffId);
  const canEditSectionSlots = Boolean(appliedSectionId);

  const selectedDayIso = useMemo<IsoWeekday | null>(() => {
    if (!isCivilDate(selectedDate)) return null;
    return isoWeekdayFromCivilDate(selectedDate);
  }, [selectedDate]);

  const dateFilteredWeek = useMemo(() => {
    if (!isCivilDate(selectedDate)) return week;
    return week.filter((row) => row.date === selectedDate);
  }, [selectedDate, week]);

  const pendingOccurrences = useMemo<CalendarOccurrence[]>(() => {
    const sectionLabel = appliedSection?.label ?? "Section";
    const programmeLabel =
      programmes.find((row) => row.id === (appliedAssignment?.programmeId ?? appliedProgrammeId))
        ?.label ?? "Programme";
    const semesterLabel =
      semesters.find((row) => row.id === appliedAssignment?.semesterId)?.label ?? "Semester";
    return pendingAllocations.map((row) => ({
      entryId: `pending:${row.clientKey}`,
      assignmentId: row.facultyAssignmentId,
      date: row.date,
      startTime: row.startTime,
      endTime: row.endTime,
      room: null,
      status: "SCHEDULED",
      subjectName: row.subjectName,
      facultyName: row.facultyName,
      programmeName: programmeLabel,
      batchName: "",
      semesterName: semesterLabel,
      sectionName: sectionLabel,
      pending: true,
    }));
  }, [
    appliedAssignment?.programmeId,
    appliedAssignment?.semesterId,
    appliedProgrammeId,
    appliedSection?.label,
    pendingAllocations,
    programmes,
    semesters,
  ]);

  const calendarOccurrences = useMemo(() => {
    const persisted = dateFilteredWeek.map((row) => ({
      ...row,
      pending: false as const,
    }));
    const pending = isCivilDate(selectedDate)
      ? pendingOccurrences.filter((row) => row.date === selectedDate)
      : pendingOccurrences;
    return [...persisted, ...pending];
  }, [dateFilteredWeek, pendingOccurrences, selectedDate]);

  const month = useMemo(
    () => buildCivilMonthMatrix(calendarAnchor || weekStart || defaultCivilWeekStart()),
    [calendarAnchor, weekStart],
  );
  const monthByDate = useMemo(() => {
    const map = new Map<string, CalendarOccurrence[]>();
    for (const row of [...week, ...pendingOccurrences]) {
      const list = map.get(row.date) ?? [];
      list.push(row);
      map.set(row.date, list);
    }
    return map;
  }, [pendingOccurrences, week]);

  const calendarYearOptions = useMemo(() => {
    const baseYear = month.year;
    return [baseYear - 2, baseYear - 1, baseYear, baseYear + 1, baseYear + 2];
  }, [month.year]);

  function buildHref(next: {
    week?: string | null;
    date?: string | null;
    programmeId?: string;
    academicYearId?: string;
    sectionId?: string;
    staffId?: string;
    view?: ViewMode;
  }) {
    const params = new URLSearchParams(searchParams.toString());
    const weekValue = next.week === undefined ? weekStart : next.week;
    if (weekValue) params.set("week", weekValue);
    else params.delete("week");
    const dateValue = next.date === undefined ? selectedDate : next.date;
    if (dateValue && isCivilDate(dateValue)) params.set("date", dateValue);
    else params.delete("date");
    const programme = next.programmeId ?? appliedProgrammeId;
    const academicYear = next.academicYearId ?? appliedAcademicYearId;
    const section = next.sectionId ?? appliedSectionId;
    const staff = next.staffId ?? appliedStaffId;
    const nextView = next.view ?? view;
    if (programme) params.set("programmeId", programme);
    else params.delete("programmeId");
    if (academicYear) params.set("academicYearId", academicYear);
    else params.delete("academicYearId");
    if (section) params.set("sectionId", section);
    else params.delete("sectionId");
    if (staff) params.set("staffId", staff);
    else params.delete("staffId");
    if (nextView === "calendar") params.set("view", "calendar");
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

  async function confirmDiscardPending(message: string) {
    if (pendingAllocations.length === 0) return true;
    return confirm({
      action: "CUSTOM",
      title: "Discard pending allocations?",
      message,
      confirmLabel: "Continue",
      destructive: true,
    });
  }

  function clearPending() {
    setPendingAllocations([]);
    setEditingPending(null);
    setSlotPrefill(null);
    setAssignMessage(null);
    setAssignError(null);
  }

  async function applyContext(next: {
    programmeId: string;
    academicYearId: string;
    sectionId: string;
    staffId: string;
  }) {
    if (
      appliedSectionId &&
      next.sectionId !== appliedSectionId &&
      !(await confirmDiscardPending("Switching section discards pending allocations. Continue?"))
    ) {
      return;
    }
    if (next.sectionId !== appliedSectionId) clearPending();
    navigate(
      buildHref({
        programmeId: next.programmeId,
        academicYearId: next.academicYearId,
        sectionId: next.sectionId,
        staffId: next.staffId,
        week: weekStart,
        date: selectedDate || null,
        view,
      }),
    );
  }

  function handleDateSelection(nextDate: string, nextView: ViewMode = view) {
    if (!isCivilDate(nextDate)) {
      setSelectedDate("");
      navigate(buildHref({ date: null, week: weekStart, view: nextView }));
      return;
    }
    const nextWeek = mondayOfCivilWeek(nextDate);
    setSelectedDate(nextDate);
    setCalendarAnchor(nextDate);
    setView(nextView);
    navigate(buildHref({ week: nextWeek, date: nextDate, view: nextView }));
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

  function addOrUpdatePending(row: TimetableSlotAssignmentInput) {
    const conflict = pendingAllocations.some(
      (existing) =>
        existing.clientKey !== row.clientKey &&
        existing.date === row.date &&
        intervalsOverlap(existing.startTime, existing.endTime, row.startTime, row.endTime),
    );
    if (conflict) {
      setAssignError("Another pending allocation already overlaps this time.");
      return;
    }
    const persistedConflict = week.some(
      (existing) =>
        existing.date === row.date &&
        existing.status !== "CANCELLED" &&
        intervalsOverlap(existing.startTime, existing.endTime, row.startTime, row.endTime),
    );
    if (persistedConflict) {
      setAssignError("This section already has a class during this period.");
      return;
    }
    setPendingAllocations((current) => {
      const without = current.filter((item) => item.clientKey !== row.clientKey);
      return [...without, row];
    });
    setSlotPrefill(null);
    setEditingPending(null);
    setAssignError(null);
    setAssignMessage("Allocation added as pending. Click Assign Timetable to save.");
  }

  async function assignTimetable() {
    if (!appliedSectionId || pendingAllocations.length === 0 || assignPending) return;
    const accepted = await ask("SAVE", {
      title: "Assign this timetable?",
      message: "Are you sure you want to save these changes?",
      confirmLabel: "Save",
    });
    if (!accepted) return;
    setAssignError(null);
    setAssignMessage(null);
    startAssignTransition(async () => {
      const result = await saveTimetableDraftBatchAction({
        sectionId: appliedSectionId,
        changes: pendingAllocations.map((row) => ({
          clientKey: row.clientKey,
          facultyAssignmentId: row.facultyAssignmentId,
          dayOfWeek: row.weekday,
          effectiveFrom: row.date,
          startTime: row.startTime,
          endTime: row.endTime,
        })),
      });
      if (!result.ok) {
        const detailMsg = result.issues?.length
          ? `${result.message} ${result.issues.map((issue) => issue.message).join(" ")}`.trim()
          : result.message;
        setAssignError(detailMsg);
        report({ ok: false, message: detailMsg }, { error: "Unable to assign this timetable. Please try again." });
        return;
      }
      clearPending();
      setAssignMessage(result.message);
      report(
        { ok: true, message: result.message },
        { partial: (result.issues?.length ?? 0) > 0, success: "Timetable assigned." },
      );
      softRefresh();
    });
  }

  const detailEntry =
    detail && !detail.pending ? items.find((row) => row.id === detail.entryId) : null;

  const emptyMessage = !contextActive
    ? "Select Programme, Academic Year, and Section — or choose a Staff member — to view the timetable."
    : calendarOccurrences.length === 0 && pendingAllocations.length === 0
      ? isCivilDate(selectedDate)
        ? `No classes scheduled for ${formatDisplayDate(selectedDate)}.`
        : "No classes scheduled for this selection yet."
      : null;

  const dialogOpen = Boolean(slotPrefill || editingPending);

  const visibleGridDays: IsoWeekday[] =
    selectedDayIso && selectedDayIso >= 1 && selectedDayIso <= 6
      ? [selectedDayIso]
      : [1, 2, 3, 4, 5, 6];

  return (
    <div
      className="min-w-0 max-w-full space-y-4"
      data-timetable-context={lockClassContext ? "locked" : "standalone"}
      data-timetable-surface="calendar"
    >
      <Card className="min-w-0 overflow-hidden">
        <CardHeader className={lockClassContext ? "space-y-1 p-4 pb-2" : undefined}>
          <CardTitle className={lockClassContext ? "text-[16px]" : undefined}>Timetable</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent className={lockClassContext ? "space-y-3 p-4 pt-0" : "space-y-4"}>
          <div className="space-y-3">
            {lockClassContext ? null : (
              <div
                className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
                data-timetable-filters="four-column"
              >
                <label className={FILTER_LABEL_CLASS}>
                  <span>Programme</span>
                  <select
                    aria-label="Programme"
                    value={draftProgrammeId}
                    onChange={(event) => {
                      const next = event.target.value;
                      void (async () => {
                        if (
                          appliedSectionId &&
                          !(await confirmDiscardPending(
                            "Changing programme discards pending allocations. Continue?",
                          ))
                        ) {
                          return;
                        }
                        if (appliedSectionId) clearPending();
                        const nextStaffValid =
                          draftStaffId &&
                          staffOptions.some(
                            (s) =>
                              s.id === draftStaffId &&
                              (!next || s.programmeIds.includes(next)),
                          );
                        const nextStaffId = nextStaffValid ? draftStaffId : "";
                        setDraftProgrammeId(next);
                        setDraftAcademicYearId("");
                        setDraftSectionId("");
                        setDraftStaffId(nextStaffId);
                        if (appliedSectionId || appliedStaffId || nextStaffId) {
                          navigate(
                            buildHref({
                              programmeId: next,
                              academicYearId: "",
                              sectionId: "",
                              staffId: nextStaffId,
                              week: weekStart,
                              date: selectedDate || null,
                              view,
                            }),
                          );
                        }
                      })();
                    }}
                    className={FILTER_SELECT_CLASS}
                  >
                    <option value="">Select…</option>
                    {programmes.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className={FILTER_LABEL_CLASS}>
                  <span>Academic Year</span>
                  <select
                    aria-label="Academic Year"
                    value={draftAcademicYearId}
                    onChange={(event) => {
                      const next = event.target.value;
                      void (async () => {
                        if (
                          appliedSectionId &&
                          !(await confirmDiscardPending(
                            "Changing academic year discards pending allocations. Continue?",
                          ))
                        ) {
                          return;
                        }
                        if (appliedSectionId) clearPending();
                        const nextStaffValid =
                          draftStaffId &&
                          staffOptions.some(
                            (s) =>
                              s.id === draftStaffId &&
                              (!draftProgrammeId || s.programmeIds.includes(draftProgrammeId)) &&
                              (!next || s.academicYearIds.includes(next)),
                          );
                        const nextStaffId = nextStaffValid ? draftStaffId : "";
                        setDraftAcademicYearId(next);
                        setDraftSectionId("");
                        setDraftStaffId(nextStaffId);
                        if (appliedSectionId || appliedStaffId || nextStaffId) {
                          navigate(
                            buildHref({
                              programmeId: draftProgrammeId,
                              academicYearId: next,
                              sectionId: "",
                              staffId: nextStaffId,
                              week: weekStart,
                              date: selectedDate || null,
                              view,
                            }),
                          );
                        }
                      })();
                    }}
                    className={FILTER_SELECT_CLASS}
                  >
                    <option value="">Select…</option>
                    {yearOptions.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className={FILTER_LABEL_CLASS}>
                  <span>Section</span>
                  <select
                    aria-label="Section"
                    value={draftSectionId}
                    onChange={(event) => {
                      const next = event.target.value;
                      const nextStaffValid =
                        draftStaffId &&
                        staffOptions.some(
                          (s) =>
                            s.id === draftStaffId &&
                            (!draftProgrammeId || s.programmeIds.includes(draftProgrammeId)) &&
                            (!draftAcademicYearId || s.academicYearIds.includes(draftAcademicYearId)) &&
                            (!next || s.sectionIds.includes(next)),
                        );
                      const nextStaffId = nextStaffValid ? draftStaffId : "";
                      setDraftSectionId(next);
                      setDraftStaffId(nextStaffId);
                      if (!next && !appliedSectionId && !appliedStaffId && !nextStaffId) return;
                      void applyContext({
                        programmeId: draftProgrammeId,
                        academicYearId: draftAcademicYearId,
                        sectionId: next,
                        staffId: nextStaffId,
                      });
                    }}
                    className={FILTER_SELECT_CLASS}
                  >
                    <option value="">Select…</option>
                    {sectionOptions.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className={FILTER_LABEL_CLASS}>
                  <span>Staff</span>
                  <select
                    aria-label="Staff"
                    value={draftStaffId}
                    onChange={(event) => {
                      const next = event.target.value;
                      setDraftStaffId(next);
                      void applyContext({
                        programmeId: draftProgrammeId,
                        academicYearId: draftAcademicYearId,
                        sectionId: draftSectionId,
                        staffId: next,
                      });
                    }}
                    className={FILTER_SELECT_CLASS}
                  >
                    <option value="">All staff</option>
                    {filteredStaffOptions.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}

            <div className="issm-stack flex flex-wrap items-end justify-between gap-2 border-t border-[var(--issm-line)]/70 pt-3">
              <div className="flex flex-wrap items-end gap-2">
                <label className="space-y-1 text-[12px] font-medium text-[var(--issm-muted)]">
                  <span className="block">Select date</span>
                  <input
                    type="date"
                    aria-label="Select date"
                    value={selectedDate || weekStart || ""}
                    onChange={(event) => handleDateSelection(event.target.value)}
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
                      navigate(buildHref({ date: null, week: weekStart, view }));
                    }}
                  >
                    Show full week
                  </Button>
                ) : null}
              </div>

              <div className="flex flex-wrap gap-1" role="toolbar" aria-label="Timetable view">
                {(["week", "calendar"] as const).map((mode) => {
                  const active = view === mode;
                  return (
                    <Button
                      key={mode}
                      type="button"
                      size="compact"
                      variant={active ? "default" : "outline"}
                      aria-pressed={active}
                      onClick={() => {
                        setView(mode);
                        if (mode === "calendar" && !calendarAnchor) {
                          setCalendarAnchor(selectedDate || weekStart || defaultCivilWeekStart());
                        }
                        if (contextActive) navigate(buildHref({ view: mode }));
                      }}
                    >
                      {mode === "week" ? "Week" : "Calendar"}
                    </Button>
                  );
                })}
              </div>
            </div>
          </div>

          {!lockClassContext && contextParts.length > 0 ? (
            <p className="text-[13px] text-[var(--issm-muted)]">{contextParts.join(" · ")}</p>
          ) : null}
          {!lockClassContext && contextParts.length === 0 ? (
            <p className="text-[13px] text-[var(--issm-muted)]">
              Select Programme → Academic Year → Section, or choose Staff to view schedules and class history.
            </p>
          ) : null}
          {appliedSectionId && sectionAssignmentCount === 0 ? (
            <p
              className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] text-amber-950"
              role="status"
            >
              No subject–faculty teaching assignments exist for this section yet. Create Subject +
              Faculty mappings before allocations can be saved.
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

          {lockClassContext && appliedSectionId && view !== "calendar" ? (
            <WeeklyDraftEditor
              sectionId={appliedSectionId}
              weekStart={weekStart ?? defaultCivilWeekStart()}
              assignments={assignments}
              entries={items}
            />
          ) : null}

          {!lockClassContext && view === "calendar" ? (
            <div className="issm-timetable-scroll space-y-3" data-timetable-calendar-view="true">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[14px] font-semibold text-[var(--issm-ink)]">{month.label}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Calendar month"
                    value={String(month.monthIndex)}
                    onChange={(event) => {
                      const nextMonth = Number(event.target.value);
                      const nextAnchor = monthStartCivilDate(month.year, nextMonth);
                      setCalendarAnchor(nextAnchor);
                      navigate(
                        buildHref({
                          week: mondayOfCivilWeek(nextAnchor),
                          date: null,
                          view: "calendar",
                        }),
                      );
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
                      const nextYear = Number(event.target.value);
                      const nextAnchor = monthStartCivilDate(nextYear, month.monthIndex);
                      setCalendarAnchor(nextAnchor);
                      navigate(
                        buildHref({
                          week: mondayOfCivilWeek(nextAnchor),
                          date: null,
                          view: "calendar",
                        }),
                      );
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
                  const classes = contextActive ? (monthByDate.get(cell.date) ?? []) : [];
                  const visible = classes.slice(0, 2);
                  const isSelected = selectedDate === cell.date;
                  return (
                    <button
                      key={cell.date}
                      type="button"
                      className={`min-h-[84px] rounded-md border p-1.5 text-left transition-colors ${
                        isSelected
                          ? "border-[var(--issm-brand)] bg-[#fff5f7]"
                          : cell.inMonth
                            ? "border-[var(--issm-line)] bg-white hover:border-[var(--issm-brand)]/60"
                            : "border-[var(--issm-line)] bg-[#f7f8fb] text-[var(--issm-muted)]"
                      }`}
                      onClick={() => handleDateSelection(cell.date, "calendar")}
                    >
                      <p className="text-[12px] font-semibold">{Number(cell.date.slice(8, 10))}</p>
                      <p className="text-[11px] text-[var(--issm-muted)]">
                        {classes.length} {classes.length === 1 ? "class" : "classes"}
                      </p>
                      {visible.map((row) => (
                        <p key={`${row.entryId}-${row.startTime}`} className="truncate text-[10px]">
                          {row.startTime.slice(0, 5)} {row.subjectName}
                          <IssmPendingLabel pending={row.pending} label=" · Pending" />
                        </p>
                      ))}
                      {classes.length > 2 ? (
                        <p className="text-[10px] text-[var(--issm-muted)]">
                          +{classes.length - 2} more
                        </p>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {!lockClassContext && (view === "week" || isCivilDate(selectedDate)) ? (
            <div className="relative space-y-2">
              {pendingNav ? (
                <div
                  className="pointer-events-none absolute inset-0 z-10 rounded-md bg-white/55"
                  aria-hidden
                />
              ) : null}
              {isCivilDate(selectedDate) ? (
                <p className="text-[13px] font-semibold text-[var(--issm-ink)]">
                  Allotments for {formatDisplayDate(selectedDate)}
                </p>
              ) : null}
              <WeekCalendarGrid
                occurrences={contextActive ? calendarOccurrences : []}
                weekStart={weekStart}
                days={visibleGridDays}
                showFaculty={!appliedStaffId || Boolean(appliedSectionId)}
                onEmptySlot={
                  canEditSectionSlots
                    ? ({ weekday, startTime, endTime, date }) => {
                        setAssignError(null);
                        setEditingPending(null);
                        setSlotPrefill({ weekday, startTime, endTime, date });
                      }
                    : undefined
                }
                onClassClick={
                  contextActive
                    ? (occurrence) => {
                        if (occurrence.pending) {
                          const pending = pendingAllocations.find(
                            (row) => `pending:${row.clientKey}` === occurrence.entryId,
                          );
                          if (pending) {
                            setSlotPrefill(null);
                            setEditingPending(pending);
                          }
                          return;
                        }
                        setDetail(occurrence);
                      }
                    : undefined
                }
              />
              {emptyMessage ? (
                <p className="mt-2 text-center text-[13px] text-[var(--issm-muted)]">
                  {emptyMessage}
                </p>
              ) : null}
            </div>
          ) : null}

          {!lockClassContext && staffHistory ? (
            <section
              className="space-y-3 border-t border-[var(--issm-line)] pt-4"
              aria-label="Staff workload and class history"
            >
              <div>
                <h3 className="text-[15px] font-semibold text-[var(--issm-ink)]">
                  Staff Workload &amp; Class History — {staffHistory.summary.staffName}
                </h3>
                <p className="text-[12px] text-[var(--issm-muted)]">
                  {isCivilDate(selectedDate)
                    ? `Filtered to ${formatDisplayDate(selectedDate)}. `
                    : "Selected week summary. "}
                  Conducted classes require verified attendance submission.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                <div className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-2">
                  <p className="text-[11px] font-medium text-[var(--issm-muted)]">
                    Total scheduled
                  </p>
                  <p className="text-[18px] font-semibold text-[var(--issm-ink)]">
                    {staffHistory.summary.totalScheduled}
                  </p>
                </div>
                <div className="rounded-md border border-[#cfe8d6] bg-[#eefaf1] px-3 py-2">
                  <p className="text-[11px] font-medium text-[#1f6b3a]">Classes conducted</p>
                  <p className="text-[18px] font-semibold text-[#1f6b3a]">
                    {staffHistory.summary.classesConducted}
                  </p>
                </div>
                <div className="rounded-md border border-[#f0dfb8] bg-[#fff9eb] px-3 py-2">
                  <p className="text-[11px] font-medium text-[#7c560b]">Pending classes</p>
                  <p className="text-[18px] font-semibold text-[#7c560b]">
                    {staffHistory.summary.pendingClasses}
                  </p>
                </div>
                <div className="rounded-md border border-[#f4d4cf] bg-[#fff7f5] px-3 py-2">
                  <p className="text-[11px] font-medium text-[#7d2d25]">Cancelled classes</p>
                  <p className="text-[18px] font-semibold text-[#7d2d25]">
                    {staffHistory.summary.cancelledClasses}
                  </p>
                </div>
                <div className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-2">
                  <p className="text-[11px] font-medium text-[var(--issm-muted)]">
                    Total teaching hours
                  </p>
                  <p className="text-[18px] font-semibold text-[var(--issm-ink)]">
                    {staffHistory.summary.totalTeachingHoursLabel}
                  </p>
                  <p className="text-[11px] text-[var(--issm-muted)]">
                    Verified conducted: {staffHistory.summary.conductedTeachingHoursLabel}
                  </p>
                </div>
              </div>

              {staffHistory.rows.length === 0 ? (
                <p className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-4 text-center text-[13px] text-[var(--issm-muted)]">
                  No scheduled classes found for this staff member in the selected period.
                </p>
              ) : (
                <div className="issm-table-scroll rounded-md border border-[var(--issm-line)] bg-white">
                  <table className="min-w-[960px] w-full text-left text-[13px]">
                    <thead className="border-b border-[var(--issm-line)] bg-[#f7f8fb] text-[12px] text-[var(--issm-muted)]">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Date</th>
                        <th className="px-3 py-2 font-semibold">Day</th>
                        <th className="px-3 py-2 font-semibold">Start</th>
                        <th className="px-3 py-2 font-semibold">End</th>
                        <th className="px-3 py-2 font-semibold">Programme</th>
                        <th className="px-3 py-2 font-semibold">Academic Year</th>
                        <th className="px-3 py-2 font-semibold">Semester</th>
                        <th className="px-3 py-2 font-semibold">Section</th>
                        <th className="px-3 py-2 font-semibold">Subject</th>
                        <th className="px-3 py-2 font-semibold">Assigned Staff</th>
                        <th className="px-3 py-2 font-semibold">Conducting Staff</th>
                        <th className="px-3 py-2 font-semibold">Class Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {staffHistory.rows.map((row) => (
                        <tr
                          key={`${row.entryId}:${row.date}:${row.startTime}`}
                          className="border-b border-[var(--issm-line)]/70"
                        >
                          <td className="whitespace-nowrap px-3 py-2">{row.displayDate}</td>
                          <td className="whitespace-nowrap px-3 py-2">{row.dayLabel}</td>
                          <td className="whitespace-nowrap px-3 py-2">{row.startTime.slice(0, 5)}</td>
                          <td className="whitespace-nowrap px-3 py-2">{row.endTime.slice(0, 5)}</td>
                          <td className="px-3 py-2">{row.programmeName}</td>
                          <td className="whitespace-nowrap px-3 py-2">{row.academicYearName}</td>
                          <td className="whitespace-nowrap px-3 py-2">{row.semesterName}</td>
                          <td className="whitespace-nowrap px-3 py-2">{row.sectionName}</td>
                          <td className="px-3 py-2 font-medium">{row.subjectName}</td>
                          <td className="px-3 py-2">{row.assignedStaffName}</td>
                          <td className="px-3 py-2 text-[var(--issm-muted)]">
                            {row.actualConductingStaffName ?? "—"}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2">
                            <span
                              className={`inline-flex rounded border px-1.5 py-0.5 text-[11px] font-semibold ${staffStatusBadgeClass(row.classStatus)}`}
                            >
                              {row.classStatusLabel}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ) : null}

          {pendingAllocations.length > 0 ? (
            <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50/60 p-3">
              <p className="text-[13px] font-semibold text-amber-950">
                Pending allocations ({pendingAllocations.length})
              </p>
              <ul className="space-y-1 text-[13px] text-amber-950">
                {pendingAllocations.map((row) => (
                  <li key={row.clientKey} className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {row.subjectName} · {row.facultyName} · {formatDisplayDate(row.date)} ·{" "}
                      {row.startTime.slice(0, 5)}–{row.endTime.slice(0, 5)} ({row.durationMinutes}m)
                    </span>
                    <span className="flex gap-1">
                      <Button
                        type="button"
                        size="compact"
                        variant="outline"
                        onClick={() => {
                          setSlotPrefill(null);
                          setEditingPending(row);
                        }}
                      >
                        Edit
                      </Button>
                      <Button
                        type="button"
                        size="compact"
                        variant="outline"
                        onClick={() =>
                          setPendingAllocations((current) =>
                            current.filter((item) => item.clientKey !== row.clientKey),
                          )
                        }
                      >
                        Remove
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {assignMessage ? (
            <p className="text-[13px] text-[var(--issm-ink)]" role="status">
              {assignMessage}
            </p>
          ) : null}
          {assignError ? (
            <p className="text-[13px] text-destructive" role="alert">
              {assignError}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {!lockClassContext ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--issm-line)] pt-3">
          <p className="text-[12px] text-[var(--issm-muted)]">
            Pending allocations stay local until Assign Timetable succeeds. Faculty My Timetable shows
            saved drafts and published classes for the assigned faculty.
          </p>
          <Button
            type="button"
            size="compact"
            disabled={!canEditSectionSlots || pendingAllocations.length === 0 || assignPending}
            onClick={assignTimetable}
            data-action="ASSIGN_TIMETABLE"
            loading={assignPending}
            loadingLabel="Assigning…"
          >
            Assign Timetable
          </Button>
        </div>
      ) : null}

      {dialogOpen && canEditSectionSlots && (slotPrefill || editingPending) ? (
        <TimetableSlotAssignDialog
          open
          sectionId={appliedSectionId}
          weekday={(editingPending?.weekday ?? slotPrefill!.weekday) as IsoWeekday}
          date={editingPending?.date ?? slotPrefill!.date}
          startTime={editingPending?.startTime ?? slotPrefill!.startTime}
          endTime={editingPending?.endTime ?? slotPrefill!.endTime}
          assignments={assignments}
          initial={editingPending}
          onClose={() => {
            setSlotPrefill(null);
            setEditingPending(null);
          }}
          onAdd={addOrUpdatePending}
        />
      ) : null}

      {detail && !detail.pending ? (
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
              {detail.status !== "CANCELLED" && canEditSectionSlots ? (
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
                {formatDisplayDate(detail.date)}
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
                  {formatDisplayDateTime(item.at)} · {item.actorLabel}
                </p>
              </li>
            ))}
          </ul>
        </AcademicDialog>
      ) : null}
    </div>
  );
}
