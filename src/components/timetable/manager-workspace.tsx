"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { IssmPendingLabel } from "@/components/ux/issm-loader";
import { formatDisplayDate, formatDisplayDateTime } from "@/lib/datetime/display-format";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import { AssignmentForm } from "@/components/academic-mapping/placement-form";
import { createAssignmentAction } from "@/server/actions/academic-mapping";
import {
  AcademicIconAction,
  AcademicIconActions,
} from "@/components/academic/academic-icon-action";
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
import {
  saveIntegratedTimetableSlotAction,
  saveTimetableDraftBatchAction,
} from "@/server/actions/timetable";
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
  subjects = [],
  batches = [],
  eligibleFaculty = [],
  campusName = null,
  canManageAssignments = false,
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
  subjects?: Array<{ id: string; label: string; programmeId?: string; semesterId?: string | null }>;
  batches?: Array<{ id: string; label: string; programmeId: string; academicYearId: string | null }>;
  eligibleFaculty?: Array<{ id: string; label: string }>;
  campusName?: string | null;
  canManageAssignments?: boolean;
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

  const appliedSectionId = initialSectionId;
  const appliedProgrammeId = initialProgrammeId;
  const appliedAcademicYearId = initialAcademicYearId;
  const appliedStaffId = initialStaffId;

  const serverContextKey = `${initialProgrammeId}|${initialAcademicYearId}|${initialSectionId}|${initialStaffId}`;
  const [draftFilters, setDraftFilters] = useState({
    baseKey: serverContextKey,
    programmeId: initialProgrammeId,
    academicYearId: initialAcademicYearId,
    sectionId: initialSectionId,
    staffId: initialStaffId,
  });
  const draftProgrammeId =
    draftFilters.baseKey === serverContextKey ? draftFilters.programmeId : initialProgrammeId;
  const draftAcademicYearId =
    draftFilters.baseKey === serverContextKey ? draftFilters.academicYearId : initialAcademicYearId;
  const draftSectionId =
    draftFilters.baseKey === serverContextKey ? draftFilters.sectionId : initialSectionId;
  const draftStaffId =
    draftFilters.baseKey === serverContextKey ? draftFilters.staffId : initialStaffId;

  const setDraftState = (next: {
    programmeId?: string;
    academicYearId?: string;
    sectionId?: string;
    staffId?: string;
  }) => {
    setDraftFilters({
      baseKey: serverContextKey,
      programmeId: next.programmeId ?? draftProgrammeId,
      academicYearId: next.academicYearId ?? draftAcademicYearId,
      sectionId: next.sectionId ?? draftSectionId,
      staffId: next.staffId ?? draftStaffId,
    });
  };

  const normalizedInitialView: ViewMode =
    initialView === "calendar" || initialView === "month" ? "calendar" : "week";
  const normalizedInitialDate = isCivilDate(initialSelectedDate) ? initialSelectedDate : "";
  const effectiveWeekStart = weekStart ?? defaultCivilWeekStart();
  const serverDisplayKey = `${normalizedInitialView}|${normalizedInitialDate}|${effectiveWeekStart}`;
  const [displayState, setDisplayState] = useState({
    baseKey: serverDisplayKey,
    view: normalizedInitialView,
    selectedDate: normalizedInitialDate,
    calendarAnchor: normalizedInitialDate || effectiveWeekStart,
  });
  const view = displayState.baseKey === serverDisplayKey ? displayState.view : normalizedInitialView;
  const selectedDate =
    displayState.baseKey === serverDisplayKey ? displayState.selectedDate : normalizedInitialDate;
  const calendarAnchor =
    displayState.baseKey === serverDisplayKey
      ? displayState.calendarAnchor
      : normalizedInitialDate || effectiveWeekStart;

  const updateDisplayState = (next: {
    view?: ViewMode;
    selectedDate?: string;
    calendarAnchor?: string;
  }) => {
    setDisplayState({
      baseKey: serverDisplayKey,
      view: next.view ?? view,
      selectedDate: next.selectedDate ?? selectedDate,
      calendarAnchor: next.calendarAnchor ?? calendarAnchor,
    });
  };

  const [pendingAllocations, setPendingAllocations] = useState<TimetableSlotAssignmentInput[]>([]);
  const [slotPrefill, setSlotPrefill] = useState<{
    weekday: IsoWeekday;
    startTime: string;
    endTime: string;
    date: string;
  } | null>(null);
  const [queuedSlotPrefill, setQueuedSlotPrefill] = useState<{
    sectionId: string;
    slot: { weekday: IsoWeekday; startTime: string; endTime: string; date: string };
  } | null>(null);
  const [editingPending, setEditingPending] = useState<TimetableSlotAssignmentInput | null>(null);
  const [slotGuidance, setSlotGuidance] = useState<string | null>(null);
  const [assignMessage, setAssignMessage] = useState<string | null>(null);
  const [assignError, setAssignError] = useState<string | null>(null);
  const [detail, setDetail] = useState<CalendarOccurrence | null>(null);
  const [lifecycleOpen, setLifecycleOpen] = useState<"edit" | "reschedule" | "cancel" | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyItems, setHistoryItems] = useState<
    Array<{ id: string; summary: string; actorLabel: string; at: string }>
  >([]);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [assignFacultyModalOpen, setAssignFacultyModalOpen] = useState(false);

  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  }, [router]);

  useEffect(() => {
    const onCampusChanged = () => {
      setPendingAllocations([]);
      setSlotPrefill(null);
      setQueuedSlotPrefill(null);
      setEditingPending(null);
      setAssignFacultyModalOpen(false);
      setSlotGuidance(null);
      setAssignError(null);
      setAssignMessage(null);
      setDraftFilters({
        baseKey: serverContextKey,
        programmeId: "",
        academicYearId: "",
        sectionId: "",
        staffId: "",
      });
      startTransition(() => {
        routerRef.current.refresh();
      });
    };
    const onAssignmentSaved = (event: Event) => {
      const detail = (event as CustomEvent<{ ok?: boolean }>).detail;
      if (detail?.ok) {
        setAssignFacultyModalOpen(false);
        startTransition(() => {
          routerRef.current.refresh();
        });
      }
    };
    window.addEventListener("issm:campus-changed", onCampusChanged);
    window.addEventListener("issm:mapping-assignment-saved", onAssignmentSaved);
    return () => {
      window.removeEventListener("issm:campus-changed", onCampusChanged);
      window.removeEventListener("issm:mapping-assignment-saved", onAssignmentSaved);
    };
  }, [serverContextKey]);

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

  const otherCampusStaffOptions = useMemo(() => {
    if (!canManageAssignments) return [];
    const matched = new Set(filteredStaffOptions.map((row) => row.id));
    return staffOptions.filter((row) => !matched.has(row.id));
  }, [canManageAssignments, filteredStaffOptions, staffOptions]);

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
  const sectionTransitioning = Boolean(draftSectionId && draftSectionId !== appliedSectionId);
  const canEditSectionSlots = Boolean(appliedSectionId) && !sectionTransitioning;
  const sectionAssignments = useMemo(
    () => assignments.filter((row) => row.sectionId === appliedSectionId),
    [assignments, appliedSectionId],
  );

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
      status: "SCHEDULED" as const,
      publicationStatus: "DRAFT" as const,
      subjectName: row.subjectName,
      facultyName: row.facultyName,
      programmeName: programmeLabel,
      batchName: "",
      semesterName: semesterLabel,
      sectionName: sectionLabel,
      campusName: null,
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
    setQueuedSlotPrefill(null);
    setSlotGuidance(null);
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
      updateDisplayState({ selectedDate: "", view: nextView });
      navigate(buildHref({ date: null, week: weekStart, view: nextView }));
      return;
    }
    const nextWeek = mondayOfCivilWeek(nextDate);
    updateDisplayState({ selectedDate: nextDate, calendarAnchor: nextDate, view: nextView });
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

  async function saveDraftPeriod(row: TimetableSlotAssignmentInput): Promise<string | null> {
    if (!appliedSectionId) {
      const msg = "Select a section before saving a period.";
      setAssignError(msg);
      return msg;
    }
    const conflict = pendingAllocations.some(
      (existing) =>
        existing.clientKey !== row.clientKey &&
        existing.date === row.date &&
        intervalsOverlap(existing.startTime, existing.endTime, row.startTime, row.endTime),
    );
    if (conflict) {
      const msg = "Another unsaved allocation already overlaps this time.";
      setAssignError(msg);
      return msg;
    }
    const persistedConflict = week.some(
      (existing) =>
        existing.date === row.date &&
        existing.status !== "CANCELLED" &&
        intervalsOverlap(existing.startTime, existing.endTime, row.startTime, row.endTime),
    );
    if (persistedConflict) {
      const msg = "This section already has a class during this period.";
      setAssignError(msg);
      return msg;
    }
    setAssignError(null);
    setAssignMessage(null);
    const result = await saveTimetableDraftBatchAction({
      sectionId: appliedSectionId,
      changes: [
        {
          clientKey: row.clientKey,
          facultyAssignmentId: row.facultyAssignmentId,
          dayOfWeek: row.weekday,
          effectiveFrom: row.date,
          startTime: row.startTime,
          endTime: row.endTime,
        },
      ],
    });
    if (!result.ok) {
      const detailMsg = result.issues?.length
        ? `${result.message} ${result.issues.map((issue) => issue.message).join(" ")}`.trim()
        : result.message;
      setAssignError(detailMsg);
      report(
        { ok: false, message: detailMsg },
        { error: "Unable to save this draft period. Please try again." },
      );
      return detailMsg;
    }
    setPendingAllocations((current) => current.filter((item) => item.clientKey !== row.clientKey));
    setSlotPrefill(null);
    setQueuedSlotPrefill(null);
    setEditingPending(null);
    setSlotGuidance(null);
    setAssignMessage(result.message);
    report(
      { ok: true, message: result.message },
      { success: "Draft period saved. Publish separately when ready." },
    );
    softRefresh();
    return null;
  }

  const assignInFlightRef = useRef(false);

  async function assignTimetable() {
    if (!appliedSectionId || pendingAllocations.length === 0 || assignPending || assignInFlightRef.current) return;
    assignInFlightRef.current = true;
    let handedToTransition = false;
    try {
      const accepted = await ask("SAVE", {
        title: "Save draft periods?",
        message:
          "These periods will be saved as Draft only. They will not be published to students until you publish each period.",
        confirmLabel: "Save drafts",
      });
      if (!accepted) return;
      setAssignError(null);
      setAssignMessage(null);
      handedToTransition = true;
      startAssignTransition(async () => {
        try {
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
            report(
              { ok: false, message: detailMsg },
              { error: "Unable to save draft periods. Please try again." },
            );
            return;
          }
          clearPending();
          setAssignMessage(result.message);
          report(
            { ok: true, message: result.message },
            { partial: (result.issues?.length ?? 0) > 0, success: "Draft periods saved." },
          );
          softRefresh();
        } finally {
          assignInFlightRef.current = false;
        }
      });
    } finally {
      if (!handedToTransition) {
        assignInFlightRef.current = false;
      }
    }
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

  const activeSlotPrefill =
    slotPrefill ??
    (canEditSectionSlots && queuedSlotPrefill?.sectionId === appliedSectionId
      ? queuedSlotPrefill.slot
      : null);
  const dialogOpen = Boolean(activeSlotPrefill || editingPending);
  const visibleGuidance = canEditSectionSlots ? null : slotGuidance;

  const visibleGridDays: IsoWeekday[] =
    selectedDayIso && selectedDayIso >= 1 && selectedDayIso <= 7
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
                        setDraftState({
                          programmeId: next,
                          academicYearId: "",
                          sectionId: "",
                          staffId: nextStaffId,
                        });
                        setSlotGuidance(null);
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
                        setDraftState({
                          academicYearId: next,
                          sectionId: "",
                          staffId: nextStaffId,
                        });
                        setSlotGuidance(null);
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
                      const pickedSection = sections.find((row) => row.id === next);
                      const matchedAssignment = assignments.find((a) => a.sectionId === next);
                      const nextProgrammeId =
                        draftProgrammeId ||
                        pickedSection?.programmeId ||
                        matchedAssignment?.programmeId ||
                        "";
                      const nextAcademicYearId =
                        draftAcademicYearId || pickedSection?.academicYearId || "";
                      const nextStaffValid =
                        draftStaffId &&
                        staffOptions.some(
                          (s) =>
                            s.id === draftStaffId &&
                            (!nextProgrammeId || s.programmeIds.includes(nextProgrammeId)) &&
                            (!nextAcademicYearId || s.academicYearIds.includes(nextAcademicYearId)) &&
                            (!next || s.sectionIds.includes(next)),
                        );
                      const nextStaffId = nextStaffValid ? draftStaffId : "";
                      setDraftState({
                        programmeId: nextProgrammeId,
                        academicYearId: nextAcademicYearId,
                        sectionId: next,
                        staffId: nextStaffId,
                      });
                      setSlotGuidance(null);
                      if (!next && !appliedSectionId && !appliedStaffId && !nextStaffId) return;
                      void applyContext({
                        programmeId: nextProgrammeId,
                        academicYearId: nextAcademicYearId,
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
                      setDraftState({ staffId: next });
                      setSlotGuidance(null);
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
                    {filteredStaffOptions.length > 0 && otherCampusStaffOptions.length > 0 ? (
                      <>
                        <optgroup label="Assigned in selected scope">
                          {filteredStaffOptions.map((row) => (
                            <option key={row.id} value={row.id}>
                              {row.label}
                            </option>
                          ))}
                        </optgroup>
                        <optgroup label="Other active campus faculty">
                          {otherCampusStaffOptions.map((row) => (
                            <option key={row.id} value={row.id}>
                              {row.label}
                            </option>
                          ))}
                        </optgroup>
                      </>
                    ) : (
                      (filteredStaffOptions.length > 0
                        ? filteredStaffOptions
                        : otherCampusStaffOptions
                      ).map((row) => (
                        <option key={row.id} value={row.id}>
                          {row.label}
                        </option>
                      ))
                    )}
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
                      updateDisplayState({ selectedDate: "" });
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
                        const nextAnchor =
                          mode === "calendar" && !calendarAnchor
                            ? selectedDate || effectiveWeekStart
                            : undefined;
                        updateDisplayState({
                          view: mode,
                          ...(nextAnchor ? { calendarAnchor: nextAnchor } : {}),
                        });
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
            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] text-amber-950"
              role="status"
            >
              <p className="m-0">
                No subject–faculty teaching assignments exist for this section yet. Assign faculty
                here or click an empty cell to create an assignment with a period.
              </p>
              {canManageAssignments ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="compact"
                    onClick={() => setAssignFacultyModalOpen(true)}
                    data-action="TIMETABLE_ASSIGN_FACULTY"
                  >
                    Assign Faculty
                  </Button>
                  <Link
                    href="/academics/admin/academic?tab=faculty-assignments"
                    className="text-[12px] font-semibold underline underline-offset-2"
                  >
                    Faculty Assignments
                  </Link>
                </div>
              ) : null}
            </div>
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
              weekStart={effectiveWeekStart}
              assignments={sectionAssignments}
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
                      updateDisplayState({ calendarAnchor: nextAnchor, selectedDate: "" });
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
                      updateDisplayState({ calendarAnchor: nextAnchor, selectedDate: "" });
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
              {pendingNav || sectionTransitioning ? (
                <div
                  className="flex items-center gap-2 rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-1.5 text-[12px] font-medium text-[var(--issm-ink)]"
                  data-timetable-loading="true"
                  role="status"
                >
                  <span>Loading timetable for the selected filter…</span>
                </div>
              ) : null}
              {visibleGuidance ? (
                <p
                  className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] text-amber-950"
                  data-timetable-guidance="true"
                  role="status"
                >
                  {visibleGuidance}
                </p>
              ) : null}
              {isCivilDate(selectedDate) ? (
                <p className="text-[13px] font-semibold text-[var(--issm-ink)]">
                  Allotments for {formatDisplayDate(selectedDate)}
                </p>
              ) : null}
              <WeekCalendarGrid
                occurrences={contextActive ? calendarOccurrences : []}
                weekStart={effectiveWeekStart}
                days={visibleGridDays}
                showFaculty={!appliedStaffId || Boolean(appliedSectionId)}
                onEmptySlot={
                  canEditSectionSlots
                    ? ({ weekday, startTime, endTime, date }) => {
                        setSlotGuidance(null);
                        setAssignError(null);
                        setEditingPending(null);
                        setQueuedSlotPrefill(null);
                        setSlotPrefill({ weekday, startTime, endTime, date });
                      }
                    : undefined
                }
                onSlotBlocked={
                  !canEditSectionSlots
                    ? (slot) => {
                        setAssignError(null);
                        if (sectionTransitioning && draftSectionId) {
                          setQueuedSlotPrefill({ sectionId: draftSectionId, slot });
                          setSlotGuidance(
                            "Loading timetable for the selected section. Your clicked slot will open automatically once loaded.",
                          );
                          return;
                        }
                        if (appliedStaffId && !appliedSectionId) {
                          setSlotGuidance(
                            "Staff-only view cannot allot new classes. Select Programme, Academic Year, and Section to allot a period.",
                          );
                          return;
                        }
                        setSlotGuidance(
                          "Select Programme, Academic Year, and Section first before clicking an empty cell to allot a class.",
                        );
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
                            setQueuedSlotPrefill(null);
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
                Unsaved allocations ({pendingAllocations.length})
              </p>
              <ul className="space-y-1 text-[13px] text-amber-950">
                {pendingAllocations.map((row) => (
                  <li key={row.clientKey} className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {row.subjectName} · {row.facultyName} · {formatDisplayDate(row.date)} ·{" "}
                      {row.startTime.slice(0, 5)}–{row.endTime.slice(0, 5)} ({row.durationMinutes}m)
                    </span>
                    <AcademicIconActions>
                      <AcademicIconAction
                        label={`Edit pending allocation ${row.subjectName}`}
                        icon="edit"
                        data-action="EDIT"
                        data-record-id={row.clientKey}
                        onClick={() => {
                          setSlotPrefill(null);
                          setEditingPending(row);
                        }}
                      />
                      <AcademicIconAction
                        label={`Remove pending allocation ${row.subjectName}`}
                        icon="delete"
                        data-action="REMOVE"
                        data-record-id={row.clientKey}
                        onClick={() =>
                          setPendingAllocations((current) =>
                            current.filter((item) => item.clientKey !== row.clientKey),
                          )
                        }
                      />
                    </AcademicIconActions>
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
            Matched teaching assignments save as Draft immediately. Remaining queued rows below stay
            local until Save Drafts. Faculty My Timetable shows Draft and Published periods; students
            see Published only. Use Publish on a period detail — drafts are never auto-published.
          </p>
          <Button
            type="button"
            size="compact"
            disabled={!canEditSectionSlots || pendingAllocations.length === 0 || assignPending}
            onClick={assignTimetable}
            data-action="ASSIGN_TIMETABLE"
            loading={assignPending}
            loadingLabel="Saving drafts…"
          >
            Save Drafts
          </Button>
        </div>
      ) : null}

      {dialogOpen && canEditSectionSlots && (activeSlotPrefill || editingPending) ? (
        <TimetableSlotAssignDialog
          key={
            editingPending
              ? `edit-${editingPending.clientKey}`
              : `new-${appliedSectionId}-${activeSlotPrefill!.date}-${activeSlotPrefill!.startTime}`
          }
          open
          sectionId={appliedSectionId}
          weekday={(editingPending?.weekday ?? activeSlotPrefill!.weekday) as IsoWeekday}
          date={editingPending?.date ?? activeSlotPrefill!.date}
          startTime={editingPending?.startTime ?? activeSlotPrefill!.startTime}
          endTime={editingPending?.endTime ?? activeSlotPrefill!.endTime}
          assignments={sectionAssignments}
          sectionContext={{
            campusName,
            programmeId: appliedSection?.programmeId ?? appliedProgrammeId,
            programmeLabel: programmes.find(
              (p) => p.id === (appliedSection?.programmeId ?? appliedProgrammeId),
            )?.label,
            academicYearId: appliedSection?.academicYearId ?? appliedAcademicYearId,
            academicYearLabel: academicYears.find(
              (y) => y.id === (appliedSection?.academicYearId ?? appliedAcademicYearId),
            )?.label,
            batchId: appliedSection?.batchId,
            semesterId: appliedSection?.semesterId ?? appliedAssignment?.semesterId,
            semesterLabel: semesters.find(
              (s) => s.id === (appliedSection?.semesterId ?? appliedAssignment?.semesterId),
            )?.label,
            sectionLabel: appliedSection?.label,
          }}
          eligibleSubjects={subjects}
          eligibleFaculty={eligibleFaculty}
          canCreateAssignment={canManageAssignments}
          initial={editingPending}
          onClose={() => {
            setSlotPrefill(null);
            setQueuedSlotPrefill(null);
            setEditingPending(null);
          }}
          onAdd={saveDraftPeriod}
          onIntegratedSave={async (slotInput) => {
            const res = await saveIntegratedTimetableSlotAction({
              sectionId: appliedSectionId,
              subjectId: slotInput.subjectId,
              facultyProfileId: slotInput.facultyProfileId,
              dayOfWeek: slotInput.weekday,
              slotDate: slotInput.date,
              startTime: slotInput.startTime,
              endTime: slotInput.endTime,
              effectiveFrom: slotInput.effectiveFrom,
              effectiveTo: slotInput.effectiveTo,
              createAssignmentIfMissing: slotInput.createAssignmentIfMissing,
              changeReason: slotInput.changeReason,
            });
            if (res.ok) {
              setAssignMessage(res.message);
              report({ ok: true, message: res.message }, { success: res.message });
              softRefresh();
            }
            return res;
          }}
          onCreateAssignmentFirst={async (assignInput) => {
            const progId = appliedSection?.programmeId ?? appliedProgrammeId;
            const batchId = appliedSection?.batchId ?? "";
            const semId = appliedSection?.semesterId ?? appliedAssignment?.semesterId ?? "";
            const payload = new FormData();
            payload.set("facultyProfileId", assignInput.facultyProfileId);
            payload.set("programmeId", progId);
            payload.set("batchId", batchId);
            payload.set("semesterId", semId);
            payload.set("sectionId", appliedSectionId);
            payload.set("subjectId", assignInput.subjectId);
            payload.set("effectiveFrom", assignInput.effectiveFrom);
            if (assignInput.effectiveTo) payload.set("effectiveTo", assignInput.effectiveTo);
            if (assignInput.changeReason) payload.set("changeReason", assignInput.changeReason);
            const res = await createAssignmentAction(payload);
            if (res.ok) {
              report({ ok: true, message: res.message }, { success: res.message });
              softRefresh();
              return { ok: true, message: res.message, assignmentId: res.assignmentId };
            }
            return { ok: false, message: res.message };
          }}
        />
      ) : null}

      {assignFacultyModalOpen && canManageAssignments && appliedSectionId ? (
        <AcademicDialog
          title="Assign Faculty"
          size="workspace"
          onClose={() => setAssignFacultyModalOpen(false)}
          footer={
            <>
              <Button
                type="button"
                size="compact"
                variant="outline"
                onClick={() => setAssignFacultyModalOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="compact" form="timetable-assign-faculty-form">
                Save Assignment
              </Button>
            </>
          }
        >
          <AssignmentForm
            formId="timetable-assign-faculty-form"
            hideSubmit
            campusName={campusName}
            initialContext={{
              programmeId: appliedSection?.programmeId ?? appliedProgrammeId,
              academicYearId: appliedSection?.academicYearId ?? appliedAcademicYearId,
              batchId: appliedSection?.batchId,
              semesterId: appliedSection?.semesterId ?? appliedAssignment?.semesterId,
              sectionId: appliedSectionId,
            }}
            options={{
              faculty: eligibleFaculty,
              programmes,
              academicYears,
              batches,
              semesters: semesters.map((s) => ({
                id: s.id,
                label: s.label,
                programmeId: s.programmeId ?? "",
              })),
              sections: sections.map((sec) => ({
                id: sec.id,
                label: sec.label,
                batchId: sec.batchId ?? "",
                semesterId: sec.semesterId ?? "",
                academicYearId: sec.academicYearId ?? null,
              })),
              subjects,
            }}
          />
        </AcademicDialog>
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
                  assignments={sectionAssignments}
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
