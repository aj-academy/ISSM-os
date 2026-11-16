"use client";

import { useActionState, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import { AcademicConfirmDialog } from "@/components/academic/academic-confirm-dialog";
import {
  AcademicIconAction,
  AcademicIconActions,
} from "@/components/academic/academic-icon-action";
import { AcademicPagination } from "@/components/academic/academic-pagination";
import {
  DataTablePagination,
  DataTableSearch,
  TableHeaderFilter,
} from "@/components/data-table";
import {
  academicFeedbackMessage,
  useAcademicToast,
} from "@/components/academic/academic-toast";
import { MasterForm } from "@/components/academic/master-forms";
import { SubjectCreateWizard } from "@/components/academic/subject-create-wizard";
import { SubjectSyllabusModal } from "@/components/academic/subject-syllabus-modal";
import { HousesPanel } from "@/components/academic/houses-panel";
import { MentorsPanel } from "@/components/academic/mentors-panel";
import { SectionClassTeacherPanel } from "@/components/academic/section-class-teacher-panel";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createAcademicYearAction,
  createBatchAction,
  createProgrammeAction,
  createSectionAction,
  createSemesterAction,
  createSpecializationAction,
  createSubjectAction,
  setAcademicYearStatusAction,
  setBatchStatusAction,
  setProgrammeStatusAction,
  setSectionStatusAction,
  setSemesterStatusAction,
  setSpecializationStatusAction,
  setSubjectStatusAction,
  updateAcademicYearAction,
  updateBatchAction,
  updateProgrammeAction,
  updateSectionAction,
  updateSemesterAction,
  updateSpecializationAction,
  updateSubjectAction,
  type MasterActionResult,
} from "@/server/actions/academic-masters";
import type { AcademicTab, MasterOption } from "@/types/academic-masters";
import { SETUP_NAV_TABS } from "@/types/academic-masters";
import type { AcademicHouseRecord, CampusFacultyOption } from "@/types/academic-campus-setup";

export type AcademicSetupView = AcademicTab | "houses" | "mentors";

const SETUP_EXTRA_TABS = [
  { id: "houses" as const, label: "Houses" },
  { id: "mentors" as const, label: "Mentors" },
];

const TAB_LABELS: Record<AcademicTab, string> = {
  programmes: "Academic Programmes",
  "academic-years": "Academic Years",
  batches: "Cohorts",
  semesters: "Semesters",
  sections: "Sections",
  subjects: "Subjects",
  specializations: "Specializations",
};

const EMPTY_MESSAGES: Record<AcademicTab, string> = {
  programmes: "No academic programmes yet. Create MBA or PGPM first — everything else hangs from it.",
  "academic-years":
    "No academic years yet. Create a year first. Programme cohorts (batches) appear under each year.",
  batches: "No cohorts yet. Create a programme and academic year first, then add a cohort.",
  semesters: "No semesters yet. Create a programme first, then add semesters.",
  sections: "No sections yet. Create a programme cohort and semester first, then add a section.",
  subjects: "No subjects yet. Create a programme first, then add subjects.",
  specializations:
    "No specializations yet. Create college-configured specializations for Semester 3 onward.",
};

const SETUP_BLURB = "Configure your programme structure from Academic Year through Subjects.";

/** Operational masters that grow with cohorts and catalogue size (programmes/semesters stay P3). */
const GROWING_MASTER_TABS: readonly AcademicTab[] = [
  "academic-years",
  "sections",
  "subjects",
  "specializations",
];

function isGrowingMasterTab(tab: AcademicTab) {
  return (GROWING_MASTER_TABS as readonly string[]).includes(tab);
}

const TAB_HELPERS: Partial<Record<AcademicTab, string>> = {
  programmes: "ISSM currently offers MBA and PGPM.",
  "academic-years": "Link each year to a programme. The programme cohort is maintained automatically.",
  specializations: "Applicable from Semester 3 onward. Not required for Semesters 1–2.",
};

const ADD_LABELS: Record<AcademicTab, string> = {
  programmes: "Add Academic Programme",
  "academic-years": "Add Academic Year",
  batches: "Add Batch",
  semesters: "Add Semester",
  sections: "Add Section",
  subjects: "Add Subject",
  specializations: "Add Specialization",
};

const SUCCESS_CREATE: Record<AcademicTab, string> = {
  programmes: "Academic programme created successfully.",
  "academic-years": "Academic year created successfully.",
  batches: "Cohort created successfully.",
  semesters: "Semester created successfully.",
  sections: "Section created successfully.",
  subjects: "Subject created successfully.",
  specializations: "Specialization created successfully.",
};

const SUCCESS_UPDATE: Record<AcademicTab, string> = {
  programmes: "Academic programme updated successfully.",
  "academic-years": "Academic year updated successfully.",
  batches: "Cohort updated successfully.",
  semesters: "Semester updated successfully.",
  sections: "Section updated successfully.",
  subjects: "Subject updated successfully.",
  specializations: "Specialization updated successfully.",
};

const SUCCESS_ARCHIVE: Record<AcademicTab, string> = {
  programmes: "Academic programme archived successfully.",
  "academic-years": "Academic year archived successfully.",
  batches: "Cohort archived successfully.",
  semesters: "Semester archived successfully.",
  sections: "Section archived successfully.",
  subjects: "Subject archived successfully.",
  specializations: "Specialization archived successfully.",
};

const SUCCESS_ACTIVATE: Record<AcademicTab, string> = {
  programmes: "Academic programme activated successfully.",
  "academic-years": "Academic year activated successfully.",
  batches: "Cohort activated successfully.",
  semesters: "Semester activated successfully.",
  sections: "Section activated successfully.",
  subjects: "Subject activated successfully.",
  specializations: "Specialization activated successfully.",
};

const createActions = {
  programmes: createProgrammeAction,
  "academic-years": createAcademicYearAction,
  batches: createBatchAction,
  semesters: createSemesterAction,
  sections: createSectionAction,
  subjects: createSubjectAction,
  specializations: createSpecializationAction,
};

const updateActions = {
  programmes: updateProgrammeAction,
  "academic-years": updateAcademicYearAction,
  batches: updateBatchAction,
  semesters: updateSemesterAction,
  sections: updateSectionAction,
  subjects: updateSubjectAction,
  specializations: updateSpecializationAction,
};

const statusActions = {
  programmes: setProgrammeStatusAction,
  "academic-years": setAcademicYearStatusAction,
  batches: setBatchStatusAction,
  semesters: setSemesterStatusAction,
  sections: setSectionStatusAction,
  subjects: setSubjectStatusAction,
  specializations: setSpecializationStatusAction,
};

type Row = Record<string, string | number | null>;

export function AcademicWorkspace({
  tab,
  rows,
  total,
  page,
  pageSize,
  search,
  status,
  configured,
  loadError,
  options,
  campusName = null,
  campusQueryId = null,
  houses = [],
  faculty = [],
  sectionTeachers = {},
}: {
  tab: AcademicSetupView;
  rows: Row[];
  total: number;
  page: number;
  pageSize: number;
  search: string;
  status: string;
  configured: boolean;
  loadError?: string;
  campusName?: string | null;
  campusQueryId?: string | null;
  houses?: AcademicHouseRecord[];
  faculty?: CampusFacultyOption[];
  sectionTeachers?: Record<string, { facultyName: string; effectiveFrom: string }>;
  options: {
    programmes: Array<MasterOption & { code?: string }>;
    academicYears: Array<MasterOption & { code?: string; startsOn?: string; endsOn?: string }>;
    batches: Array<MasterOption & { programmeId: string; academicYearId?: string | null; code?: string | null }>;
    semesters: Array<MasterOption & { programmeId: string; sequenceNo?: number }>;
    sections?: Array<MasterOption & { batchId: string; semesterId: string; studentCount: number }>;
    specializations?: Array<MasterOption & { programmeId: string }>;
    syllabusSubjectIds?: string[];
  };
}) {
  const router = useRouter();
  const [navPending, startNav] = useTransition();
  const [mode, setMode] = useState<"list" | "create" | "edit">("list");
  const [editing, setEditing] = useState<Row | null>(null);
  const [syllabusSubject, setSyllabusSubject] = useState<Row | null>(null);
  const [teacherSection, setTeacherSection] = useState<Row | null>(null);
  const masterTab = tab === "houses" || tab === "mentors" ? null : tab;

  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const activeCount = status === "ACTIVE" ? total : null;

  function hrefFor(next: {
    page?: number;
    pageSize?: number;
    tab?: AcademicSetupView;
    search?: string;
    status?: string;
  }) {
    const params = new URLSearchParams();
    params.set("tab", next.tab ?? tab);
    params.set("page", String(next.page ?? page));
    params.set("pageSize", String(next.pageSize ?? pageSize));
    const nextSearch = (next.search ?? search).trim();
    if (nextSearch) params.set("search", nextSearch);
    const nextStatus = next.status ?? status;
    if (nextStatus !== "ACTIVE") params.set("status", nextStatus);
    if (campusQueryId) params.set("campus", campusQueryId);
    return `/academics/admin/academic?${params.toString()}`;
  }

  const growingMaster = masterTab ? isGrowingMasterTab(masterTab) : false;

  function closeForm() {
    setMode("list");
    setEditing(null);
  }

  return (
    <div className="space-y-3">
      <div className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-2">
        <h1 className="text-[18px] font-semibold text-[var(--issm-ink)]">Academic Setup</h1>
        <p className="mt-0.5 text-[13px] text-[var(--issm-muted)]">{SETUP_BLURB}</p>
        {campusName ? (
          <p className="mt-1 text-[12px] font-semibold text-[var(--issm-navy)]">Campus: {campusName}</p>
        ) : null}
      </div>
      <nav className="flex flex-wrap gap-1.5 border-b border-[var(--issm-line)] pb-2" aria-label="Academic masters">
        {SETUP_NAV_TABS.map((item) => (
          <Link
            key={item}
            href={hrefFor({ tab: item, page: 1 })}
            className={
              item === tab
                ? "rounded-md bg-primary px-2.5 py-1 text-[13px] font-medium text-primary-foreground"
                : "rounded-md px-2.5 py-1 text-[13px] text-secondary-foreground hover:bg-secondary"
            }
          >
            {TAB_LABELS[item]}
          </Link>
        ))}
        {SETUP_EXTRA_TABS.map((item) => (
          <Link
            key={item.id}
            href={hrefFor({ tab: item.id, page: 1 })}
            className={
              item.id === tab
                ? "rounded-md bg-primary px-2.5 py-1 text-[13px] font-medium text-primary-foreground"
                : "rounded-md px-2.5 py-1 text-[13px] text-secondary-foreground hover:bg-secondary"
            }
          >
            {item.label}
          </Link>
        ))}
      </nav>
      {masterTab && TAB_HELPERS[masterTab] ? (
        <p className="text-[13px] text-[var(--issm-muted)]">{TAB_HELPERS[masterTab]}</p>
      ) : null}

      {!configured ? (
        <div className="rounded-md border border-[var(--issm-line)] p-4">
          <p className="font-medium text-[var(--issm-ink)]">Database is not configured</p>
          <p className="mt-1 text-muted-foreground">
            Connect a development Supabase project before entering academic masters.
          </p>
        </div>
      ) : null}

      {configured && loadError ? (
        <div className="rounded-md border border-destructive/30 p-4">
          <p className="font-medium text-destructive">Unable to load records</p>
          <p className="mt-1 text-muted-foreground">{loadError}</p>
        </div>
      ) : null}

      {tab === "houses" ? <HousesPanel houses={houses} campusName={campusName ?? "this campus"} /> : null}
      {tab === "mentors" ? (
        <MentorsPanel houses={houses} faculty={faculty} campusName={campusName ?? "this campus"} />
      ) : null}

      {masterTab ? (
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-muted-foreground">
          Total: {total}
          {activeCount != null ? ` · Active: ${activeCount}` : null}
        </p>
        {configured ? (
          <Button
            size="compact"
            className="shrink-0"
            onClick={() => {
              setEditing(null);
              setMode("create");
            }}
          >
            {ADD_LABELS[masterTab]}
          </Button>
        ) : null}
      </div>
      ) : null}

      {masterTab ? (
      <div className="space-y-3">
        {growingMaster ? (
          <DataTableSearch
            key={search}
            value={search}
            label="Search masters"
            placeholder="Search code or name"
            loading={navPending}
            onChange={(next) => {
              startNav(() => router.push(hrefFor({ page: 1, search: next })));
            }}
            className="max-w-md"
          />
        ) : (
          <form
            className="academic-filter-row"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              router.push(
                hrefFor({
                  page: 1,
                  search: String(form.get("search") ?? ""),
                  status: String(form.get("status") ?? "ACTIVE"),
                }),
              );
            }}
          >
            <Input
              name="search"
              defaultValue={search}
              placeholder="Search code or name"
              className="h-[34px] text-[13px]"
            />
            <select
              name="status"
              defaultValue={status}
              className="h-[34px] rounded-md border border-input bg-background px-3 text-[13px]"
            >
              <option value="ACTIVE">Active</option>
              <option value="ARCHIVED">Archived</option>
              <option value="ALL">All</option>
            </select>
            <Button type="submit" variant="secondary" size="compact">
              Apply
            </Button>
          </form>
        )}

        {configured && rows.length === 0 && !loadError ? (
          <p className="py-6 text-sm text-muted-foreground">
            {search || status !== "ACTIVE" ? "No records match this filter." : EMPTY_MESSAGES[masterTab]}
          </p>
        ) : null}

        {rows.length > 0 ? (
          <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
            <table className="academic-table table-fixed">
              <thead>
                <tr>
                  {tabHeaders(masterTab).map((header) => (
                    <th
                      key={header}
                      className={header === "Actions" ? "academic-col-actions w-[200px]" : undefined}
                    >
                      {growingMaster && header === "Status" ? (
                        <TableHeaderFilter
                          label="Status"
                          value={status}
                          allValue="ACTIVE"
                          options={[
                            { value: "ACTIVE", label: "Active" },
                            { value: "ARCHIVED", label: "Archived" },
                            { value: "ALL", label: "All" },
                          ]}
                          onChange={(value) => {
                            startNav(() => router.push(hrefFor({ page: 1, status: value })));
                          }}
                        />
                      ) : (
                        header
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={String(row.id)}>
                    {tabCells(masterTab, row, options, sectionTeachers).map((cell, index) => (
                      <td key={`${String(row.id)}-${index}`} className="text-[13px]">
                        {cell}
                      </td>
                    ))}
                    <td className="academic-col-actions">
                      <AcademicIconActions>
                        <AcademicIconAction
                          label={`Edit ${String(row.name ?? "record")}`}
                          icon="edit"
                          onClick={() => {
                            setEditing(row);
                            setMode("edit");
                          }}
                        />
                        {masterTab === "subjects" ? (
                          <AcademicIconAction
                            label={`Syllabus ${String(row.name ?? "subject")}`}
                            icon="academic"
                            onClick={() => setSyllabusSubject(row)}
                          />
                        ) : null}
                        {masterTab === "sections" ? (
                          <AcademicIconAction
                            label={`Class teacher ${String(row.name ?? "section")}`}
                            icon="academic"
                            onClick={() => setTeacherSection(row)}
                          />
                        ) : null}
                        <StatusButton
                          tab={masterTab}
                          id={String(row.id)}
                          nextStatus={row.status === "ARCHIVED" ? "ACTIVE" : "ARCHIVED"}
                        />
                      </AcademicIconActions>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {growingMaster ? (
          <DataTablePagination
            page={page}
            totalPages={pageCount}
            total={total}
            pageSize={pageSize}
            pending={navPending}
            getPageHref={(nextPage) => hrefFor({ page: nextPage })}
            getPageSizeHref={(size) => hrefFor({ page: 1, pageSize: size })}
          />
        ) : (
          <AcademicPagination
            total={total}
            page={page}
            pageCount={pageCount}
            previousHref={hrefFor({ page: Math.max(1, page - 1) })}
            nextHref={hrefFor({ page: Math.min(pageCount, page + 1) })}
          />
        )}
      </div>
      ) : null}

      {masterTab && mode === "create" && masterTab === "subjects" ? (
        <SubjectCreateWizard
          options={options}
          onClose={closeForm}
          onSuccess={() => {
            closeForm();
            router.refresh();
          }}
        />
      ) : null}

      {masterTab && mode !== "list" && !(mode === "create" && masterTab === "subjects") ? (
        <MasterFormDialog
          key={`${mode}-${editing?.id ?? "new"}-${masterTab}`}
          tab={masterTab}
          editing={editing}
          options={options}
          campusName={campusName}
          onClose={closeForm}
          onSuccess={() => {
            closeForm();
            router.refresh();
          }}
        />
      ) : null}

      {teacherSection ? (
        <SectionClassTeacherPanel
          sectionId={String(teacherSection.id)}
          sectionName={String(teacherSection.name ?? "Section")}
          campusName={campusName ?? "this campus"}
          faculty={faculty}
          onClose={() => setTeacherSection(null)}
        />
      ) : null}

      {syllabusSubject ? (
        <SubjectSyllabusModal
          key={String(syllabusSubject.id)}
          subjectId={String(syllabusSubject.id)}
          subjectName={String(syllabusSubject.name ?? "Subject")}
          subjectCode={String(syllabusSubject.code ?? "—")}
          programmeLabel={
            options.programmes.find((row) => row.id === String(syllabusSubject.programme_id ?? ""))
              ?.label
          }
          semesterLabel={
            options.semesters.find((row) => row.id === String(syllabusSubject.semester_id ?? ""))
              ?.label
          }
          onClose={() => setSyllabusSubject(null)}
          onSaved={() => {
            setSyllabusSubject(null);
            router.refresh();
          }}
        />
      ) : null}
    </div>
  );
}

function tabHeaders(tab: AcademicTab): string[] {
  switch (tab) {
    case "programmes":
      return ["Programme", "Code", "Status", "Actions"];
    case "academic-years":
      return ["Academic Year", "Programme(s)", "Cohort", "Start", "End", "Status", "Actions"];
    case "semesters":
      return ["Semester", "Programme", "Academic Year", "Status", "Actions"];
    case "sections":
      return ["Section", "Programme", "Academic Year", "Semester", "Students", "Class teacher", "Status", "Actions"];
    case "subjects":
      return ["Subject", "Code", "Programme", "Semester", "Syllabus", "Status", "Actions"];
    case "specializations":
      return ["Specialization", "Code", "Programme", "Status", "Actions"];
    default:
      return ["Name", "Code", "Status", "Actions"];
  }
}

function chip(text: string) {
  return (
    <span className="mr-1 inline-flex rounded-md bg-[#eef1f7] px-1.5 py-0.5 text-[11px] font-medium text-[var(--issm-ink)]">
      {text}
    </span>
  );
}

function tabCells(
  tab: AcademicTab,
  row: Row,
  options: {
    programmes: Array<MasterOption & { code?: string }>;
    academicYears: Array<MasterOption & { code?: string; startsOn?: string; endsOn?: string }>;
    batches: Array<MasterOption & { programmeId: string; academicYearId?: string | null }>;
    semesters: Array<MasterOption & { programmeId: string; sequenceNo?: number }>;
    sections?: Array<MasterOption & { batchId: string; semesterId: string; studentCount: number }>;
    syllabusSubjectIds?: string[];
  },
  sectionTeachers: Record<string, { facultyName: string; effectiveFrom: string }> = {},
): Array<string | ReactNode> {
  const programmeLabel = (id: string | null | undefined) =>
    options.programmes.find((item) => item.id === String(id ?? ""))?.label ?? "—";
  const semesterLabel = (id: string | null | undefined) =>
    options.semesters.find((item) => item.id === String(id ?? ""))?.label ?? "—";
  const yearLabel = (id: string | null | undefined) =>
    options.academicYears.find((item) => item.id === String(id ?? ""))?.label ?? "—";

  if (tab === "programmes") {
    return [String(row.name ?? "—"), String(row.code ?? "—"), String(row.status)];
  }

  if (tab === "academic-years") {
    const linkedBatches = options.batches.filter((batch) => batch.academicYearId === String(row.id));
    const programmes = [
      ...new Set(
        linkedBatches.map((batch) => programmeLabel(batch.programmeId)).filter((label) => label !== "—"),
      ),
    ];
    return [
      String(row.name ?? "—"),
      programmes.length > 0 ? programmes.map((label) => chip(label.split(" — ")[0] ?? label)) : "—",
      linkedBatches.length > 0 ? linkedBatches.map((batch) => batch.label).join(", ") : "—",
      String(row.starts_on ?? "—"),
      String(row.ends_on ?? "—"),
      String(row.status),
    ];
  }

  if (tab === "semesters") {
    const programmeId = String(row.programme_id ?? "");
    const years = [
      ...new Set(
        options.batches
          .filter((batch) => batch.programmeId === programmeId && batch.academicYearId)
          .map((batch) => yearLabel(batch.academicYearId)),
      ),
    ].filter((label) => label !== "—");
    return [
      String(row.name ?? "—"),
      programmeLabel(programmeId),
      years.length > 0 ? years.join(", ") : "—",
      String(row.status),
    ];
  }

  if (tab === "sections") {
    const batch = options.batches.find((item) => item.id === String(row.batch_id ?? ""));
    const students =
      options.sections?.find((item) => item.id === String(row.id))?.studentCount ?? "—";
    return [
      String(row.name ?? "—"),
      programmeLabel(batch?.programmeId),
      yearLabel(batch?.academicYearId),
      semesterLabel(String(row.semester_id ?? "")),
      String(students),
      sectionTeachers[String(row.id)]?.facultyName ?? "—",
      String(row.status),
    ];
  }

  if (tab === "subjects") {
    const hasSyllabus = (options.syllabusSubjectIds ?? []).includes(String(row.id));
    return [
      String(row.name ?? "—"),
      String(row.code ?? "—"),
      programmeLabel(String(row.programme_id ?? "")),
      semesterLabel(String(row.semester_id ?? "")),
      hasSyllabus ? "Configured" : "Not Set",
      String(row.status),
    ];
  }

  if (tab === "specializations") {
    return [
      String(row.name ?? "—"),
      String(row.code ?? "—"),
      programmeLabel(String(row.programme_id ?? "")),
      String(row.status),
    ];
  }

  return [String(row.name ?? "—"), String(row.code ?? "—"), String(row.status)];
}

function MasterFormDialog({
  tab,
  editing,
  options,
  campusName,
  onClose,
  onSuccess,
}: {
  tab: AcademicTab;
  editing: Row | null;
  campusName?: string | null;
  options: {
    programmes: Array<MasterOption & { code?: string }>;
    academicYears: Array<MasterOption & { code?: string; startsOn?: string; endsOn?: string }>;
    batches: Array<MasterOption & { programmeId: string; academicYearId?: string | null }>;
    semesters: Array<MasterOption & { programmeId: string; sequenceNo?: number }>;
    specializations?: Array<MasterOption & { programmeId: string }>;
  };
  onClose: () => void;
  onSuccess: () => void;
}) {
  const toast = useAcademicToast();
  const mode = editing ? "edit" : "create";
  const action = mode === "edit" ? updateActions[tab] : createActions[tab];
  const [result, formAction, pending] = useActionState(
    async (_prev: MasterActionResult | null, formData: FormData) => {
      const next = await action(formData);
      if (next.ok) {
        toast.success(mode === "edit" ? SUCCESS_UPDATE[tab] : SUCCESS_CREATE[tab]);
        onSuccess();
      } else {
        toast.error(
          academicFeedbackMessage(
            next.message,
            mode === "edit"
              ? "Unable to update this record. Please try again."
              : "Unable to create this record. Please try again.",
          ),
        );
      }
      return next;
    },
    null,
  );

  return (
    <AcademicDialog
      title={mode === "edit" ? "Edit record" : ADD_LABELS[tab]}
      size="workspace"
      onClose={onClose}
      footer={
        <>
          <Button type="button" size="compact" variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" size="compact" form="master-form" disabled={pending}>
            {pending ? "Saving..." : mode === "edit" ? "Save changes" : "Create"}
          </Button>
        </>
      }
    >
      <form data-issm-confirm="save" id="master-form" action={formAction} className="space-y-4">
        {editing?.id ? <input type="hidden" name="id" value={String(editing.id)} /> : null}
        {tab === "sections" ? (
          <p className="text-[13px] text-[var(--issm-muted)]">
            Campus {campusName ?? "follows the programme cohort"}. Section campus matches that cohort.
            There is no separate campus control.
          </p>
        ) : null}
        <MasterForm
          tab={tab}
          options={options}
          defaults={toDefaults(tab, editing)}
          result={result}
          pending={pending}
          hideSubmit
        />
      </form>
    </AcademicDialog>
  );
}

function StatusButton({
  tab,
  id,
  nextStatus,
}: {
  tab: AcademicTab;
  id: string;
  nextStatus: "ACTIVE" | "ARCHIVED";
}) {
  const router = useRouter();
  const toast = useAcademicToast();
  const { ask } = useGuardedMutation();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [result, formAction, pending] = useActionState(
    async (_prev: MasterActionResult | null, formData: FormData) => {
      const next = await statusActions[tab](formData);
      if (next.ok) {
        toast.success(nextStatus === "ARCHIVED" ? SUCCESS_ARCHIVE[tab] : SUCCESS_ACTIVATE[tab]);
        setConfirmOpen(false);
        router.refresh();
      } else {
        toast.error(
          academicFeedbackMessage(
            next.message,
            nextStatus === "ARCHIVED"
              ? "Unable to archive this record. Please try again."
              : "Unable to activate this record. Please try again.",
          ),
        );
      }
      return next;
    },
    null,
  );
  const label = nextStatus === "ARCHIVED" ? "Archive" : "Reactivate";

  return (
    <>
      <AcademicIconAction
        label={label}
        icon={nextStatus === "ARCHIVED" ? "archive" : "restore"}
        variant="ghost"
        data-action={nextStatus === "ARCHIVED" ? "ARCHIVE" : "REACTIVATE"}
        disabled={pending}
        onClick={() => {
          if (nextStatus === "ARCHIVED") setConfirmOpen(true);
          else {
            void (async () => {
              if (pending) return;
              const accepted = await ask("UPDATE", {
                title: "Reactivate this record?",
                message: "Are you sure you want to update this information?",
                confirmLabel: "Update",
              });
              if (!accepted) return;
              const formData = new FormData();
              formData.set("id", id);
              formData.set("nextStatus", nextStatus);
              void formAction(formData);
            })();
          }
        }}
      />
      {confirmOpen ? (
        <AcademicConfirmDialog
          title="Archive this record?"
          message="It will stay in history and can be reactivated later."
          confirmLabel="Archive"
          destructive
          pending={pending}
          onClose={() => setConfirmOpen(false)}
          onConfirm={() => {
            const formData = new FormData();
            formData.set("id", id);
            formData.set("nextStatus", "ARCHIVED");
            void formAction(formData);
          }}
        />
      ) : null}
      {result && !result.ok ? <p className="mt-1 text-xs text-destructive">{result.message}</p> : null}
    </>
  );
}

function toDefaults(tab: AcademicTab, row: Row | null) {
  if (!row) return undefined;
  return {
    id: String(row.id ?? ""),
    code: String(row.code ?? ""),
    name: String(row.name ?? ""),
    description: String(row.description ?? ""),
    startsOn: String(row.starts_on ?? ""),
    endsOn: String(row.ends_on ?? ""),
    programmeId: String(row.programme_id ?? ""),
    academicYearId: String(row.academic_year_id ?? ""),
    sequenceNo: String(row.sequence_no ?? ""),
    batchId: String(row.batch_id ?? ""),
    semesterId: String(row.semester_id ?? ""),
    tab,
  };
}
