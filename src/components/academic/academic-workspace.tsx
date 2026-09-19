"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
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
import { ACADEMIC_TABS } from "@/types/academic-masters";

const TAB_LABELS: Record<AcademicTab, string> = {
  programmes: "Programmes",
  "academic-years": "Academic Years",
  batches: "Batches",
  semesters: "Semesters",
  sections: "Sections",
  subjects: "Subjects",
  specializations: "Specializations",
};

const TAB_DESCRIPTIONS: Record<AcademicTab, string> = {
  programmes: "Manage programmes offered by the institution.",
  "academic-years": "Manage academic-year periods used by batches and enrolments.",
  batches: "Manage student cohorts associated with programmes and academic years.",
  semesters: "Manage semester structure for programmes/batches.",
  sections: "Manage teaching sections within the academic structure.",
  subjects: "Manage subjects used in timetable and faculty mappings.",
  specializations: "Manage programme specializations where applicable.",
};

const EMPTY_MESSAGES: Record<AcademicTab, string> = {
  programmes: "No programmes found.",
  "academic-years": "No academic years found.",
  batches: "No batches found.",
  semesters: "No semesters found.",
  sections: "No sections found.",
  subjects: "No subjects found.",
  specializations: "No specializations found.",
};

const ADD_LABELS: Record<AcademicTab, string> = {
  programmes: "Add Programme",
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
    batches: Array<MasterOption & { programmeId: string }>;
    semesters: Array<MasterOption & { programmeId: string }>;
  };
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"list" | "create" | "edit">("list");
  const [editing, setEditing] = useState<Row | null>(null);
  const action = mode === "edit" ? updateActions[tab] : createActions[tab];
  const [result, formAction, pending] = useActionState(
    async (_prev: MasterActionResult | null, formData: FormData) => action(formData),
    null,
  );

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

  return (
    <div className="space-y-4 text-sm">
      <nav className="flex flex-wrap gap-1.5 border-b border-[var(--issm-line)] pb-2">
        {ACADEMIC_TABS.map((item) => (
          <Link
            key={item}
            href={hrefFor({ tab: item, page: 1 })}
            className={
              item === tab
                ? "rounded-md bg-primary px-2.5 py-1 text-sm font-medium text-primary-foreground"
                : "rounded-md px-2.5 py-1 text-sm text-secondary-foreground hover:bg-secondary"
            }
          >
            {TAB_LABELS[item]}
          </Link>
        ))}
      </nav>

      {!configured ? (
        <div className="rounded-md border border-[var(--issm-line)] p-4">
          <p className="font-medium text-[var(--issm-ink)]">Database is not configured</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Academic masters are ready in code. Connect a development Supabase project and apply
            Phase 2 then Phase 3 migrations before entering data.
          </p>
        </div>
      ) : null}

      {configured && loadError ? (
        <div className="rounded-md border border-destructive/30 p-4">
          <p className="font-medium text-destructive">Unable to load records</p>
          <p className="mt-1 text-sm text-muted-foreground">{loadError}</p>
        </div>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <h2 className="text-xl font-semibold text-[var(--issm-ink)]">{TAB_LABELS[tab]}</h2>
          <p className="text-sm text-muted-foreground">{TAB_DESCRIPTIONS[tab]}</p>
          <p className="text-sm text-muted-foreground">
            Total: {total}
            {activeCount != null ? ` · Active: ${activeCount}` : null}
          </p>
        </div>
        {configured ? (
          <Button
            size="sm"
            className="h-9 shrink-0 px-3 text-sm"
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
          className="grid gap-2 sm:grid-cols-[1fr_140px_auto]"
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
            className="h-9 text-sm"
          />
          <select
            name="status"
            defaultValue={status}
            className="h-9 rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="ACTIVE">Active</option>
            <option value="ARCHIVED">Archived</option>
            <option value="ALL">All</option>
          </select>
          <Button type="submit" variant="secondary" size="sm" className="h-9 px-3 text-sm">
            Apply
          </Button>
        </form>

        {configured && rows.length === 0 && !loadError ? (
          <p className="py-6 text-sm text-muted-foreground">
            {search || status !== "ACTIVE" ? "No records match this filter." : EMPTY_MESSAGES[tab]}
          </p>
        ) : null}

        {rows.length > 0 ? (
          <div className="overflow-x-auto rounded-md border border-[var(--issm-line)]">
            <table className="w-full min-w-[640px] table-fixed text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--issm-line)] bg-[var(--issm-canvas,#f8f9fc)] text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <th className="px-3 py-2 text-left font-semibold">Name</th>
                  <th className="w-[140px] px-3 py-2 text-left font-semibold">Code</th>
                  <th className="w-[110px] px-3 py-2 text-left font-semibold">Status</th>
                  <th className="w-[180px] px-3 py-2 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={String(row.id)} className="border-b border-[var(--issm-line)] last:border-0">
                    <td className="px-3 py-2.5 align-middle text-[var(--issm-ink)]">
                      {String(row.name ?? "—")}
                    </td>
                    <td className="px-3 py-2.5 align-middle">{String(row.code ?? "—")}</td>
                    <td className="px-3 py-2.5 align-middle">{String(row.status)}</td>
                    <td className="px-3 py-2.5 align-middle">
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 px-2.5 text-xs"
                          onClick={() => {
                            setEditing(row);
                            setMode("edit");
                          }}
                        >
                          Edit
                        </Button>
                        <StatusButton
                          tab={tab}
                          id={String(row.id)}
                          nextStatus={row.status === "ARCHIVED" ? "ACTIVE" : "ARCHIVED"}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <p>
            {total} record{total === 1 ? "" : "s"} · page {page} of {pageCount}
          </p>
          <div className="flex gap-2">
            <Button asChild size="sm" variant="outline" className="h-8 px-2.5 text-xs" disabled={page <= 1}>
              <Link href={hrefFor({ page: Math.max(1, page - 1) })}>Previous</Link>
            </Button>
            <Button
              asChild
              size="sm"
              variant="outline"
              className="h-8 px-2.5 text-xs"
              disabled={page >= pageCount}
            >
              <Link href={hrefFor({ page: page + 1 })}>Next</Link>
            </Button>
          </div>
        </div>
      </div>

      {mode !== "list" ? (
        <div className="rounded-md border border-[var(--issm-line)] p-4">
          <h3 className="mb-3 text-base font-semibold text-[var(--issm-ink)]">
            {mode === "edit" ? "Edit record" : "Create record"}
          </h3>
          <form action={formAction} className="space-y-4">
            {editing?.id ? <input type="hidden" name="id" value={String(editing.id)} /> : null}
            <MasterForm
              tab={tab}
              options={options}
              defaults={toDefaults(tab, editing)}
              result={result}
              pending={pending}
              onCancel={() => {
                setMode("list");
                setEditing(null);
              }}
            />
          </form>
        </div>
      ) : null}
    </div>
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
  const [result, formAction, pending] = useActionState(
    async (_prev: MasterActionResult | null, formData: FormData) => statusActions[tab](formData),
    null,
  );
  const label = nextStatus === "ARCHIVED" ? "Archive" : "Reactivate";

  return (
    <form
      action={formAction}
      onSubmit={(event) => {
        if (nextStatus === "ARCHIVED" && !window.confirm("Archive this record? It will stay in history.")) {
          event.preventDefault();
        }
      }}
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="nextStatus" value={nextStatus} />
      <Button size="sm" variant="ghost" type="submit" disabled={pending} className="h-8 px-2 text-xs">
        {pending ? "Working..." : label}
      </Button>
      {result && !result.ok ? <p className="mt-1 text-xs text-destructive">{result.message}</p> : null}
    </form>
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
