"use client";

import { useMemo, useState } from "react";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import { Field } from "@/components/academic/fields";
import { Button } from "@/components/ui/button";
import { formatDisplayDate } from "@/lib/datetime/display-format";
import { addMinutesToTime, timeToMinutes } from "@/lib/timetable/periods";
import { ISO_WEEKDAY_LABELS, type IsoWeekday } from "@/types/timetable";

export const TIMETABLE_DURATION_OPTIONS = [45, 60, 75, 90, 120] as const;

export type TimetableSlotAssignmentInput = {
  clientKey: string;
  facultyAssignmentId: string;
  subjectId: string;
  subjectName: string;
  facultyName: string;
  weekday: IsoWeekday;
  date: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  room?: string;
};

type AssignmentOption = {
  id: string;
  sectionId: string;
  subjectId?: string;
  subjectName?: string;
  facultyProfileId?: string;
  facultyName?: string;
};

type SectionContextInfo = {
  campusName?: string | null;
  programmeId?: string;
  programmeLabel?: string;
  academicYearId?: string | null;
  academicYearLabel?: string;
  batchId?: string;
  semesterId?: string;
  semesterLabel?: string;
  sectionLabel?: string;
};

type Props = {
  open: boolean;
  sectionId: string;
  weekday: IsoWeekday;
  date: string;
  startTime: string;
  endTime: string;
  assignments: AssignmentOption[];
  sectionContext?: SectionContextInfo;
  eligibleSubjects?: Array<{ id: string; label: string; programmeId?: string; semesterId?: string | null }>;
  eligibleFaculty?: Array<{ id: string; label: string }>;
  canCreateAssignment?: boolean;
  onClose: () => void;
  /** Persist an existing matched teaching assignment as a DRAFT period (not client-only pending). */
  onAdd: (row: TimetableSlotAssignmentInput) => string | null | void | Promise<string | null | void>;
  onIntegratedSave?: (input: {
    subjectId: string;
    facultyProfileId: string;
    weekday: IsoWeekday;
    date: string;
    startTime: string;
    endTime: string;
    effectiveFrom: string;
    effectiveTo: string | null;
    createAssignmentIfMissing: boolean;
    changeReason: string;
  }) => Promise<{ ok: boolean; message: string; missingAtomicRpc?: boolean }>;
  onCreateAssignmentFirst?: (input: {
    subjectId: string;
    facultyProfileId: string;
    effectiveFrom: string;
    effectiveTo: string | null;
    changeReason: string;
  }) => Promise<{ ok: boolean; message: string; assignmentId?: string }>;
  initial?: TimetableSlotAssignmentInput | null;
};

export function TimetableSlotAssignDialog({
  open,
  sectionId,
  weekday,
  date,
  startTime: initialStart,
  endTime: initialEnd,
  assignments,
  sectionContext,
  eligibleSubjects = [],
  eligibleFaculty = [],
  canCreateAssignment = false,
  onClose,
  onAdd,
  onIntegratedSave,
  onCreateAssignmentFirst,
  initial = null,
}: Props) {
  const [localCreatedAssignments, setLocalCreatedAssignments] = useState<AssignmentOption[]>([]);

  const sectionAssignments = useMemo(() => {
    const merged = [...assignments, ...localCreatedAssignments];
    return merged.filter(
      (row) => row.sectionId === sectionId && row.subjectId && row.facultyProfileId,
    );
  }, [assignments, localCreatedAssignments, sectionId]);

  const subjects = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of sectionAssignments) {
      if (row.subjectId) map.set(row.subjectId, row.subjectName ?? row.subjectId);
    }
    if (canCreateAssignment) {
      for (const s of eligibleSubjects) {
        if (sectionContext?.programmeId && s.programmeId && s.programmeId !== sectionContext.programmeId) {
          continue;
        }
        if (
          sectionContext?.semesterId &&
          s.semesterId &&
          s.semesterId !== sectionContext.semesterId
        ) {
          continue;
        }
        if (!map.has(s.id)) map.set(s.id, s.label);
      }
    }
    return [...map.entries()].map(([id, label]) => ({ id, label }));
  }, [canCreateAssignment, eligibleSubjects, sectionAssignments, sectionContext]);

  const initialAssignment = initial
    ? sectionAssignments.find((row) => row.id === initial.facultyAssignmentId)
    : undefined;

  const [subjectId, setSubjectId] = useState(initial?.subjectId ?? "");
  const [selectedFacultyProfileId, setSelectedFacultyProfileId] = useState(
    initialAssignment?.facultyProfileId ?? "",
  );
  const [facultySearch, setFacultySearch] = useState("");
  const [slotDate, setSlotDate] = useState(initial?.date ?? date);
  const [room, setRoom] = useState(initial?.room ?? "");
  const [startTime, setStartTime] = useState(initial?.startTime ?? initialStart);
  const initialDuration = initial
    ? initial.durationMinutes
    : Math.max(45, timeToMinutes(initialEnd) - timeToMinutes(initialStart));
  const [durationMinutes, setDurationMinutes] = useState(
    (TIMETABLE_DURATION_OPTIONS as readonly number[]).includes(initialDuration)
      ? initialDuration
      : 45,
  );
  const [createAssignmentConfirmed, setCreateAssignmentConfirmed] = useState(false);
  const [effectiveFrom, setEffectiveFrom] = useState(date || new Date().toISOString().slice(0, 10));
  const [effectiveTo, setEffectiveTo] = useState("");
  const [changeReason, setChangeReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [showCreateFirstFallback, setShowCreateFirstFallback] = useState(false);

  const endTime = addMinutesToTime(startTime, durationMinutes);

  const assignedForSubject = useMemo(
    () => sectionAssignments.filter((row) => row.subjectId === subjectId),
    [sectionAssignments, subjectId],
  );

  const facultyChoices = useMemo(() => {
    const query = facultySearch.trim().toLowerCase();
    const assignedByProfile = new Map<string, AssignmentOption>();
    for (const row of assignedForSubject) {
      if (row.facultyProfileId) assignedByProfile.set(row.facultyProfileId, row);
    }
    const list: Array<{
      facultyProfileId: string;
      label: string;
      assignment?: AssignmentOption;
    }> = [];
    const seen = new Set<string>();
    for (const row of assignedForSubject) {
      if (!row.facultyProfileId || seen.has(row.facultyProfileId)) continue;
      seen.add(row.facultyProfileId);
      list.push({
        facultyProfileId: row.facultyProfileId,
        label: row.facultyName ?? row.facultyProfileId,
        assignment: row,
      });
    }
    if (canCreateAssignment && subjectId) {
      for (const f of eligibleFaculty) {
        if (seen.has(f.id)) continue;
        seen.add(f.id);
        list.push({
          facultyProfileId: f.id,
          label: f.label,
          assignment: assignedByProfile.get(f.id),
        });
      }
    }
    if (!query) return list;
    return list.filter((item) => item.label.toLowerCase().includes(query));
  }, [assignedForSubject, canCreateAssignment, eligibleFaculty, facultySearch, subjectId]);

  const matchedAssignment = useMemo(
    () =>
      subjectId && selectedFacultyProfileId
        ? sectionAssignments.find(
            (row) =>
              row.subjectId === subjectId && row.facultyProfileId === selectedFacultyProfileId,
          ) ?? null
        : null,
    [sectionAssignments, selectedFacultyProfileId, subjectId],
  );

  const needsNewAssignment =
    Boolean(subjectId && selectedFacultyProfileId && !matchedAssignment) && canCreateAssignment;

  if (!open) return null;

  const contextSummary = [
    sectionContext?.campusName ? `Campus: ${sectionContext.campusName}` : null,
    sectionContext?.programmeLabel,
    sectionContext?.academicYearLabel,
    sectionContext?.semesterLabel,
    sectionContext?.sectionLabel,
  ]
    .filter(Boolean)
    .join(" · ");

  async function submit() {
    setError(null);
    setStatusMessage(null);
    setShowCreateFirstFallback(false);

    if (!subjectId) {
      setError("Select a subject.");
      return;
    }
    if (!selectedFacultyProfileId) {
      setError("Select a faculty member.");
      return;
    }
    if (!slotDate || !/^\d{4}-\d{2}-\d{2}$/.test(slotDate)) {
      setError("Select a specific calendar date for this class.");
      return;
    }
    if (timeToMinutes(startTime) >= timeToMinutes(endTime)) {
      setError("Start time must be before end time.");
      return;
    }

    if (matchedAssignment) {
      setBusy(true);
      try {
        const rejection = await onAdd({
          clientKey:
            initial?.clientKey ??
            `${slotDate}-${startTime.slice(0, 5)}-${String(Date.now()).slice(-8)}`.slice(0, 40),
          facultyAssignmentId: matchedAssignment.id,
          subjectId: matchedAssignment.subjectId ?? subjectId,
          subjectName:
            matchedAssignment.subjectName ??
            subjects.find((s) => s.id === subjectId)?.label ??
            subjectId,
          facultyName: matchedAssignment.facultyName ?? "Faculty",
          weekday,
          date: slotDate,
          startTime,
          endTime,
          durationMinutes,
          room: room.trim() || undefined,
        });
        if (typeof rejection === "string" && rejection) {
          setError(rejection);
          return;
        }
        onClose();
      } finally {
        setBusy(false);
      }
      return;
    }

    if (!canCreateAssignment || !onIntegratedSave) {
      setError("Selected faculty is not assigned to this subject in this section.");
      return;
    }
    if (!createAssignmentConfirmed) {
      setError(
        "No existing teaching assignment matches this subject and faculty. Tick the confirmation box to create the assignment and timetable period together, or assign faculty first.",
      );
      return;
    }
    if (!effectiveFrom) {
      setError("Assignment effective start date is required.");
      return;
    }
    if (effectiveTo && effectiveTo < effectiveFrom) {
      setError("Effective end date cannot be before start date.");
      return;
    }

    setBusy(true);
    try {
      const res = await onIntegratedSave({
        subjectId,
        facultyProfileId: selectedFacultyProfileId,
        weekday,
        date: slotDate,
        startTime,
        endTime,
        effectiveFrom,
        effectiveTo: effectiveTo || null,
        createAssignmentIfMissing: true,
        changeReason,
      });
      if (!res.ok) {
        setError(res.message);
        if (res.missingAtomicRpc) {
          setShowCreateFirstFallback(true);
        }
        return;
      }
      onClose();
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateAssignmentFirst() {
    if (!onCreateAssignmentFirst || !subjectId || !selectedFacultyProfileId || busy) return;
    setError(null);
    setStatusMessage(null);
    setBusy(true);
    try {
      const res = await onCreateAssignmentFirst({
        subjectId,
        facultyProfileId: selectedFacultyProfileId,
        effectiveFrom: effectiveFrom || date,
        effectiveTo: effectiveTo || null,
        changeReason: changeReason || "Created from Timetable slot",
      });
      if (!res.ok) {
        setError(res.message);
        return;
      }
      const subjectLabel = subjects.find((s) => s.id === subjectId)?.label ?? subjectId;
      const facultyLabel =
        eligibleFaculty.find((f) => f.id === selectedFacultyProfileId)?.label ?? "Faculty";
      if (res.assignmentId) {
        setLocalCreatedAssignments((prev) => [
          ...prev,
          {
            id: res.assignmentId!,
            sectionId,
            subjectId,
            subjectName: subjectLabel,
            facultyProfileId: selectedFacultyProfileId,
            facultyName: facultyLabel,
          },
        ]);
      }
      setShowCreateFirstFallback(false);
      setCreateAssignmentConfirmed(false);
      setStatusMessage("Teaching assignment created. Click Save Draft Period to persist the class.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AcademicDialog
      title={initial ? "Edit draft allocation" : "Assign class"}
      size="workspace"
      onClose={onClose}
      footer={
        <>
          <Button type="button" size="compact" variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          {showCreateFirstFallback && onCreateAssignmentFirst ? (
            <Button
              type="button"
              size="compact"
              variant="outline"
              onClick={() => void handleCreateAssignmentFirst()}
              loading={busy}
              loadingLabel="Creating assignment…"
            >
              Create Teaching Assignment First
            </Button>
          ) : null}
          <Button
            type="button"
            size="compact"
            onClick={() => void submit()}
            loading={busy}
            loadingLabel="Saving…"
          >
            {initial
              ? "Update & Save Draft"
              : needsNewAssignment
                ? "Create Assignment & Save Draft"
                : "Save Draft Period"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {contextSummary ? (
          <p className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-1.5 text-[12px] font-medium text-[var(--issm-ink)]">
            {contextSummary}
          </p>
        ) : null}
        <p className="text-[13px] text-[var(--issm-muted)]">
          Date-specific class on <strong>{formatDisplayDate(slotDate)}</strong> ({ISO_WEEKDAY_LABELS[weekday]}) — does not repeat weekly.{" "}
          {needsNewAssignment
            ? "Creates teaching assignment and saves a Draft period."
            : "Saves a Draft period immediately — Publish separately when ready."}
        </p>

        {subjects.length === 0 ? (
          <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] text-amber-950">
            No eligible subjects exist for this section yet. Add subjects in Academic Setup first.
          </p>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field name="subjectId" label="Subject">
            <select
              id="subjectId"
              value={subjectId}
              onChange={(event) => {
                setSubjectId(event.target.value);
                setSelectedFacultyProfileId("");
                setCreateAssignmentConfirmed(false);
                setShowCreateFirstFallback(false);
                setStatusMessage(null);
                setError(null);
              }}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="">{subjects.length ? "Select subject" : "No subjects available"}</option>
              {subjects.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.label}
                </option>
              ))}
            </select>
          </Field>

          <Field name="facultySearchSlot" label="Search faculty">
            <input
              id="facultySearchSlot"
              type="search"
              value={facultySearch}
              disabled={!subjectId}
              onChange={(event) => setFacultySearch(event.target.value)}
              placeholder="Filter active campus faculty…"
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-60"
            />
          </Field>

          <div className="sm:col-span-2">
            <Field name="facultyProfileId" label="Faculty">
              <select
                id="facultyProfileId"
                value={selectedFacultyProfileId}
                disabled={!subjectId}
                onChange={(event) => {
                  setSelectedFacultyProfileId(event.target.value);
                  setCreateAssignmentConfirmed(false);
                  setShowCreateFirstFallback(false);
                  setStatusMessage(null);
                  setError(null);
                }}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-60"
              >
                <option value="">{subjectId ? "Select faculty" : "Select subject first"}</option>
                {facultyChoices.map((row) => (
                  <option key={row.facultyProfileId} value={row.facultyProfileId}>
                    {row.assignment ? `${row.label} (Assigned — will reuse)` : `${row.label} (Unassigned)`}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <Field name="classDate" label="Class date (required)">
            <input
              id="classDate"
              type="date"
              required
              value={slotDate}
              onChange={(event) => {
                setSlotDate(event.target.value);
                if (!effectiveFrom || effectiveFrom === date) {
                  setEffectiveFrom(event.target.value);
                }
              }}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            />
          </Field>
          <Field name="room" label="Classroom / Room (optional)">
            <input
              id="room"
              type="text"
              maxLength={80}
              value={room}
              onChange={(event) => setRoom(event.target.value)}
              placeholder="e.g., Room 204 or Seminar Hall"
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            />
          </Field>
          <Field name="startTime" label="Start time">
            <input
              id="startTime"
              type="time"
              value={startTime.slice(0, 5)}
              onChange={(event) => setStartTime(event.target.value)}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            />
          </Field>
          <Field name="duration" label="Duration">
            <select
              id="duration"
              value={durationMinutes}
              onChange={(event) => setDurationMinutes(Number(event.target.value))}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              {TIMETABLE_DURATION_OPTIONS.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {minutes} minutes
                </option>
              ))}
            </select>
          </Field>
          <Field name="endTime" label="End time">
            <input
              id="endTime"
              type="time"
              readOnly
              value={endTime.slice(0, 5)}
              className="flex h-10 w-full rounded-md border border-input bg-[#f7f8fb] px-3 text-sm"
            />
          </Field>
        </div>

        {matchedAssignment ? (
          <p
            className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-[12px] font-medium text-emerald-900"
            role="status"
          >
            Existing active teaching assignment found — it will be reused for this period.
          </p>
        ) : null}

        {needsNewAssignment ? (
          <div className="space-y-2.5 rounded-md border border-amber-300 bg-amber-50/70 p-3">
            <label className="flex items-start gap-2 text-[13px] font-medium text-amber-950">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={createAssignmentConfirmed}
                onChange={(event) => setCreateAssignmentConfirmed(event.target.checked)}
              />
              <span>
                No active teaching assignment exists for this subject and faculty. Create the
                canonical teaching assignment and save this timetable period together.
              </span>
            </label>
            <div className="grid gap-2 sm:grid-cols-3">
              <Field name="slotEffectiveFrom" label="Assignment start date">
                <input
                  id="slotEffectiveFrom"
                  type="date"
                  value={effectiveFrom}
                  onChange={(event) => setEffectiveFrom(event.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-white px-2.5 text-[13px]"
                />
              </Field>
              <Field name="slotEffectiveTo" label="End date (optional)">
                <input
                  id="slotEffectiveTo"
                  type="date"
                  value={effectiveTo}
                  onChange={(event) => setEffectiveTo(event.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-white px-2.5 text-[13px]"
                />
              </Field>
              <Field name="slotChangeReason" label="Reason (optional)">
                <input
                  id="slotChangeReason"
                  type="text"
                  value={changeReason}
                  onChange={(event) => setChangeReason(event.target.value)}
                  placeholder="Timetable allocation"
                  className="flex h-9 w-full rounded-md border border-input bg-white px-2.5 text-[13px]"
                />
              </Field>
            </div>
          </div>
        ) : null}

        {statusMessage ? (
          <p className="text-[13px] font-medium text-emerald-800" role="status">
            {statusMessage}
          </p>
        ) : null}

        {error ? (
          <p className="text-[13px] text-destructive" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </AcademicDialog>
  );
}
