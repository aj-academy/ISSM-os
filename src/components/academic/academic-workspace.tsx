"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MasterForm } from "@/components/academic/master-forms";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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

  function hrefFor(next: { page?: number; tab?: AcademicTab; search?: string; status?: string }) {
    const params = new URLSearchParams();
    params.set("tab", next.tab ?? tab);
    params.set("page", String(next.page ?? page));
    params.set("pageSize", String(pageSize));
    params.set("search", next.search ?? search);
    params.set("status", next.status ?? status);
    return `/academics/super-admin/academic?${params.toString()}`;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        {ACADEMIC_TABS.map((item) => (
          <Link
            key={item}
            href={hrefFor({ tab: item, page: 1 })}
            className={
              item === tab
                ? "rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground"
                : "rounded-md bg-secondary px-3 py-1.5 text-sm text-secondary-foreground"
            }
          >
            {TAB_LABELS[item]}
          </Link>
        ))}
      </div>

      {!configured ? (
        <Card>
          <CardHeader>
            <CardTitle>Database is not configured</CardTitle>
            <CardDescription>
              Academic masters are ready in code. Connect a development Supabase
              project and apply Phase 2 then Phase 3 migrations before entering data.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {configured && loadError ? (
        <Card>
          <CardHeader>
            <CardTitle>Unable to load records</CardTitle>
            <CardDescription>{loadError}</CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>{TAB_LABELS[tab]}</CardTitle>
            <CardDescription>
              Search and pagination are applied on the server. Archive keeps history.
            </CardDescription>
          </div>
          {configured ? (
            <Button
              onClick={() => {
                setEditing(null);
                setMode("create");
              }}
            >
              Add {TAB_LABELS[tab].slice(0, -1)}
            </Button>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            className="grid gap-3 sm:grid-cols-[1fr_160px_auto]"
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
            <Input name="search" defaultValue={search} placeholder="Search code or name" />
            <select
              name="status"
              defaultValue={status}
              className="h-10 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="ACTIVE">Active</option>
              <option value="ARCHIVED">Archived</option>
              <option value="ALL">All</option>
            </select>
            <Button type="submit" variant="secondary">
              Apply
            </Button>
          </form>

          {configured && rows.length === 0 && !loadError ? (
            <p className="text-sm text-muted-foreground">No records match this filter.</p>
          ) : null}

          {rows.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Name</th>
                    <th className="py-2 pr-3 font-medium">Code</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={String(row.id)} className="border-b border-border/70">
                      <td className="py-3 pr-3">{String(row.name ?? "—")}</td>
                      <td className="py-3 pr-3">{String(row.code ?? "—")}</td>
                      <td className="py-3 pr-3">{String(row.status)}</td>
                      <td className="py-3">
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            variant="outline"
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
              <Button asChild size="sm" variant="outline" disabled={page <= 1}>
                <Link href={hrefFor({ page: Math.max(1, page - 1) })}>Previous</Link>
              </Button>
              <Button asChild size="sm" variant="outline" disabled={page >= pageCount}>
                <Link href={hrefFor({ page: page + 1 })}>Next</Link>
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {mode !== "list" ? (
        <Card>
          <CardHeader>
            <CardTitle>{mode === "edit" ? "Edit record" : "Create record"}</CardTitle>
          </CardHeader>
          <CardContent>
            <form action={formAction} className="space-y-4">
              {editing?.id ? <input type="hidden" name="id" value={String(editing.id)} /> : null}
              <MasterForm
                tab={tab}
                options={options}
                defaults={toDefaults(tab, editing)}
                result={result}
                pending={pending}
              />
            </form>
          </CardContent>
        </Card>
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
      <Button size="sm" variant="ghost" type="submit" disabled={pending}>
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
