"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronRight, Copy, Mail, Phone, Plus, Search, Upload } from "lucide-react";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import { useIssmConfirm } from "@/components/feedback/issm-confirm-provider";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { Button } from "@/components/ui/button";
import { PlacementMoreMenu } from "@/components/placement/placement-more-menu";
import { PlacementModal, PlacementModalFooter } from "@/components/placement/placement-modal";
import {
  PlacementFeedback,
  PlacementPageHeader,
  PlacementStaffSurface,
  PlacementSummaryStats,
  PlacementToolbar,
} from "@/components/placement/placement-ui";
import { PLACEMENT_FILTER_SELECT, PLACEMENT_TD } from "@/components/placement/placement-table";
import {
  PLACEMENT_CAMPUSES,
  PLACEMENT_HOUSES,
  PLACEMENT_SECTIONS,
  PLACEMENT_SPECIALIZATIONS,
  PLACEMENT_STUDENT_FIELDS,
  PLACEMENT_YEARS,
  emptyQualificationFilter,
  emptyQualificationInput,
  matchesQualificationFilter,
  placementCampusLabel,
  placementContactDisplay,
  placementDisplayValue,
  placementHouseLabel,
  placementImportDetailLabel,
  placementImportStatusLabel,
  placementMentorLabel,
  placementPreviewCounts,
  qualificationFilterIsActive,
  suggestColumnMapping,
  type ConsolidatedStudent,
  type PlacementHouse,
  type PlacementQualificationInput,
  type PlacementStudentFieldKey,
  type QualificationFilter,
} from "@/lib/placement/student-dataset";
import { studentContactActions } from "@/lib/placement/company-contact";
import {
  PLACEMENT_STUDENT_DELETE_UNSUPPORTED,
  placementStudentSelectionCsv,
  placementStudentsForExport,
} from "@/lib/placement/student-selection-export";
import { parsePlacementSpreadsheet } from "@/lib/placement/student-spreadsheet";
import {
  confirmPlacementStudentImportAction,
  createPlacementMentorAction,
  fetchPlacementStudentsFromAcademicsAction,
  initializeInitialPlacementMentorsAction,
  listPlacementMentorsAction,
  listPlacementStudentDatasetAction,
  previewPlacementStudentImportAction,
  renamePlacementMentorAction,
  savePlacementStudentDataAction,
  searchPlacementStudentsForEntryAction,
  setPlacementMentorStatusAction,
} from "@/server/actions/placement";

const PAGE_SIZE = 10;
const selectClass = PLACEMENT_FILTER_SELECT;
const REQUIRED_IMPORT_FIELDS = PLACEMENT_STUDENT_FIELDS.filter((field) => !field.optionalImport);

type MentorOption = {
  id: string;
  mentorName: string;
  status: "ACTIVE" | "INACTIVE";
};

type PreviewRow = {
  rowNumber: number;
  status: "MATCHED" | "UNMATCHED" | "NEEDS_REVIEW" | "INVALID";
  fields: PlacementQualificationInput;
  errors: string[];
};

type ParsedFile = {
  file: File;
  headers: string[];
  rowCount: number;
  mapping: Partial<Record<PlacementStudentFieldKey, string>>;
};

const STUDENT_COLUMNS: readonly IssmDataTableColumn<ConsolidatedStudent>[] = [
  { key: "select", label: "Select", sortable: false, getValue: () => "" },
  { key: "name", label: "Name", getValue: (student) => student.name },
  { key: "campus", label: "Campus", getValue: (student) => placementCampusLabel(student.campus) },
  { key: "year", label: "Year", getValue: (student) => student.year ?? "" },
  { key: "specialization", label: "Specialization", getValue: (student) => student.specialization ?? "" },
  { key: "section", label: "Section", getValue: (student) => student.section ?? "" },
  { key: "house", label: "House", getValue: (student) => placementHouseLabel(student.house) },
  { key: "mentor", label: "Mentor", getValue: (student) => placementMentorLabel(student.mentorName) },
  {
    key: "mobile",
    label: "Mobile Number",
    getValue: (student) => placementContactDisplay(student.mobile),
  },
  {
    key: "email",
    label: "Email Address",
    getValue: (student) => placementContactDisplay(student.officialEmail),
  },
  {
    key: "ugPercentage",
    label: "UG Percentage",
    getValue: (student) => (student.ugPercentage == null ? "" : String(student.ugPercentage)),
  },
  { key: "actions", label: "Actions", sortable: false, getValue: () => "" },
];

async function copyContactValue(value: string, label: string) {
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    window.prompt(`Copy ${label}`, value);
  }
}

function StudentContactActions({ student }: { student: ConsolidatedStudent }) {
  const actions = studentContactActions({
    email: student.officialEmail,
    mobile: student.mobile,
  });
  const email = student.officialEmail?.trim() ?? "";
  const mobile = student.mobile?.trim() ?? "";
  if (!email && !mobile) {
    return <p className="text-sm text-[var(--issm-muted)]">Contact details not provided.</p>;
  }
  return (
    <div className="flex flex-wrap gap-2">
      {mobile ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void copyContactValue(mobile, "mobile number")}
        >
          <Copy className="size-3.5" aria-hidden />
          Copy phone
        </Button>
      ) : null}
      {email ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void copyContactValue(email, "email address")}
        >
          <Copy className="size-3.5" aria-hidden />
          Copy email
        </Button>
      ) : null}
      {actions.phone ? (
        <Button type="button" variant="outline" size="sm" asChild>
          <a href={actions.phone.href} aria-label={actions.phone.label}>
            <Phone className="size-3.5" aria-hidden />
            Call
          </a>
        </Button>
      ) : null}
      {actions.email ? (
        <Button type="button" variant="outline" size="sm" asChild>
          <a href={actions.email.href} aria-label={actions.email.label}>
            <Mail className="size-3.5" aria-hidden />
            Email
          </a>
        </Button>
      ) : null}
    </div>
  );
}

const MENTOR_COLUMNS: readonly IssmDataTableColumn<MentorOption>[] = [
  { key: "name", label: "Name", getValue: (mentor) => mentor.mentorName },
  { key: "status", label: "Status", getValue: (mentor) => (mentor.status === "ACTIVE" ? "Active" : "Inactive") },
  { key: "actions", label: "Actions", sortable: false, getValue: () => "" },
];

const PREVIEW_COLUMNS: readonly IssmDataTableColumn<PreviewRow>[] = [
  { key: "name", label: "Name", getValue: (row) => placementDisplayValue(row.fields.name) },
  { key: "campus", label: "Campus", getValue: (row) => placementDisplayValue(row.fields.campus) },
  { key: "year", label: "Year", getValue: (row) => placementDisplayValue(row.fields.year) },
  {
    key: "specialization",
    label: "Specialization",
    getValue: (row) => placementDisplayValue(row.fields.specialization),
  },
  { key: "section", label: "Section", getValue: (row) => placementDisplayValue(row.fields.section) },
  { key: "status", label: "Status", getValue: (row) => placementImportStatusLabel(row.status) },
  { key: "details", label: "Details", sortable: false, getValue: () => "" },
];

function StudentFields({
  form,
  onChange,
  mentors,
  preserveMentor,
}: {
  form: PlacementQualificationInput;
  onChange: (next: PlacementQualificationInput) => void;
  mentors: MentorOption[];
  preserveMentor?: MentorOption | null;
}) {
  const activeMentors = mentors.filter((mentor) => mentor.status === "ACTIVE");
  const mentorChoices =
    preserveMentor &&
    preserveMentor.status === "INACTIVE" &&
    !activeMentors.some((mentor) => mentor.id === preserveMentor.id)
      ? [preserveMentor, ...activeMentors]
      : activeMentors;

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {PLACEMENT_STUDENT_FIELDS.map((field) => {
        if (field.kind === "house") {
          return (
            <label key={field.key} className="space-y-1 text-sm">
              <span>{field.label}</span>
              <select
                className={`${selectClass} w-full`}
                value={form.house ?? ""}
                onChange={(event) => onChange({ ...form, house: event.target.value })}
              >
                <option value="">Not Assigned</option>
                {PLACEMENT_HOUSES.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
          );
        }
        if (field.kind === "mentor") {
          return (
            <label key={field.key} className="space-y-1 text-sm">
              <span>{field.label}</span>
              <select
                className={`${selectClass} w-full`}
                value={form.mentorId ?? ""}
                onChange={(event) => onChange({ ...form, mentorId: event.target.value })}
              >
                <option value="">Not Assigned</option>
                {mentorChoices.map((mentor) => (
                  <option key={mentor.id} value={mentor.id}>
                    {mentor.mentorName}
                    {mentor.status === "INACTIVE" ? " (Inactive)" : ""}
                  </option>
                ))}
              </select>
            </label>
          );
        }
        return (
          <label key={field.key} className="space-y-1 text-sm">
            <span>{field.label}</span>
            {field.kind === "text" || field.kind === "percent" || field.kind === "cgpa" ? (
              <input
                className={`${selectClass} w-full`}
                value={form[field.key] ?? ""}
                onChange={(event) => onChange({ ...form, [field.key]: event.target.value })}
              />
            ) : (
              <select
                className={`${selectClass} w-full`}
                value={form[field.key] ?? ""}
                onChange={(event) => onChange({ ...form, [field.key]: event.target.value })}
              >
                <option value="">Select</option>
                {(field.kind === "campus"
                  ? PLACEMENT_CAMPUSES
                  : field.kind === "year"
                    ? PLACEMENT_YEARS
                    : field.kind === "specialization"
                      ? PLACEMENT_SPECIALIZATIONS
                      : PLACEMENT_SECTIONS
                ).map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            )}
          </label>
        );
      })}
    </div>
  );
}

export function PlacementStudentDataWorkspace() {
  const { confirm } = useIssmConfirm();
  const { ask, report } = useGuardedMutation();
  const closeLock = useRef(false);
  const [students, setStudents] = useState<ConsolidatedStudent[]>([]);
  const [mentors, setMentors] = useState<MentorOption[]>([]);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<QualificationFilter>(emptyQualificationFilter());
  const [moreFilters, setMoreFilters] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [mentorsOpen, setMentorsOpen] = useState(false);
  const [formMode, setFormMode] = useState<"add" | "edit" | null>(null);
  const [detail, setDetail] = useState<ConsolidatedStudent | null>(null);
  const [form, setForm] = useState<PlacementQualificationInput>(emptyQualificationInput());
  const [formBaseline, setFormBaseline] = useState<PlacementQualificationInput>(emptyQualificationInput());
  const [studentId, setStudentId] = useState<string | null>(null);
  const [hits, setHits] = useState<Array<{ studentId: string; fullName: string; registerNumber: string }>>([]);
  const [preserveMentor, setPreserveMentor] = useState<MentorOption | null>(null);

  async function refreshMentors() {
    const result = await listPlacementMentorsAction();
    if (result.ok) setMentors(result.mentors);
  }

  async function refresh() {
    const [studentsResult] = await Promise.all([listPlacementStudentDatasetAction(), refreshMentors()]);
    if (studentsResult.ok) setStudents(studentsResult.students);
  }

  useEffect(() => {
    void listPlacementStudentDatasetAction().then((result) => {
      if (result.ok) setStudents(result.students);
    });
    void listPlacementMentorsAction().then((result) => {
      if (result.ok) setMentors(result.mentors);
    });
  }, []);

  const filtered = useMemo(() => {
    const next = { ...filter, name: search };
    return students.filter((student) => matchesQualificationFilter(student, next));
  }, [filter, search, students]);
  const summary = {
    total: students.length,
    alu: students.filter((student) => student.campus === "ALU").length,
    must: students.filter((student) => student.campus === "MUST").length,
    unset: students.filter((student) => student.campus == null).length,
  };
  const allFilteredSelected = filtered.length > 0 && filtered.every((student) => selectedIds.includes(student.studentId));

  async function onFetch() {
    if (pending) return;
    const accepted = await ask("UPDATE", {
      title: "Fetch students from Academics?",
      message: "Are you sure you want to update this information?",
      confirmLabel: "Update",
    });
    if (!accepted) return;
    setPending(true);
    setFetching(true);
    setError(null);
    const result = await fetchPlacementStudentsFromAcademicsAction();
    setPending(false);
    setFetching(false);
    if (!result.ok) {
      setError(result.message);
      report({ ok: false, message: result.message });
      return;
    }
    setMessage(result.message);
    report(result);
    await refresh();
  }

  function currentStudent(id: string) {
    return students.find((student) => student.studentId === id) ?? null;
  }

  function openView(id: string) {
    const student = currentStudent(id);
    if (!student) {
      setDetail(null);
      setError("That student is no longer in this list. Refresh and try again.");
      return;
    }
    setError(null);
    setDetail(student);
  }

  function exportSelected() {
    const chosen = placementStudentsForExport(students, selectedIds);
    if (chosen.length === 0) {
      setError("Select at least one student to export.");
      return;
    }
    const csv = placementStudentSelectionCsv(chosen);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "placement-students-selected.csv";
    link.click();
    URL.revokeObjectURL(url);
    setError(null);
    setMessage(`Exported ${chosen.length} selected student${chosen.length === 1 ? "" : "s"}.`);
  }

  function openAdd() {
    const next = emptyQualificationInput();
    setForm(next);
    setFormBaseline(next);
    setStudentId(null);
    setHits([]);
    setPreserveMentor(null);
    setFormMode("add");
  }

  function openEdit(studentOrId: ConsolidatedStudent | string) {
    const student = typeof studentOrId === "string" ? currentStudent(studentOrId) : studentOrId;
    if (!student) {
      setError("That student is no longer in this list. Refresh and try again.");
      return;
    }
    const next = {
      ...emptyQualificationInput(),
      name: student.name,
      campus: student.campus ?? "",
      year: student.year ?? "",
      specialization: student.specialization ?? "",
      section: student.section ?? "",
      house: student.house ?? "",
      mentorId: student.mentorId ?? "",
      tenthPercentage: student.tenthPercentage?.toString() ?? "",
      twelfthPercentage: student.twelfthPercentage?.toString() ?? "",
      ugDegree: student.ugDegree ?? "",
      ugCollege: student.ugCollege ?? "",
      ugCgpa: student.ugCgpa?.toString() ?? "",
      ugPercentage: student.ugPercentage?.toString() ?? "",
      mbaSemester1: student.mbaSemester1?.toString() ?? "",
      mbaSemester2: student.mbaSemester2?.toString() ?? "",
      mbaSemester3: student.mbaSemester3?.toString() ?? "",
      mbaSemester4: student.mbaSemester4?.toString() ?? "",
    };
    setStudentId(student.studentId);
    setHits([]);
    setForm(next);
    setFormBaseline(next);
    setPreserveMentor(
      student.mentorId
        ? {
            id: student.mentorId,
            mentorName: student.mentorName ?? "Mentor",
            status: student.mentorStatus ?? "INACTIVE",
          }
        : null,
    );
    setDetail(null);
    setFormMode("edit");
  }

  function requestCloseForm() {
    if (JSON.stringify(form) === JSON.stringify(formBaseline)) return true;
    if (closeLock.current) return false;
    closeLock.current = true;
    void confirm({
      action: "CUSTOM",
      title: "Discard changes?",
      message: "You have unsaved changes. If you leave now, those changes will be lost.",
      confirmLabel: "Discard",
      destructive: true,
    }).then((ok) => {
      closeLock.current = false;
      if (ok) setFormMode(null);
    });
    return false;
  }

  async function onSearchExisting() {
    if (form.campus !== "ALU" && form.campus !== "MUST") {
      setError("Choose ALU or MUST.");
      return;
    }
    setPending(true);
    setError(null);
    const result = await searchPlacementStudentsForEntryAction(form.name, form.campus);
    setPending(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setHits(result.students);
    if (result.students.length > 0) setMessage("Existing student found");
  }

  async function onSave() {
    if (pending) return;
    const accepted = await ask(formMode === "edit" ? "UPDATE" : "SAVE");
    if (!accepted) return;
    setPending(true);
    setError(null);
    setMessage(null);
    const result = await savePlacementStudentDataAction({
      studentId,
      fields: form,
      intent: formMode === "edit" ? "edit" : "add",
    });
    setPending(false);
    if (!result.ok || !result.persisted) {
      setError(result.message);
      report({ ok: false, message: result.message });
      return;
    }
    setMessage(result.message);
    report(result);
    setFormBaseline(form);
    setFormMode(null);
    await refresh();
  }

  return (
    <div className="space-y-4">
      <PlacementStaffSurface className="space-y-4">
      <PlacementPageHeader
        title="Student Data"
        description={`${filtered.length} students`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={pending} onClick={() => void onFetch()}>
              {fetching ? "Fetching..." : "Fetch from Academics"}
            </Button>
            <Button type="button" variant="outline" onClick={() => setMentorsOpen(true)}>
              Manage Mentors
            </Button>
            <Button type="button" variant="outline" onClick={() => setUploadOpen(true)}>
              <Upload className="h-4 w-4" aria-hidden />
              Bulk Upload
            </Button>
            <Button type="button" onClick={openAdd}>
              <Plus className="h-4 w-4" aria-hidden />
              Add Student Data
            </Button>
          </div>
        }
      />
      <PlacementToolbar className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8">
          <label className="relative sm:col-span-2">
            <span className="sr-only">Search students</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--issm-muted)]" />
            <input
              className={`${selectClass} w-full rounded-[10px] border-[#E5E7EB] bg-white pl-9`}
              placeholder="Search students"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
              }}
            />
          </label>
          <FilterSelect
            label="Campus"
            value={filter.campusNotSet ? "NOT_SET" : (filter.campuses[0] ?? "")}
            options={[
              ["", "All"],
              ["ALU", "ALU"],
              ["MUST", "MUST"],
              ["NOT_SET", "Not Set"],
            ]}
            onChange={(value) => {
              setFilter({
                ...filter,
                campuses: value === "ALU" || value === "MUST" ? [value] : [],
                campusNotSet: value === "NOT_SET",
              });
            }}
          />
          <FilterSelect
            label="Year"
            value={filter.years[0] ?? ""}
            options={[["", "All"], ...PLACEMENT_YEARS.map((year) => [year, year] as [string, string])]}
            onChange={(value) => {
              setFilter({ ...filter, years: value === "First Year" || value === "Second Year" ? [value] : [] });
            }}
          />
          <FilterSelect
            label="Specialization"
            value={filter.specializations[0] ?? ""}
            options={[["", "All"], ...PLACEMENT_SPECIALIZATIONS.map((item) => [item, item] as [string, string])]}
            onChange={(value) => {
              setFilter({
                ...filter,
                specializations: PLACEMENT_SPECIALIZATIONS.includes(value as (typeof PLACEMENT_SPECIALIZATIONS)[number])
                  ? [value as (typeof PLACEMENT_SPECIALIZATIONS)[number]]
                  : [],
              });
            }}
          />
          <FilterSelect
            label="Section"
            value={filter.sections[0] ?? ""}
            options={[["", "All"], ...PLACEMENT_SECTIONS.map((item) => [item, item] as [string, string])]}
            onChange={(value) => {
              setFilter({
                ...filter,
                sections: PLACEMENT_SECTIONS.includes(value as (typeof PLACEMENT_SECTIONS)[number])
                  ? [value as (typeof PLACEMENT_SECTIONS)[number]]
                  : [],
              });
            }}
          />
          <FilterSelect
            label="House"
            value={filter.houseNotAssigned ? "NOT_ASSIGNED" : (filter.houses[0] ?? "")}
            options={[
              ["", "All"],
              ["NOT_ASSIGNED", "Not Assigned"],
              ...PLACEMENT_HOUSES.map((item) => [item, item] as [string, string]),
            ]}
            onChange={(value) => {
              setFilter({
                ...filter,
                houseNotAssigned: value === "NOT_ASSIGNED",
                houses: PLACEMENT_HOUSES.includes(value as PlacementHouse) ? [value as PlacementHouse] : [],
              });
            }}
          />
          <FilterSelect
            label="Mentor"
            value={filter.mentorNotAssigned ? "NOT_ASSIGNED" : (filter.mentorIds[0] ?? "")}
            options={[
              ["", "All"],
              ["NOT_ASSIGNED", "Not Assigned"],
              ...mentors.map((mentor) => [mentor.id, mentor.mentorName] as [string, string]),
            ]}
            onChange={(value) => {
              setFilter({
                ...filter,
                mentorNotAssigned: value === "NOT_ASSIGNED",
                mentorIds: value && value !== "NOT_ASSIGNED" ? [value] : [],
              });
            }}
          />
      </PlacementToolbar>
      <div className="flex items-center gap-3">
        <button type="button" className="text-sm text-[var(--issm-blue)]" onClick={() => setMoreFilters((open) => !open)}>
          More Filters
        </button>
        {qualificationFilterIsActive({ ...filter, name: search }) ? (
          <button
            type="button"
            className="text-sm text-[var(--issm-muted)]"
            onClick={() => {
              setFilter(emptyQualificationFilter());
              setSearch("");
            }}
          >
            Clear
          </button>
        ) : null}
      </div>
      {moreFilters ? (
        <div className="grid gap-3 md:grid-cols-4">
          {(
            [
              ["tenthPercentage", "10th Percentage"],
              ["twelfthPercentage", "12th Percentage"],
              ["ugCgpa", "UG CGPA"],
              ["ugPercentage", "UG Percentage"],
              ["mbaSemester1", "MBA Semester 1"],
              ["mbaSemester2", "MBA Semester 2"],
              ["mbaSemester3", "MBA Semester 3"],
              ["mbaSemester4", "MBA Semester 4"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="space-y-1 text-sm">
              <span>{label}</span>
              <input
                className={`${selectClass} w-full`}
                inputMode="decimal"
                placeholder="Minimum"
                value={filter[key] ?? ""}
                onChange={(event) => {
                  const text = event.target.value.trim();
                  setFilter({ ...filter, [key]: text === "" ? null : Number(text) });
                }}
              />
            </label>
          ))}
          {(["ugDegree", "ugCollege"] as const).map((key) => (
            <label key={key} className="space-y-1 text-sm">
              <span>{key === "ugDegree" ? "UG Degree" : "UG College"}</span>
              <input
                className={`${selectClass} w-full`}
                value={filter[key]}
                onChange={(event) => {
                  setFilter({ ...filter, [key]: event.target.value });
                }}
              />
            </label>
          ))}
        </div>
      ) : null}
      {message ? <PlacementFeedback ok message={message} /> : null}
      {error ? <PlacementFeedback ok={false} message={error} /> : null}
      <PlacementSummaryStats
        items={[
          { label: "Total Students", value: summary.total },
          { label: "ALU", value: summary.alu },
          { label: "MUST", value: summary.must },
          { label: "Not Set", value: summary.unset },
        ]}
      />
      {selectedIds.length > 0 ? (
        <div className="flex flex-wrap items-center gap-3" data-student-selection-toolbar="">
          <span className="text-sm">{selectedIds.length} selected</span>
          <Button type="button" variant="outline" disabled={pending} onClick={exportSelected}>
            Export Selected
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled
            title={PLACEMENT_STUDENT_DELETE_UNSUPPORTED}
            aria-describedby="placement-student-delete-note"
          >
            Delete Selected
          </Button>
          <p id="placement-student-delete-note" className="text-sm text-[var(--issm-muted)]" role="note">
            {PLACEMENT_STUDENT_DELETE_UNSUPPORTED}
          </p>
        </div>
      ) : null}
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          aria-label="Select all students"
          checked={allFilteredSelected}
          onChange={(event) =>
            setSelectedIds(event.target.checked ? filtered.map((student) => student.studentId) : [])
          }
        />
        <span>Select all {filtered.length} filtered students</span>
      </label>
      <div className="issm-placements-directory">
        <IssmDataTable
          tableId="placement-student-data"
          rows={filtered}
          columns={STUDENT_COLUMNS}
          getRowKey={(student) => student.studentId}
          defaultPageSize={PAGE_SIZE}
          emptyMessage="No students match these filters."
          searchPlaceholder="Name, campus, mobile, email, house, or mentor"
          tableClassName="min-w-[1180px]"
          renderRow={(student) => (
            <>
              <td className={PLACEMENT_TD}>
                <input
                  type="checkbox"
                  aria-label={`Select ${student.name}`}
                  checked={selectedIds.includes(student.studentId)}
                  onChange={(event) =>
                    setSelectedIds((current) =>
                      event.target.checked
                        ? [...current, student.studentId]
                        : current.filter((id) => id !== student.studentId),
                    )
                  }
                />
              </td>
              <td className={PLACEMENT_TD}>{student.name}</td>
              <td className={PLACEMENT_TD}>{placementCampusLabel(student.campus)}</td>
              <td className={PLACEMENT_TD}>{student.year ?? ""}</td>
              <td className={PLACEMENT_TD}>{student.specialization ?? ""}</td>
              <td className={PLACEMENT_TD}>{student.section ?? ""}</td>
              <td className={PLACEMENT_TD}>{placementHouseLabel(student.house)}</td>
              <td className={PLACEMENT_TD}>{placementMentorLabel(student.mentorName)}</td>
              <td className={PLACEMENT_TD}>{placementContactDisplay(student.mobile)}</td>
              <td className={PLACEMENT_TD}>{placementContactDisplay(student.officialEmail)}</td>
              <td className={PLACEMENT_TD}>{student.ugPercentage ?? ""}</td>
              <td className={PLACEMENT_TD}>
                <PlacementMoreMenu label={`Actions for ${student.name}`}>
                  <button
                    type="button"
                    role="menuitem"
                    className="px-2 py-1 text-left text-sm"
                    data-record-id={student.studentId}
                    onClick={() => openView(student.studentId)}
                  >
                    View
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="px-2 py-1 text-left text-sm"
                    data-record-id={student.studentId}
                    onClick={() => openEdit(student.studentId)}
                  >
                    Edit
                  </button>
                </PlacementMoreMenu>
              </td>
            </>
          )}
        />
      </div>
      </PlacementStaffSurface>
      {uploadOpen ? (
        <BulkUploadDialog
          onClose={() => setUploadOpen(false)}
          onImported={async (text) => {
            setUploadOpen(false);
            setMessage(text);
            await refresh();
          }}
        />
      ) : null}
      {mentorsOpen ? (
        <ManageMentorsDialog
          mentors={mentors}
          onClose={() => setMentorsOpen(false)}
          onChanged={async () => {
            await refreshMentors();
          }}
        />
      ) : null}
      {formMode ? (
        <PlacementModal
          title={formMode === "edit" ? "Update Student" : "Add Student Data"}
          size="lg"
          beforeClose={requestCloseForm}
          onClose={() => setFormMode(null)}
        >
          {formMode === "add" ? (
            <div className="mb-4 flex flex-wrap gap-2">
              <Button type="button" variant="outline" disabled={pending} onClick={() => void onSearchExisting()}>
                Search Existing Student
              </Button>
            </div>
          ) : null}
          {hits.length > 0 ? (
            <ul className="mb-4 space-y-1 text-sm">
              {hits.map((hit) => (
                <li key={hit.studentId}>
                  <button
                    type="button"
                    className={studentId === hit.studentId ? "font-semibold" : ""}
                    onClick={() => {
                      setStudentId(hit.studentId);
                      setForm({ ...form, name: hit.fullName });
                    }}
                  >
                    {hit.fullName}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <StudentFields form={form} onChange={setForm} mentors={mentors} preserveMentor={preserveMentor} />
          <PlacementModalFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                if (requestCloseForm()) setFormMode(null);
              }}
            >
              Cancel
            </Button>
            <Button type="button" disabled={pending} onClick={() => void onSave()}>
              {pending ? "Saving..." : formMode === "edit" ? "Save Changes" : "Save Student"}
            </Button>
          </PlacementModalFooter>
        </PlacementModal>
      ) : null}
      {detail ? (
        <PlacementModal title={detail.name} size="lg" onClose={() => setDetail(null)}>
          <div data-student-id={detail.studentId} className="mb-4 space-y-1 text-sm">
            <p>
              <span className="text-[var(--issm-muted)]">Campus </span>
              {placementCampusLabel(detail.campus)}
            </p>
            <p>
              <span className="text-[var(--issm-muted)]">Programme </span>
              {placementDisplayValue(detail.specialization)}
            </p>
            <p>
              <span className="text-[var(--issm-muted)]">Section </span>
              {placementDisplayValue(detail.section)}
            </p>
          </div>
          <section className="mb-4 space-y-2 rounded-md border border-[var(--issm-border)] p-3">
            <h3 className="text-sm font-semibold">Interview coordination</h3>
            <dl className="grid gap-3 sm:grid-cols-2">
              <div>
                <dt className="text-xs text-[var(--issm-muted)]">Mobile Number</dt>
                <dd className="text-sm">{placementContactDisplay(detail.mobile)}</dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--issm-muted)]">Email Address</dt>
                <dd className="text-sm">{placementContactDisplay(detail.officialEmail)}</dd>
              </div>
            </dl>
            <StudentContactActions student={detail} />
          </section>
          <dl className="grid gap-3 sm:grid-cols-2">
            {PLACEMENT_STUDENT_FIELDS.map((field) => (
              <div key={field.key}>
                <dt className="text-xs text-[var(--issm-muted)]">{field.label}</dt>
                <dd className="text-sm">
                  {field.key === "campus"
                    ? placementCampusLabel(detail.campus)
                    : field.key === "house"
                      ? placementHouseLabel(detail.house)
                      : field.key === "mentor"
                        ? placementMentorLabel(detail.mentorName)
                        : placementDisplayValue(detail[field.key as keyof ConsolidatedStudent] as string | number | null)}
                </dd>
              </div>
            ))}
          </dl>
          <PlacementModalFooter>
            <Button type="button" onClick={() => openEdit(detail)}>
              Update Student
            </Button>
          </PlacementModalFooter>
        </PlacementModal>
      ) : null}
    </div>
  );
}

function FilterSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: Array<[string, string]>;
  onChange: (value: string) => void;
}) {
  return (
    <label className="space-y-1 text-sm">
      <span className="sr-only">{label}</span>
      <select className={`${selectClass} w-full`} aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map(([optionValue, optionLabel]) => (
          <option key={optionValue || "all"} value={optionValue}>
            {label}: {optionLabel}
          </option>
        ))}
      </select>
    </label>
  );
}

function ManageMentorsDialog({
  mentors,
  onClose,
  onChanged,
}: {
  mentors: MentorOption[];
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const { ask, report } = useGuardedMutation();

  async function onAdd() {
    if (pending) return;
    if (name.trim().length < 2) {
      setError("Enter a mentor name.");
      return;
    }
    const accepted = await ask("SAVE", { title: "Add this mentor?", confirmLabel: "Save" });
    if (!accepted) return;
    setPending(true);
    setError(null);
    const result = await createPlacementMentorAction(name);
    setPending(false);
    if (!result.ok) {
      setError(result.message);
      report({ ok: false, message: result.message });
      return;
    }
    setName("");
    setMessage(result.message);
    report(result);
    await onChanged();
  }

  async function onRename(mentorId: string) {
    if (pending) return;
    if (editName.trim().length < 2) {
      setError("Enter a mentor name.");
      return;
    }
    const accepted = await ask("UPDATE");
    if (!accepted) return;
    setPending(true);
    setError(null);
    const result = await renamePlacementMentorAction(mentorId, editName);
    setPending(false);
    if (!result.ok) {
      setError(result.message);
      report({ ok: false, message: result.message });
      return;
    }
    setEditingId(null);
    setMessage(result.message);
    report(result);
    await onChanged();
  }

  async function onStatus(mentorId: string, status: "ACTIVE" | "INACTIVE") {
    if (pending) return;
    const accepted = await ask("UPDATE", {
      title: status === "ACTIVE" ? "Activate this mentor?" : "Deactivate this mentor?",
    });
    if (!accepted) return;
    setPending(true);
    setError(null);
    const result = await setPlacementMentorStatusAction(mentorId, status);
    setPending(false);
    if (!result.ok) {
      setError(result.message);
      report({ ok: false, message: result.message });
      return;
    }
    setMessage(result.message);
    report(result);
    await onChanged();
  }

  async function onInitializeDefaults() {
    if (pending) return;
    const accepted = await ask("SAVE", {
      title: "Add the default mentors?",
      message: "Are you sure you want to save these changes?",
    });
    if (!accepted) return;
    setPending(true);
    setError(null);
    const result = await initializeInitialPlacementMentorsAction();
    setPending(false);
    if (!result.ok) {
      setError(result.message);
      report({ ok: false, message: result.message });
      return;
    }
    setMessage(result.message);
    report(result);
    await onChanged();
  }

  return (
    <PlacementModal title="Manage Mentors" size="lg" onClose={onClose}>
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <input
            className={`${selectClass} min-w-0 w-full flex-1 sm:min-w-[220px]`}
            placeholder="Mentor name"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <Button type="button" disabled={pending || !name.trim()} onClick={() => void onAdd()}>
            Add Mentor
          </Button>
          {mentors.length === 0 ? (
            <Button type="button" variant="outline" disabled={pending} onClick={() => void onInitializeDefaults()}>
              Initialize Default Mentors
            </Button>
          ) : null}
        </div>
        {message ? <PlacementFeedback ok message={message} /> : null}
        {error ? <PlacementFeedback ok={false} message={error} /> : null}
        <div className="issm-placements-directory">
          <IssmDataTable
            tableId="placement-mentors"
            rows={mentors}
            columns={MENTOR_COLUMNS}
            getRowKey={(mentor) => mentor.id}
            defaultPageSize={PAGE_SIZE}
            emptyMessage="No mentors yet. Add a mentor to start assigning."
            searchPlaceholder="Mentor name or status"
            tableClassName="min-w-[480px]"
            renderRow={(mentor) => (
              <>
                <td className={PLACEMENT_TD}>
                  {editingId === mentor.id ? (
                    <input
                      className={`${selectClass} w-full`}
                      value={editName}
                      onChange={(event) => setEditName(event.target.value)}
                    />
                  ) : (
                    mentor.mentorName
                  )}
                </td>
                <td className={PLACEMENT_TD}>{mentor.status === "ACTIVE" ? "Active" : "Inactive"}</td>
                <td className={PLACEMENT_TD}>
                  <div className="flex flex-wrap gap-2">
                    {editingId === mentor.id ? (
                      <>
                        <button
                          type="button"
                          className="text-sm text-[var(--issm-blue)]"
                          disabled={pending}
                          onClick={() => void onRename(mentor.id)}
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          className="text-sm text-[var(--issm-muted)]"
                          onClick={() => setEditingId(null)}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="text-sm text-[var(--issm-blue)]"
                        onClick={() => {
                          setEditingId(mentor.id);
                          setEditName(mentor.mentorName);
                        }}
                      >
                        Edit Name
                      </button>
                    )}
                    {mentor.status === "ACTIVE" ? (
                      <button
                        type="button"
                        className="text-sm text-[var(--issm-muted)]"
                        disabled={pending}
                        onClick={() => void onStatus(mentor.id, "INACTIVE")}
                      >
                        Deactivate
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="text-sm text-[var(--issm-blue)]"
                        disabled={pending}
                        onClick={() => void onStatus(mentor.id, "ACTIVE")}
                      >
                        Reactivate
                      </button>
                    )}
                  </div>
                </td>
              </>
            )}
          />
        </div>
      </div>
      <PlacementModalFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Close
        </Button>
      </PlacementModalFooter>
    </PlacementModal>
  );
}

function BulkUploadDialog({
  onClose,
  onImported,
}: {
  onClose: () => void;
  onImported: (message: string) => Promise<void>;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [parsed, setParsed] = useState<ParsedFile | null>(null);
  const [showMapping, setShowMapping] = useState(false);
  const [preview, setPreview] = useState<{ importId: string; summary: Record<string, number>; rows: PreviewRow[] } | null>(
    null,
  );
  const [openRow, setOpenRow] = useState<number | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const importing = useRef(false);
  const { ask, report } = useGuardedMutation();

  const recognized = parsed
    ? REQUIRED_IMPORT_FIELDS.every((field) => Boolean(parsed.mapping[field.key]))
    : false;
  const openRecord = preview?.rows.find((row) => row.rowNumber === openRow) ?? null;
  const previewCounts = placementPreviewCounts({
    matched: preview?.summary.matched ?? 0,
    unmatched: preview?.summary.unmatched ?? 0,
    needsReview: preview?.summary.needsReview ?? 0,
    invalid: preview?.summary.invalid ?? 0,
  });

  async function takeFile(file: File | null) {
    if (!file) return;
    setError(null);
    setPreview(null);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const result = parsePlacementSpreadsheet(file.name, bytes);
      const mapping = suggestColumnMapping(result.headers);
      const complete = REQUIRED_IMPORT_FIELDS.every((field) => Boolean(mapping[field.key]));
      setParsed({ file, headers: result.headers, rowCount: result.rows.length, mapping });
      setShowMapping(!complete);
    } catch {
      setError("The file could not be read. Upload a CSV or XLSX file.");
    }
  }

  async function onPreview() {
    if (!parsed) return;
    setPending(true);
    setError(null);
    const body = new FormData();
    body.set("file", parsed.file);
    body.set("mapping", JSON.stringify(parsed.mapping));
    const result = await previewPlacementStudentImportAction(body);
    setPending(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setPreview({ importId: result.importId, summary: result.summary, rows: result.rows });
    setOpenRow(null);
  }

  async function onImport() {
    if (!preview || importing.current || pending) return;
    const accepted = await ask("SAVE", {
      title: "Import these students?",
      message: "Are you sure you want to save these changes?",
      confirmLabel: "Save",
    });
    if (!accepted) return;
    importing.current = true;
    setPending(true);
    setError(null);
    const result = await confirmPlacementStudentImportAction(preview.importId);
    importing.current = false;
    setPending(false);
    if (!result.ok) {
      setError(result.message);
      report({ ok: false, message: result.message });
      return;
    }
    if (result.imported > 0) {
      report({ ok: true, message: result.message });
      await onImported(result.message);
      return;
    }
    setError(result.message);
    report({ ok: false, message: result.message }, { partial: true });
  }

  return (
    <PlacementModal title="Bulk Upload Students" size="lg" onClose={onClose}>
      <div
        className="rounded-lg border border-dashed border-[var(--issm-border)] bg-[var(--issm-bg)] px-4 py-8 text-center"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          void takeFile(event.dataTransfer.files?.[0] ?? null);
        }}
      >
        <Upload className="mx-auto h-5 w-5 text-[var(--issm-muted)]" aria-hidden />
        <p className="mt-2 text-sm">Drop a file here</p>
        <Button type="button" variant="outline" className="mt-3" onClick={() => inputRef.current?.click()}>
          Choose File
        </Button>
        <input
          ref={inputRef}
          className="sr-only"
          type="file"
          accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={(event) => void takeFile(event.target.files?.[0] ?? null)}
        />
      </div>
      {error ? (
        <div className="mt-3">
          <PlacementFeedback ok={false} message={error} />
        </div>
      ) : null}
      {parsed ? (
        <div className="mt-4 space-y-3">
          <p className="text-sm font-medium">{parsed.file.name}</p>
          <p className="text-sm">{parsed.rowCount} students found</p>
          {recognized ? (
            <p className="flex items-center gap-1 text-sm">
              All columns recognized <Check className="h-4 w-4" aria-hidden />
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => setShowMapping((open) => !open)}>
              Change Mapping
            </Button>
            <Button type="button" disabled={pending} onClick={() => void onPreview()}>
              Preview
            </Button>
          </div>
          {showMapping ? (
            <div className="grid gap-2">
              {PLACEMENT_STUDENT_FIELDS.map((field) => (
                <label key={field.key} className="grid grid-cols-[160px_1fr] items-center gap-2 text-sm">
                  <span>{field.label}</span>
                  <select
                    className={selectClass}
                    value={parsed.mapping[field.key] ?? ""}
                    onChange={(event) =>
                      setParsed({
                        ...parsed,
                        mapping: { ...parsed.mapping, [field.key]: event.target.value },
                      })
                    }
                  >
                    <option value="">Not mapped</option>
                    {parsed.headers.map((header) => (
                      <option key={header} value={header}>
                        {header}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      {preview ? (
        <div className="mt-4 space-y-3">
          <p className="text-sm font-medium">{preview.summary.total} Students</p>
          <p className="text-sm text-[var(--issm-muted)]">
            Ready {previewCounts.ready}. Needs Review {previewCounts.needsReview}. Invalid {previewCounts.invalid}.
          </p>
          <div className="issm-placements-directory">
            <IssmDataTable
              tableId="placement-student-import-preview"
              rows={preview.rows}
              columns={PREVIEW_COLUMNS}
              getRowKey={(row) => String(row.rowNumber)}
              defaultPageSize={PAGE_SIZE}
              emptyMessage="No rows to preview"
              searchPlaceholder="Name, campus, year, or status"
              tableClassName="min-w-[720px]"
              renderRow={(row) => (
                <>
                  <td className={PLACEMENT_TD}>{placementDisplayValue(row.fields.name)}</td>
                  <td className={PLACEMENT_TD}>{placementDisplayValue(row.fields.campus)}</td>
                  <td className={PLACEMENT_TD}>{placementDisplayValue(row.fields.year)}</td>
                  <td className={PLACEMENT_TD}>{placementDisplayValue(row.fields.specialization)}</td>
                  <td className={PLACEMENT_TD}>{placementDisplayValue(row.fields.section)}</td>
                  <td className={PLACEMENT_TD}>
                    {placementImportStatusLabel(row.status)}
                    {row.errors[0] && (row.status === "INVALID" || row.status === "NEEDS_REVIEW") ? (
                      <span className="block text-xs text-[var(--issm-muted)]">{row.errors[0]}</span>
                    ) : null}
                  </td>
                  <td className={PLACEMENT_TD}>
                    <button
                      type="button"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--issm-navy)]"
                      aria-label={`View details for ${row.fields.name}`}
                      aria-expanded={openRow === row.rowNumber}
                      onClick={() => setOpenRow((current) => (current === row.rowNumber ? null : row.rowNumber))}
                    >
                      <ChevronRight
                        className={`h-4 w-4 ${openRow === row.rowNumber ? "rotate-90" : ""}`}
                        aria-hidden
                      />
                    </button>
                  </td>
                </>
              )}
            />
          </div>
          {openRecord ? (
            <div className="rounded-lg border border-[var(--issm-border)] p-3">
              <p className="mb-2 text-sm font-medium">{placementDisplayValue(openRecord.fields.name)}</p>
              <PreviewRecord fields={openRecord.fields} status={openRecord.status} />
            </div>
          ) : null}
          <PlacementModalFooter>
            <Button type="button" disabled={pending || previewCounts.ready === 0} onClick={() => void onImport()} loading={pending} loadingLabel="Importing...">
              Import Students
            </Button>
          </PlacementModalFooter>
        </div>
      ) : null}
    </PlacementModal>
  );
}

const PREVIEW_GROUPS: Array<{ title: string; fields: Array<[PlacementStudentFieldKey, string]> }> = [
  {
    title: "Basic",
    fields: [
      ["name", "Name"],
      ["campus", "Campus"],
      ["year", "Year"],
      ["specialization", "Specialization"],
      ["section", "Section"],
      ["house", "House"],
      ["mentor", "Mentor"],
    ],
  },
  {
    title: "Academic",
    fields: [
      ["tenthPercentage", "10th Percentage"],
      ["twelfthPercentage", "12th Percentage"],
    ],
  },
  {
    title: "UG",
    fields: [
      ["ugDegree", "UG Degree"],
      ["ugCollege", "UG College"],
      ["ugCgpa", "UG CGPA"],
      ["ugPercentage", "UG Percentage"],
    ],
  },
  {
    title: "MBA",
    fields: [
      ["mbaSemester1", "Semester 1"],
      ["mbaSemester2", "Semester 2"],
      ["mbaSemester3", "Semester 3"],
      ["mbaSemester4", "Semester 4"],
    ],
  },
];

function PreviewRecord({
  fields,
  status,
}: {
  fields: PlacementQualificationInput;
  status: PreviewRow["status"];
}) {
  const detail = placementImportDetailLabel(status);
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {PREVIEW_GROUPS.map((group) => (
        <div key={group.title}>
          <p className="text-xs font-medium text-[var(--issm-muted)]">{group.title}</p>
          <dl className="mt-2 grid grid-cols-2 gap-2">
            {group.fields.map(([key, label]) => (
              <div key={key}>
                <dt className="text-xs text-[var(--issm-muted)]">{label}</dt>
                <dd className="text-sm">{placementDisplayValue(fields[key])}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
      {detail ? <p className="text-sm text-[var(--issm-muted)]">{detail}</p> : null}
    </div>
  );
}
