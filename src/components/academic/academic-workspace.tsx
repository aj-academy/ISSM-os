"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import { AcademicConfirmDialog } from "@/components/academic/academic-confirm-dialog";
import {
  AcademicIconAction,
  AcademicIconActions,
} from "@/components/academic/academic-icon-action";
import { AcademicPagination } from "@/components/academic/academic-pagination";
import { MasterForm } from "@/components/academic/master-forms";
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

const SETUP_ORDER =
  "Setup order: Academic Programme → Academic Year → Semester → Section → Subjects → Specializations. Programme cohorts stay linked under Academic Year.";

const TAB_HELPERS: Partial<Record<AcademicTab, string>> = {
  programmes: "ISSM currently offers MBA and PGPM.",
  "academic-years":
    "Each Academic Year can list linked programme cohorts (for example MBA 2026–28). Cohorts are no longer a separate Setup page.",
  specializations: "Applicable from Semester 3 onward. Not required for Semesters 1–2.",
  subjects:
    "Syllabus persistence requires a schema update before editable syllabus content can be stored safely.",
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
}: {
  tab: AcademicTab;
  rows: Row[];
  total: number;
  page: number;
  pageSize: number;
  search: string;
  status: string;
  configured: boolean;
  loadError?: string;
  options: {
    programmes: MasterOption[];
    academicYears: MasterOption[];
    batches: Array<MasterOption & { programmeId: string; academicYearId?: string | null }>;
    semesters: Array<MasterOption & { programmeId: string }>;
  };
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"list" | "create" | "edit">("list");
  const [editing, setEditing] = useState<Row | null>(null);

  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const activeCount = status === "ACTIVE" ? total : null;

  function hrefFor(next: { page?: number; tab?: AcademicTab; search?: string; status?: string }) {
    const params = new URLSearchParams();
    params.set("tab", next.tab ?? tab);
    params.set("page", String(next.page ?? page));
    params.set("pageSize", String(pageSize));
    params.set("search", next.search ?? search);
    params.set("status", next.status ?? status);
    return `/academics/admin/academic?${params.toString()}`;
  }

  function closeForm() {
    setMode("list");
    setEditing(null);
  }

  return (
    <div className="space-y-3">
      <div className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-2">
        <h1 className="text-[18px] font-semibold text-[var(--issm-ink)]">Setup</h1>
        <p className="mt-0.5 text-[13px] text-[var(--issm-muted)]">{SETUP_ORDER}</p>
        <ol className="mt-2 flex flex-wrap gap-1.5 text-[12px] text-[var(--issm-muted)]">
          {SETUP_NAV_TABS.map((item, index) => (
            <li
              key={item}
              className={
                item === tab
                  ? "rounded-md bg-white px-2 py-0.5 font-semibold text-[var(--issm-ink)]"
                  : "rounded-md px-2 py-0.5"
              }
            >
              {index + 1}. {TAB_LABELS[item]}
            </li>
          ))}
        </ol>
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
      </nav>
      {TAB_HELPERS[tab] ? (
        <p className="text-[13px] text-[var(--issm-muted)]">{TAB_HELPERS[tab]}</p>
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
            {ADD_LABELS[tab]}
          </Button>
        ) : null}
      </div>

      <div className="space-y-3">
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

        {configured && rows.length === 0 && !loadError ? (
          <p className="py-6 text-sm text-muted-foreground">
            {search || status !== "ACTIVE" ? "No records match this filter." : EMPTY_MESSAGES[tab]}
          </p>
        ) : null}

        {rows.length > 0 ? (
          <div className="academic-table-wrap scrollbar-hidden">
            <table className="academic-table table-fixed">
              <thead>
                <tr>
                  <th>Name</th>
                  <th className="w-[140px]">Code</th>
                  {tab === "academic-years" ? <th>Programme cohorts</th> : null}
                  <th className="w-[110px]">Status</th>
                  <th className="academic-col-actions w-[180px]">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const cohorts =
                    tab === "academic-years"
                      ? options.batches
                          .filter((batch) => batch.academicYearId === String(row.id))
                          .map((batch) => batch.label)
                      : [];
                  return (
                    <tr key={String(row.id)}>
                      <td>{String(row.name ?? "—")}</td>
                      <td>{String(row.code ?? "—")}</td>
                      {tab === "academic-years" ? (
                        <td className="text-[13px] text-[var(--issm-muted)]">
                          {cohorts.length > 0 ? cohorts.join(", ") : "No linked cohort yet"}
                        </td>
                      ) : null}
                      <td>{String(row.status)}</td>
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
                          <StatusButton
                            tab={tab}
                            id={String(row.id)}
                            nextStatus={row.status === "ARCHIVED" ? "ACTIVE" : "ARCHIVED"}
                          />
                        </AcademicIconActions>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}

        <AcademicPagination
          total={total}
          page={page}
          pageCount={pageCount}
          previousHref={hrefFor({ page: Math.max(1, page - 1) })}
          nextHref={hrefFor({ page: page + 1 })}
        />
      </div>

      {mode !== "list" ? (
        <MasterFormDialog
          key={`${mode}-${editing?.id ?? "new"}-${tab}`}
          tab={tab}
          editing={editing}
          options={options}
          onClose={closeForm}
          onSuccess={() => {
            closeForm();
            router.refresh();
          }}
        />
      ) : null}
    </div>
  );
}

function MasterFormDialog({
  tab,
  editing,
  options,
  onClose,
  onSuccess,
}: {
  tab: AcademicTab;
  editing: Row | null;
  options: {
    programmes: MasterOption[];
    academicYears: MasterOption[];
    batches: Array<MasterOption & { programmeId: string; academicYearId?: string | null }>;
    semesters: Array<MasterOption & { programmeId: string }>;
  };
  onClose: () => void;
  onSuccess: () => void;
}) {
  const mode = editing ? "edit" : "create";
  const action = mode === "edit" ? updateActions[tab] : createActions[tab];
  const [result, formAction, pending] = useActionState(
    async (_prev: MasterActionResult | null, formData: FormData) => {
      const next = await action(formData);
      if (next.ok) onSuccess();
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
      <form id="master-form" action={formAction} className="space-y-4">
        {editing?.id ? <input type="hidden" name="id" value={String(editing.id)} /> : null}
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
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [result, formAction, pending] = useActionState(
    async (_prev: MasterActionResult | null, formData: FormData) => {
      const next = await statusActions[tab](formData);
      if (next.ok) setConfirmOpen(false);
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
            const formData = new FormData();
            formData.set("id", id);
            formData.set("nextStatus", nextStatus);
            void formAction(formData);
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
