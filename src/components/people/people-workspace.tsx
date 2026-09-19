"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AcademicPagination } from "@/components/academic/academic-pagination";
import { FacultyForm, StudentForm } from "@/components/people/people-forms";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createFacultyAction,
  setFacultyStatusAction,
  updateFacultyAction,
} from "@/server/actions/faculty";
import {
  createStudentAction,
  setStudentStatusAction,
  updateStudentAction,
  type PeopleActionResult,
} from "@/server/actions/students";
import {
  FACULTY_STATUSES,
  STUDENT_STATUS_LABELS,
  STUDENT_STATUSES,
  type StudentStatus,
} from "@/types/people";

type Kind = "students" | "faculty";
type Row = Record<string, string | number | null>;

export function PeopleWorkspace({
  kind,
  rows,
  total,
  page,
  pageSize,
  search,
  status,
  configured,
  loadError,
}: {
  kind: Kind;
  rows: Row[];
  total: number;
  page: number;
  pageSize: number;
  search: string;
  status: string;
  configured: boolean;
  loadError?: string;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"list" | "create" | "edit">("list");
  const [editing, setEditing] = useState<Row | null>(null);
  const createAction = kind === "students" ? createStudentAction : createFacultyAction;
  const updateAction = kind === "students" ? updateStudentAction : updateFacultyAction;
  const action = mode === "edit" ? updateAction : createAction;
  const [result, formAction, pending] = useActionState(
    async (_prev: PeopleActionResult | null, formData: FormData) => action(formData),
    null,
  );

  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const base = kind === "students" ? "/academics/admin/students" : "/academics/admin/faculty";
  const title = kind === "students" ? "Students" : "Faculty";
  const statuses = kind === "students" ? STUDENT_STATUSES : FACULTY_STATUSES;

  function hrefFor(next: { page?: number; search?: string; status?: string }) {
    const params = new URLSearchParams();
    params.set("page", String(next.page ?? page));
    params.set("pageSize", String(pageSize));
    params.set("search", next.search ?? search);
    params.set("status", next.status ?? status);
    return `${base}?${params.toString()}`;
  }

  return (
    <div className="space-y-4 text-sm">
      {!configured ? (
        <div className="rounded-md border border-[var(--issm-line)] bg-white p-4">
          <p className="font-semibold text-[var(--issm-ink)]">Database is not configured</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {title} management is ready in code. Connect a development Supabase project and apply
            Phase 2–4 migrations before entering data.
          </p>
        </div>
      ) : null}

      {configured && loadError ? (
        <div className="rounded-md border border-destructive/30 p-4">
          <p className="font-semibold text-destructive">Unable to load records</p>
          <p className="mt-1 text-sm text-muted-foreground">{loadError}</p>
        </div>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <h2 className="academic-section-title">{title}</h2>
          <p className="text-sm text-muted-foreground">
            Search and pagination run on the server. Academic placement is not stored on these
            profiles.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="compact" variant="outline">
            <Link href={`${base}/import`}>Import {title}</Link>
          </Button>
          {configured ? (
            <Button
              size="compact"
              onClick={() => {
                setEditing(null);
                setMode("create");
              }}
            >
              Add {kind === "students" ? "Student" : "Faculty"}
            </Button>
          ) : null}
        </div>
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
            className="h-9 text-sm"
            placeholder={
              kind === "students"
                ? "Search register number, name, or email"
                : "Search employee ID, name, or email"
            }
          />
          <select
            name="status"
            defaultValue={status}
            className="h-9 rounded-md border border-input bg-background px-3 text-sm"
          >
            {statuses.map((item) => (
              <option key={item} value={item}>
                {kind === "students"
                  ? STUDENT_STATUS_LABELS[item as StudentStatus]
                  : item === "ACTIVE"
                    ? "Active"
                    : "Inactive"}
              </option>
            ))}
            <option value="ALL">All</option>
          </select>
          <Button type="submit" size="compact" variant="secondary">
            Apply
          </Button>
        </form>

        {configured && rows.length === 0 && !loadError && !search && status === "ACTIVE" ? (
          <p className="py-6 text-sm text-muted-foreground">No {title.toLowerCase()} have been added yet.</p>
        ) : null}
        {configured && rows.length === 0 && !loadError && (search || status !== "ACTIVE") ? (
          <p className="py-6 text-sm text-muted-foreground">No records match this filter.</p>
        ) : null}

        {rows.length > 0 ? (
          <div className="issm-table-wrap scrollbar-hidden">
            <table>
              <thead>
                <tr>
                  <th className="w-[140px]">
                    {kind === "students" ? "Register no." : "Employee ID"}
                  </th>
                  <th>Name</th>
                  <th>Official email</th>
                  <th className="w-[110px]">Status</th>
                  <th className="academic-col-actions w-[280px]">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={String(row.id)}>
                    <td>{String(kind === "students" ? row.register_number : row.employee_id)}</td>
                    <td>{String(row.full_name)}</td>
                    <td className="max-w-[240px] truncate">{String(row.official_email)}</td>
                    <td>{String(row.status)}</td>
                    <td className="academic-col-actions">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        <Button asChild size="row" variant="outline">
                          <Link href={`${base}/${row.id}`}>View</Link>
                        </Button>
                        {kind === "students" ? (
                          <Button asChild size="row" variant="outline">
                            <Link href={`${base}/${row.id}/academic`}>Academic</Link>
                          </Button>
                        ) : null}
                        <Button
                          size="row"
                          variant="outline"
                          onClick={() => {
                            setEditing(row);
                            setMode("edit");
                          }}
                        >
                          Edit
                        </Button>
                        <StatusButton
                          kind={kind}
                          id={String(row.id)}
                          current={String(row.status)}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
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
        <div className="rounded-md border border-[var(--issm-line)] bg-white p-4">
          <h3 className="mb-3 text-base font-semibold text-[var(--issm-ink)]">
            {mode === "edit"
              ? `Edit ${kind === "students" ? "student" : "faculty"}`
              : `Create ${kind === "students" ? "student" : "faculty"}`}
          </h3>
          <form action={formAction} className="space-y-4">
            {editing?.id ? <input type="hidden" name="id" value={String(editing.id)} /> : null}
            {kind === "students" ? (
              <StudentForm
                defaults={studentDefaults(editing)}
                result={result}
                pending={pending}
              />
            ) : (
              <FacultyForm
                defaults={facultyDefaults(editing)}
                result={result}
                pending={pending}
              />
            )}
          </form>
        </div>
      ) : null}
    </div>
  );
}

function StatusButton({
  kind,
  id,
  current,
}: {
  kind: Kind;
  id: string;
  current: string;
}) {
  const nextStatus = current === "ACTIVE" ? "INACTIVE" : "ACTIVE";
  const action = kind === "students" ? setStudentStatusAction : setFacultyStatusAction;
  const [result, formAction, pending] = useActionState(
    async (_prev: PeopleActionResult | null, formData: FormData) => action(formData),
    null,
  );

  return (
    <form
      action={formAction}
      onSubmit={(event) => {
        if (nextStatus === "INACTIVE" && !window.confirm("Deactivate this account? History will be kept.")) {
          event.preventDefault();
        }
      }}
      className="inline"
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value={nextStatus} />
      <Button size="row" variant="ghost" type="submit" disabled={pending}>
        {pending ? "Working..." : nextStatus === "INACTIVE" ? "Deactivate" : "Activate"}
      </Button>
      {result && !result.ok ? <p className="mt-1 text-xs text-destructive">{result.message}</p> : null}
    </form>
  );
}

function studentDefaults(row: Row | null) {
  if (!row) return undefined;
  return {
    registerNumber: String(row.register_number ?? ""),
    fullName: String(row.full_name ?? ""),
    officialEmail: String(row.official_email ?? ""),
    mobile: String(row.mobile ?? ""),
    status: String(row.status ?? "ACTIVE"),
  };
}

function facultyDefaults(row: Row | null) {
  if (!row) return undefined;
  return {
    employeeId: String(row.employee_id ?? ""),
    fullName: String(row.full_name ?? ""),
    officialEmail: String(row.official_email ?? ""),
    phone: String(row.phone ?? ""),
    department: String(row.department ?? ""),
    designation: String(row.designation ?? ""),
    status: String(row.status ?? "ACTIVE"),
  };
}
