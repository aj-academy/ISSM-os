"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FacultyForm, StudentForm } from "@/components/people/people-forms";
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
  const base = kind === "students" ? "/academics/super-admin/students" : "/academics/super-admin/faculty";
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
    <div className="space-y-6">
      {!configured ? (
        <Card>
          <CardHeader>
            <CardTitle>Database is not configured</CardTitle>
            <CardDescription>
              {title} management is ready in code. Connect a development Supabase
              project and apply Phase 2–4 migrations before entering data. Accounts
              will not be invited until the service-role key is available.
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
            <CardTitle>{title}</CardTitle>
            <CardDescription>
              Search and pagination run on the server. Academic placement is not
              stored on these profiles.
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href={`${base}/import`}>Import {title.toLowerCase()}</Link>
            </Button>
            {configured ? (
              <Button
                onClick={() => {
                  setEditing(null);
                  setMode("create");
                }}
              >
                Add {kind === "students" ? "student" : "faculty"}
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            className="grid gap-3 sm:grid-cols-[1fr_180px_auto]"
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
              placeholder={
                kind === "students"
                  ? "Search register number, name, or email"
                  : "Search employee ID, name, or email"
              }
            />
            <select
              name="status"
              defaultValue={status}
              className="h-10 rounded-md border border-input bg-background px-3 text-sm"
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
            <Button type="submit" variant="secondary">
              Apply
            </Button>
          </form>

          {configured && rows.length === 0 && !loadError && !search && status === "ACTIVE" ? (
            <p className="text-sm text-muted-foreground">No {title.toLowerCase()} have been added yet.</p>
          ) : null}
          {configured && rows.length === 0 && !loadError && (search || status !== "ACTIVE") ? (
            <p className="text-sm text-muted-foreground">No records match this filter.</p>
          ) : null}

          {rows.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">{kind === "students" ? "Register no." : "Employee ID"}</th>
                    <th className="py-2 pr-3 font-medium">Name</th>
                    <th className="py-2 pr-3 font-medium">Official email</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={String(row.id)} className="border-b border-border/70">
                      <td className="py-3 pr-3">
                        {String(kind === "students" ? row.register_number : row.employee_id)}
                      </td>
                      <td className="py-3 pr-3">{String(row.full_name)}</td>
                      <td className="py-3 pr-3">{String(row.official_email)}</td>
                      <td className="py-3 pr-3">{String(row.status)}</td>
                      <td className="py-3">
                        <div className="flex flex-wrap gap-2">
                          <Button asChild size="sm" variant="outline">
                            <Link href={`${base}/${row.id}`}>View</Link>
                          </Button>
                          {kind === "students" ? (
                            <Button asChild size="sm" variant="outline">
                              <Link href={`${base}/${row.id}/academic`}>Academic</Link>
                            </Button>
                          ) : null}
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
            <CardTitle>{mode === "edit" ? `Edit ${kind === "students" ? "student" : "faculty"}` : `Create ${kind === "students" ? "student" : "faculty"}`}</CardTitle>
          </CardHeader>
          <CardContent>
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
          </CardContent>
        </Card>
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
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value={nextStatus} />
      <Button size="sm" variant="ghost" type="submit" disabled={pending}>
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
