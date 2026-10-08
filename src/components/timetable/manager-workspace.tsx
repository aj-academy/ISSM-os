"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import { TimetableCreateForm } from "@/components/timetable/timetable-form";
import { ExceptionForms, PublishArchiveButtons } from "@/components/timetable/timetable-actions";
import { WeekCalendarGrid } from "@/components/timetable/week-calendar-grid";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { loadTimetableHistoryAction } from "@/server/actions/timetable-history";
import type { EffectiveOccurrence, TimetableEntry, TimetableClassLabel, IsoWeekday } from "@/types/timetable";

function shiftWeek(weekStart: string | null, days: number) {
  const base = weekStart ? new Date(`${weekStart}T00:00:00`) : new Date();
  // Monday of current week if no weekStart
  if (!weekStart) {
    const day = base.getDay();
    const mondayOffset = day === 0 ? -6 : 1 - day;
    base.setDate(base.getDate() + mondayOffset);
  }
  base.setDate(base.getDate() + days);
  return base.toISOString().slice(0, 10);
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
  }>;
  academicYears?: Array<{ id: string; label: string }>;
}) {
  const router = useRouter();
  const [academicYearId, setAcademicYearId] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [view, setView] = useState<"week" | "day">("week");
  const [selectedDay, setSelectedDay] = useState<IsoWeekday>(1);
  const [addOpen, setAddOpen] = useState(false);
  const [slotPrefill, setSlotPrefill] = useState<{ weekday: IsoWeekday; startTime: string } | null>(null);
  const [detail, setDetail] = useState<EffectiveOccurrence | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyItems, setHistoryItems] = useState<
    Array<{ id: string; summary: string; actorLabel: string; at: string }>
  >([]);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const sectionOptions = useMemo(() => {
    const mapped = sections.filter((row) =>
      assignments.some((assignment) => assignment.sectionId === row.id),
    );
    if (!academicYearId) return mapped;
    return mapped.filter((row) => !row.academicYearId || row.academicYearId === academicYearId);
  }, [academicYearId, assignments, sections]);

  const selectedSection = sectionOptions.find((row) => row.id === sectionId);
  const selectedAssignment = assignments.find((row) => row.sectionId === sectionId);
  const contextLabel = [
    programmes.find((row) => row.id === selectedAssignment?.programmeId)?.label,
    semesters.find((row) => row.id === selectedAssignment?.semesterId)?.label,
    selectedSection?.label,
  ]
    .filter(Boolean)
    .join(" · ");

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

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Timetable</CardTitle>
          <CardDescription>
            Choose Academic Year and Section, then manage classes on the weekly calendar.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <select
              value={academicYearId}
              onChange={(event) => {
                setAcademicYearId(event.target.value);
                setSectionId("");
              }}
              className="h-[34px] rounded-md border border-input px-3 text-[13px]"
            >
              <option value="">Academic Year</option>
              {academicYears.map((row) => (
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
              <Button type="button" size="compact" variant={view === "week" ? "default" : "outline"} onClick={() => setView("week")}>
                Week
              </Button>
              <Button type="button" size="compact" variant={view === "day" ? "default" : "outline"} onClick={() => setView("day")}>
                Day
              </Button>
            </div>
            <div className="flex gap-1">
              <Button type="button" size="compact" variant="outline" onClick={() => goWeek(shiftWeek(weekStart, -7))}>
                Previous
              </Button>
              <Button
                type="button"
                size="compact"
                variant="outline"
                onClick={() => goWeek(shiftWeek(null, 0))}
              >
                Today
              </Button>
              <Button type="button" size="compact" variant="outline" onClick={() => goWeek(shiftWeek(weekStart, 7))}>
                Next
              </Button>
            </div>
            <Button
              type="button"
              size="compact"
              onClick={() => {
                setSlotPrefill(null);
                setAddOpen(true);
              }}
            >
              + Add Class
            </Button>
          </div>
          {contextLabel ? (
            <p className="text-[13px] text-[var(--issm-muted)]">{contextLabel}</p>
          ) : (
            <p className="text-[13px] text-[var(--issm-muted)]">Select a section to focus the calendar.</p>
          )}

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
            onEmptySlot={({ weekday, startTime }) => {
              setSlotPrefill({ weekday, startTime });
              setAddOpen(true);
            }}
            onClassClick={setDetail}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Class lifecycle</CardTitle>
          <CardDescription>Publish drafts and manage exceptions for existing classes.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {items.length === 0 ? (
            <p className="text-sm text-muted-foreground">No timetable entries match the current filters.</p>
          ) : null}
          {items.map((row) => (
            <div key={row.id} className="space-y-2 border-b border-border pb-4">
              <p className="text-sm font-medium">
                {row.label?.subjectName ?? "Subject"} · {row.schedule_type} · {row.start_time.slice(0, 5)}–
                {row.end_time.slice(0, 5)} · {row.status}
              </p>
              <p className="text-xs text-muted-foreground">
                {row.label?.programmeName} · {row.label?.sectionName} · {row.label?.facultyName}
                {row.room ? ` · ${row.room}` : ""} · v{row.version}
              </p>
              <PublishArchiveButtons id={row.id} version={row.version} status={row.status} />
              {row.status === "PUBLISHED" && row.schedule_type === "WEEKLY" ? (
                <ExceptionForms entryId={row.id} />
              ) : null}
            </div>
          ))}
        </CardContent>
      </Card>

      {addOpen ? (
        <AcademicDialog
          title="Add class"
          size="workspace"
          onClose={() => setAddOpen(false)}
        >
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
          onClose={() => setDetail(null)}
          footer={
            <>
              <Button type="button" size="compact" variant="outline" onClick={() => setDetail(null)}>
                Close
              </Button>
              <Button type="button" size="compact" variant="outline" onClick={() => void openHistory(detail.entryId)}>
                History
              </Button>
            </>
          }
        >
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
