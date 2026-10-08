"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Plus, Search, Upload } from "lucide-react";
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
import {
  PLACEMENT_FILTER_SELECT,
  PLACEMENT_TD,
  PLACEMENT_TH,
  PLACEMENT_TR_BODY,
  PLACEMENT_TR_HEAD,
  PlacementTable,
} from "@/components/placement/placement-table";
import {
  PLACEMENT_CAMPUSES,
  PLACEMENT_SECTIONS,
  PLACEMENT_SPECIALIZATIONS,
  PLACEMENT_STUDENT_FIELDS,
  PLACEMENT_YEARS,
  emptyQualificationFilter,
  emptyQualificationInput,
  matchesQualificationFilter,
  placementCampusLabel,
  placementDisplayValue,
  placementImportDetailLabel,
  placementImportStatusLabel,
  placementPreviewCounts,
  qualificationFilterIsActive,
  suggestColumnMapping,
  type ConsolidatedStudent,
  type PlacementQualificationInput,
  type PlacementStudentFieldKey,
  type QualificationFilter,
} from "@/lib/placement/student-dataset";
import { parsePlacementSpreadsheet } from "@/lib/placement/student-spreadsheet";
import {
  assignPlacementStudentCampusAction,
  confirmPlacementStudentImportAction,
  fetchPlacementStudentsFromAcademicsAction,
  listPlacementStudentDatasetAction,
  previewPlacementStudentImportAction,
  savePlacementStudentDataAction,
  searchPlacementStudentsForEntryAction,
} from "@/server/actions/placement";

const PAGE_SIZE = 10;
const selectClass = PLACEMENT_FILTER_SELECT;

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

function Pager({
  page,
  pageCount,
  total,
  onPage,
}: {
  page: number;
  pageCount: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const start = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const end = Math.min(total, page * PAGE_SIZE);
  return (
    <div className="flex items-center justify-between gap-3 text-sm text-[var(--issm-muted)]">
      <span>
        {start}–{end} of {total}
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[var(--issm-border)] disabled:opacity-40"
          aria-label="Previous page"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        >
          <ChevronLeft className="h-4 w-4" aria-hidden />
        </button>
        <button
          type="button"
          className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[var(--issm-border)] disabled:opacity-40"
          aria-label="Next page"
          disabled={page >= pageCount}
          onClick={() => onPage(page + 1)}
        >
          <ChevronRight className="h-4 w-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}

function StudentFields({
  form,
  onChange,
}: {
  form: PlacementQualificationInput;
  onChange: (next: PlacementQualificationInput) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {PLACEMENT_STUDENT_FIELDS.map((field) => (
        <label key={field.key} className="space-y-1 text-sm">
          <span>{field.label}</span>
          {field.kind === "text" || field.kind === "percent" || field.kind === "cgpa" ? (
            <input
              className={`${selectClass} w-full`}
              value={form[field.key]}
              onChange={(event) => onChange({ ...form, [field.key]: event.target.value })}
            />
          ) : (
            <select
              className={`${selectClass} w-full`}
              value={form[field.key]}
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
      ))}
    </div>
  );
}

export function PlacementStudentDataWorkspace() {
  const [students, setStudents] = useState<ConsolidatedStudent[]>([]);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<QualificationFilter>(emptyQualificationFilter());
  const [moreFilters, setMoreFilters] = useState(false);
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [formMode, setFormMode] = useState<"add" | "edit" | null>(null);
  const [detail, setDetail] = useState<ConsolidatedStudent | null>(null);
  const [form, setForm] = useState<PlacementQualificationInput>(emptyQualificationInput());
  const [formBaseline, setFormBaseline] = useState<PlacementQualificationInput>(emptyQualificationInput());
  const [studentId, setStudentId] = useState<string | null>(null);
  const [hits, setHits] = useState<Array<{ studentId: string; fullName: string; registerNumber: string }>>([]);

  async function refresh() {
    const result = await listPlacementStudentDatasetAction();
    if (result.ok) setStudents(result.students);
  }

  useEffect(() => {
    void listPlacementStudentDatasetAction().then((result) => {
      if (result.ok) setStudents(result.students);
    });
  }, []);

  const filtered = useMemo(() => {
    const next = { ...filter, name: search };
    return students.filter((student) => matchesQualificationFilter(student, next));
  }, [filter, search, students]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const visible = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const summary = {
    total: students.length,
    alu: students.filter((student) => student.campus === "ALU").length,
    must: students.filter((student) => student.campus === "MUST").length,
    unset: students.filter((student) => student.campus == null).length,
  };
  const allFilteredSelected = filtered.length > 0 && filtered.every((student) => selectedIds.includes(student.studentId));

  async function onFetch() {
    setPending(true);
    setFetching(true);
    setError(null);
    const result = await fetchPlacementStudentsFromAcademicsAction();
    setPending(false);
    setFetching(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setMessage(result.message);
    await refresh();
  }

  async function onAssign(campus: "ALU" | "MUST") {
    setPending(true);
    setAssigning(true);
    setError(null);
    const result = await assignPlacementStudentCampusAction(selectedIds, campus);
    setPending(false);
    setAssigning(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setMessage(result.message);
    setSelectedIds([]);
    await refresh();
  }

  function openAdd() {
    const next = emptyQualificationInput();
    setForm(next);
    setFormBaseline(next);
    setStudentId(null);
    setHits([]);
    setFormMode("add");
  }

  function openEdit(student: ConsolidatedStudent) {
    const next = {
      ...emptyQualificationInput(),
      name: student.name,
      campus: student.campus ?? "",
      year: student.year ?? "",
      specialization: student.specialization ?? "",
      section: student.section ?? "",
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
    setDetail(null);
    setFormMode("edit");
  }

  function requestCloseForm() {
    if (JSON.stringify(form) !== JSON.stringify(formBaseline) && !window.confirm("Discard changes?")) return;
    setFormMode(null);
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
    setPending(true);
    setError(null);
    const result = await savePlacementStudentDataAction({
      studentId,
      fields: form,
      intent: formMode === "edit" ? "edit" : "add",
    });
    setPending(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setMessage(result.message);
    if (result.persisted) {
      setFormBaseline(form);
      setFormMode(null);
      await refresh();
    }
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
      <PlacementToolbar className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
          <label className="relative sm:col-span-2">
            <span className="sr-only">Search students</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--issm-muted)]" />
            <input
              className={`${selectClass} w-full rounded-[10px] border-[#E5E7EB] bg-white pl-9`}
              placeholder="Search students"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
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
              setPage(1);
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
              setPage(1);
              setFilter({ ...filter, years: value === "First Year" || value === "Second Year" ? [value] : [] });
            }}
          />
          <FilterSelect
            label="Specialization"
            value={filter.specializations[0] ?? ""}
            options={[["", "All"], ...PLACEMENT_SPECIALIZATIONS.map((item) => [item, item] as [string, string])]}
            onChange={(value) => {
              setPage(1);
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
              setPage(1);
              setFilter({
                ...filter,
                sections: PLACEMENT_SECTIONS.includes(value as (typeof PLACEMENT_SECTIONS)[number])
                  ? [value as (typeof PLACEMENT_SECTIONS)[number]]
                  : [],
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
              setPage(1);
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
                  setPage(1);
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
                  setPage(1);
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
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm">{selectedIds.length} selected</span>
          <select
            className={selectClass}
            aria-label="Assign Campus"
            defaultValue=""
            disabled={pending}
            onChange={(event) => {
              const campus = event.target.value;
              event.target.value = "";
              if (campus === "ALU" || campus === "MUST") void onAssign(campus);
            }}
          >
            <option value="">Assign Campus</option>
            <option value="ALU">ALU</option>
            <option value="MUST">MUST</option>
          </select>
          {assigning ? <span className="text-sm text-[var(--issm-muted)]">Updating...</span> : null}
        </div>
      ) : null}
      {filtered.length === 0 ? (
        <p className="rounded-[14px] border border-dashed border-[#E5E7EB] bg-[#F6F8FB] px-4 py-6 text-sm text-[var(--issm-muted)]">
          No students match these filters.
        </p>
      ) : null}
      <PlacementTable>
        <thead>
          <tr className={PLACEMENT_TR_HEAD}>
            <th className={PLACEMENT_TH}>
              <input
                type="checkbox"
                aria-label="Select all students"
                checked={allFilteredSelected}
                onChange={(event) =>
                  setSelectedIds(event.target.checked ? filtered.map((student) => student.studentId) : [])
                }
              />
            </th>
            {["Name", "Campus", "Year", "Specialization", "Section", "UG Percentage"].map((label) => (
              <th key={label} className={PLACEMENT_TH}>
                {label}
              </th>
            ))}
            <th className={PLACEMENT_TH}> </th>
          </tr>
        </thead>
        <tbody>
          {visible.map((student) => (
            <tr key={student.studentId} className={PLACEMENT_TR_BODY}>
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
              <td className={PLACEMENT_TD}>{student.ugPercentage ?? ""}</td>
              <td className={PLACEMENT_TD}>
                <PlacementMoreMenu label={`Actions for ${student.name}`}>
                  <button type="button" className="px-2 py-1 text-left text-sm" onClick={() => setDetail(student)}>
                    View
                  </button>
                  <button type="button" className="px-2 py-1 text-left text-sm" onClick={() => openEdit(student)}>
                    Edit
                  </button>
                </PlacementMoreMenu>
              </td>
            </tr>
          ))}
        </tbody>
      </PlacementTable>
      <Pager page={safePage} pageCount={pageCount} total={filtered.length} onPage={setPage} />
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
      {formMode ? (
        <PlacementModal
          title={formMode === "edit" ? "Update Student" : "Add Student Data"}
          size="lg"
          onClose={requestCloseForm}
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
          <StudentFields form={form} onChange={setForm} />
          <PlacementModalFooter>
            <Button type="button" variant="outline" onClick={requestCloseForm}>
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
          <dl className="grid gap-3 sm:grid-cols-2">
            {PLACEMENT_STUDENT_FIELDS.map((field) => (
              <div key={field.key}>
                <dt className="text-xs text-[var(--issm-muted)]">{field.label}</dt>
                <dd className="text-sm">
                  {field.key === "campus" ? placementCampusLabel(detail.campus) : placementDisplayValue(detail[field.key])}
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
  const [previewPage, setPreviewPage] = useState(1);
  const [openRow, setOpenRow] = useState<number | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const importing = useRef(false);

  const recognized = parsed
    ? PLACEMENT_STUDENT_FIELDS.every((field) => Boolean(parsed.mapping[field.key]))
    : false;
  const previewCount = preview?.rows.length ?? 0;
  const previewPageCount = Math.max(1, Math.ceil(previewCount / PAGE_SIZE));
  const previewRows = preview?.rows.slice((previewPage - 1) * PAGE_SIZE, previewPage * PAGE_SIZE) ?? [];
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
      const complete = PLACEMENT_STUDENT_FIELDS.every((field) => Boolean(mapping[field.key]));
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
    setPreviewPage(1);
    setOpenRow(null);
  }

  async function onImport() {
    if (!preview || importing.current) return;
    importing.current = true;
    setPending(true);
    setError(null);
    const result = await confirmPlacementStudentImportAction(preview.importId);
    importing.current = false;
    setPending(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    if (result.imported > 0) {
      await onImported(result.message);
      return;
    }
    setError(result.message);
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
          <PlacementTable>
            <thead>
              <tr className={PLACEMENT_TR_HEAD}>
                {["Name", "Campus", "Year", "Specialization", "Section", "Status", "Details"].map((label) => (
                  <th key={label} className={PLACEMENT_TH}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {previewRows.map((row) => (
                <Fragment key={row.rowNumber}>
                  <tr className={PLACEMENT_TR_BODY}>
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
                        onClick={() => setOpenRow((current) => (current === row.rowNumber ? null : row.rowNumber))}
                      >
                        <ChevronRight
                          className={`h-4 w-4 ${openRow === row.rowNumber ? "rotate-90" : ""}`}
                          aria-hidden
                        />
                      </button>
                    </td>
                  </tr>
                  {openRow === row.rowNumber ? (
                    <tr key={`${row.rowNumber}-details`} className={PLACEMENT_TR_BODY}>
                      <td className={PLACEMENT_TD} colSpan={7}>
                        <PreviewRecord fields={row.fields} status={row.status} />
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              ))}
            </tbody>
          </PlacementTable>
          <Pager page={previewPage} pageCount={previewPageCount} total={previewCount} onPage={setPreviewPage} />
          <PlacementModalFooter>
            <Button type="button" disabled={pending || previewCounts.ready === 0} onClick={() => void onImport()}>
              {pending ? "Importing..." : "Import Students"}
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
