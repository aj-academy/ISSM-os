"use client";

import { useActionState, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import {
  AcademicIconAction,
  AcademicIconActions,
} from "@/components/academic/academic-icon-action";
import {
  DataTablePagination,
  DataTableSearch,
  TableHeaderFilter,
} from "@/components/data-table";
import {
  academicFeedbackMessage,
  useAcademicToast,
} from "@/components/academic/academic-toast";
import {
  FacultyProfileActionModal,
  StudentAcademicActionModal,
  StudentProfileActionModal,
} from "@/components/academic/people-action-modals";
import {
  StudentEditDialog,
  type StudentEditorTab,
} from "@/components/academic/student-edit-workspace";
import { ConfirmSubmitButton } from "@/components/feedback/confirm-submit-button";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { FacultyForm, StudentForm } from "@/components/people/people-forms";
import { Button } from "@/components/ui/button";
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
  const [editInitialTab, setEditInitialTab] = useState<StudentEditorTab>("basic");
  const selectionScope = `${kind}|${page}|${search}|${status}`;
  const [selection, setSelection] = useState<{ scope: string; ids: string[] }>({
    scope: selectionScope,
    ids: [],
  });
  const selected = selection.scope === selectionScope ? selection.ids : [];
  const [confirmDelete, setConfirmDelete] = useState<Row | null>(null);
  const [viewId, setViewId] = useState<string | null>(null);
  const [academicId, setAcademicId] = useState<string | null>(null);
  const [createdStudent, setCreatedStudent] = useState<{
    id: string;
    name: string;
    registerNumber: string;
  } | null>(null);
  const [bulkPending, startBulk] = useTransition();
  const { ask, report } = useGuardedMutation();
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const base = kind === "students" ? "/academics/admin/students" : "/academics/admin/faculty";
  const title = kind === "students" ? "Students" : "Faculty";
  const statuses = kind === "students" ? STUDENT_STATUSES : FACULTY_STATUSES;
  const rowIds = useMemo(() => rows.map((row) => String(row.id)), [rows]);
  const allSelected = rowIds.length > 0 && rowIds.every((id) => selected.includes(id));

  function hrefFor(next: {
    page?: number;
    pageSize?: number;
    search?: string;
    status?: string;
  }) {
    const params = new URLSearchParams();
    params.set("page", String(next.page ?? page));
    params.set("pageSize", String(next.pageSize ?? pageSize));
    if ((next.search ?? search).trim()) {
      params.set("search", (next.search ?? search).trim());
    }
    const nextStatus = next.status ?? status;
    if (nextStatus !== "ACTIVE") {
      params.set("status", nextStatus);
    }
    return `${base}?${params.toString()}`;
  }

  function setSelectedIds(ids: string[]) {
    setSelection({ scope: selectionScope, ids });
  }

  function toggleAll(checked: boolean) {
    setSelectedIds(checked ? rowIds : []);
  }

  function toggleOne(id: string, checked: boolean) {
    setSelectedIds(checked ? [...new Set([...selected, id])] : selected.filter((item) => item !== id));
  }

  async function runBulkStatus(nextStatus: "ACTIVE" | "INACTIVE") {
    if (selected.length === 0 || bulkPending) return;
    const accepted = await ask("UPDATE", {
      title: nextStatus === "ACTIVE" ? "Activate selected records?" : "Deactivate selected records?",
      message: "Are you sure you want to update this information?",
      confirmLabel: "Update",
    });
    if (!accepted) return;
    const statusAction = kind === "students" ? setStudentStatusAction : setFacultyStatusAction;
    startBulk(async () => {
      let failed = 0;
      try {
        for (const id of selected) {
          const formData = new FormData();
          formData.set("id", id);
          formData.set("status", nextStatus);
          const result = await statusAction(formData);
          if (!result.ok) failed += 1;
        }
      } catch {
        report(null, { error: "Unable to update the selected records. Please try again." });
        return;
      }
      const partial = failed > 0 && failed < selected.length;
      report(
        {
          ok: failed === 0,
          message: failed
            ? `${failed} of ${selected.length} records could not be updated.`
            : "Changes saved successfully.",
        },
        { partial, error: "Unable to update the selected records. Please try again." },
      );
      setSelectedIds([]);
      router.refresh();
    });
  }

  function closeForm() {
    setMode("list");
    setEditing(null);
    setEditInitialTab("basic");
  }

  return (
    <div className="space-y-3">
      {!configured ? (
        <div className="rounded-md border border-[var(--issm-line)] bg-white p-4">
          <p className="font-semibold text-[var(--issm-ink)]">Database is not configured</p>
          <p className="mt-1 text-muted-foreground">
            Connect a development Supabase project before entering {title.toLowerCase()} data.
          </p>
        </div>
      ) : null}

      {configured && loadError ? (
        <div className="rounded-md border border-destructive/30 p-4">
          <p className="font-semibold text-destructive">Unable to load records</p>
          <p className="mt-1 text-muted-foreground">{loadError}</p>
        </div>
      ) : null}

      <div className="flex flex-wrap justify-end gap-2">
        <Button asChild size="compact" variant="outline">
          <Link href={`${base}/import`}>Bulk Upload</Link>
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

      {selected.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--issm-line)] bg-white px-3 py-2 text-[13px]">
          <p className="font-semibold text-[var(--issm-ink)]">{selected.length} selected</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="compact"
              variant="outline"
              disabled={bulkPending}
              onClick={() => runBulkStatus("ACTIVE")}
            >
              Activate
            </Button>
            <Button
              type="button"
              size="compact"
              variant="secondary"
              disabled={bulkPending}
              onClick={() => runBulkStatus("INACTIVE")}
            >
              Deactivate
            </Button>
            <Button type="button" size="compact" variant="ghost" onClick={() => setSelectedIds([])}>
              Clear
            </Button>
          </div>
        </div>
      ) : null}

      <div className="space-y-3">
        <DataTableSearch
          key={search}
          value={search}
          label={
            kind === "students"
              ? "Search students"
              : "Search faculty"
          }
          placeholder={
            kind === "students"
              ? "Register number, name, or email"
              : "Employee ID, name, or email"
          }
          onChange={(next) => router.push(hrefFor({ page: 1, search: next }))}
          className="max-w-lg"
        />

        {configured && rows.length === 0 && !loadError && !search && status === "ACTIVE" ? (
          <p className="py-6 text-muted-foreground">No {title.toLowerCase()} have been added yet.</p>
        ) : null}
        {configured && rows.length === 0 && !loadError && (search || status !== "ACTIVE") ? (
          <p className="py-6 text-muted-foreground">No records match this filter.</p>
        ) : null}

        {rows.length > 0 ? (
          <div className="issm-table-wrap scrollbar-hidden">
            <table>
              <thead>
                <tr>
                  <th className="w-[40px]">
                    <input
                      type="checkbox"
                      aria-label="Select all on this page"
                      checked={allSelected}
                      onChange={(event) => toggleAll(event.target.checked)}
                    />
                  </th>
                  <th className="w-[140px]">
                    {kind === "students" ? "Register no." : "Employee ID"}
                  </th>
                  <th>Name</th>
                  <th>Official email</th>
                  <th className="w-[110px]">
                    <TableHeaderFilter
                      label="Status"
                      value={status}
                      allValue="ACTIVE"
                      options={[
                        ...statuses.map((item) => ({
                          value: item,
                          label:
                            kind === "students"
                              ? STUDENT_STATUS_LABELS[item as StudentStatus]
                              : item === "ACTIVE"
                                ? "Active"
                                : "Inactive",
                        })),
                        { value: "ALL", label: "All statuses" },
                      ]}
                      onChange={(value) => router.push(hrefFor({ page: 1, status: value }))}
                    />
                  </th>
                  <th className="academic-col-actions w-[300px]">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const id = String(row.id);
                  return (
                    <tr key={id}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Select ${String(row.full_name)}`}
                          checked={selected.includes(id)}
                          onChange={(event) => toggleOne(id, event.target.checked)}
                        />
                      </td>
                      <td>{String(kind === "students" ? row.register_number : row.employee_id)}</td>
                      <td>{String(row.full_name)}</td>
                      <td className="max-w-[240px] truncate">{String(row.official_email)}</td>
                      <td>{String(row.status)}</td>
                      <td className="academic-col-actions">
                        <AcademicIconActions>
                          <AcademicIconAction
                            label={`View ${String(row.full_name)}`}
                            icon="view"
                            data-action="VIEW"
                            data-record-id={id}
                            onClick={() => setViewId(id)}
                          />
                          {kind === "students" ? (
                            <AcademicIconAction
                              label={`Academic record for ${String(row.full_name)}`}
                              icon="academic"
                              data-action="ACADEMIC"
                              data-record-id={id}
                              onClick={() => setAcademicId(id)}
                            />
                          ) : null}
                          <AcademicIconAction
                            label={`Edit ${String(row.full_name)}`}
                            icon="edit"
                            data-action="EDIT"
                            data-record-id={id}
                            onClick={() => {
                              setEditing(row);
                              setEditInitialTab("basic");
                              setMode("edit");
                            }}
                          />
                          {kind === "students" ? (
                            <AcademicIconAction
                              label={`Documents for ${String(row.full_name)}`}
                              icon="documents"
                              data-action="DOCUMENTS"
                              data-record-id={id}
                              onClick={() => {
                                setEditing(row);
                                setEditInitialTab("documents");
                                setMode("edit");
                              }}
                            />
                          ) : null}
                          {String(row.status) === "ACTIVE" ? (
                            <AcademicIconAction
                              label={`Delete ${String(row.full_name)}`}
                              icon="delete"
                              variant="ghost"
                              data-action="DELETE"
                              data-record-id={id}
                              onClick={() => setConfirmDelete(row)}
                            />
                          ) : (
                            <StatusButton kind={kind} id={id} current={String(row.status)} />
                          )}
                        </AcademicIconActions>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}

        <DataTablePagination
          page={page}
          totalPages={pageCount}
          total={total}
          pageSize={pageSize}
          getPageHref={(nextPage) => hrefFor({ page: nextPage })}
          getPageSizeHref={(size) => hrefFor({ page: 1, pageSize: size })}
        />
      </div>

      {mode !== "list" && kind === "students" && mode === "edit" && editing?.id ? (
        <StudentEditDialog
          key={`student-edit-${String(editing.id)}-${editInitialTab}`}
          studentId={String(editing.id)}
          initialName={String(editing.full_name ?? "")}
          initialTab={editInitialTab}
          onClose={closeForm}
          onSaved={() => router.refresh()}
        />
      ) : mode !== "list" ? (
        <PeopleFormDialog
          key={`${mode}-${editing?.id ?? "new"}`}
          kind={kind}
          editing={editing}
          onClose={closeForm}
          onSuccess={(result) => {
            closeForm();
            if (kind === "students" && result.id && !editing) {
              setCreatedStudent({
                id: result.id,
                name: String(result.name ?? "Student"),
                registerNumber: String(result.registerNumber ?? ""),
              });
            }
            router.refresh();
          }}
        />
      ) : null}

      {createdStudent ? (
        <AcademicDialog
          title="Student created"
          description="Invite the student to complete their own profile and documents after login."
          size="sm"
          onClose={() => setCreatedStudent(null)}
          footer={
            <>
              <Button type="button" size="compact" variant="outline" onClick={() => setCreatedStudent(null)}>
                Done
              </Button>
              <Button asChild size="compact" variant="outline">
                <Link href={`/academics/admin/documents?owner=STUDENT:${createdStudent.id}`}>
                  Review Documents
                </Link>
              </Button>
              <Button asChild size="compact">
                <Link href={`/academics/admin/students/${createdStudent.id}/academic`}>
                  Set Academic Placement
                </Link>
              </Button>
            </>
          }
        >
          <p className="text-[13px] text-[var(--issm-ink)]">
            {createdStudent.name}
            {createdStudent.registerNumber ? ` · ${createdStudent.registerNumber}` : ""}
          </p>
          <p className="mt-1 text-[12px] text-[var(--issm-muted)]">
            Preferred workflow: Admin creates / enrols the student → student logs in → completes
            contact details and uploads documents. Admin Add Student remains available for exceptions.
          </p>
        </AcademicDialog>
      ) : null}

      {confirmDelete ? (
        <AcademicDialog
          title={`Delete ${kind === "students" ? "student" : "faculty"}?`}
          description="This record will be deactivated and kept in history. It will no longer be available for active Academic operations."
          size="sm"
          onClose={() => setConfirmDelete(null)}
          footer={
            <>
              <Button type="button" size="compact" variant="outline" onClick={() => setConfirmDelete(null)}>
                Cancel
              </Button>
              <DeleteConfirmButton
                kind={kind}
                id={String(confirmDelete.id)}
                onDone={() => {
                  setConfirmDelete(null);
                  router.refresh();
                }}
              />
            </>
          }
        >
          <p className="text-[13px] text-[var(--issm-ink)]">
            {String(confirmDelete.full_name)} ·{" "}
            {String(
              kind === "students" ? confirmDelete.register_number : confirmDelete.employee_id,
            )}
          </p>
        </AcademicDialog>
      ) : null}

      {viewId && kind === "students" ? (
        <StudentProfileActionModal
          studentId={viewId}
          onClose={() => setViewId(null)}
          onOpenAcademicRecord={(id) => {
            setViewId(null);
            setAcademicId(id);
          }}
        />
      ) : null}
      {viewId && kind === "faculty" ? (
        <FacultyProfileActionModal facultyId={viewId} onClose={() => setViewId(null)} />
      ) : null}
      {academicId ? (
        <StudentAcademicActionModal
          studentId={academicId}
          onClose={() => setAcademicId(null)}
          onOpenProfile={(id) => {
            setAcademicId(null);
            setViewId(id);
          }}
        />
      ) : null}
    </div>
  );
}

function PeopleFormDialog({
  kind,
  editing,
  onClose,
  onSuccess,
}: {
  kind: Kind;
  editing: Row | null;
  onClose: () => void;
  onSuccess: (result: {
    id?: string;
    name?: string;
    registerNumber?: string;
  }) => void;
}) {
  const toast = useAcademicToast();
  const mode = editing ? "edit" : "create";
  const createAction = kind === "students" ? createStudentAction : createFacultyAction;
  const updateAction = kind === "students" ? updateStudentAction : updateFacultyAction;
  const action = mode === "edit" ? updateAction : createAction;
  const inFlightRef = useRef(false);
  const [result, formAction, pending] = useActionState(
    async (prev: PeopleActionResult | null, formData: FormData) => {
      if (inFlightRef.current) return prev;
      inFlightRef.current = true;
      try {
        const next = await action(formData);
        if (next.ok) {
          toast.success(
            kind === "students"
              ? mode === "edit"
                ? "Student updated successfully."
                : "Student added successfully."
              : mode === "edit"
                ? "Faculty updated successfully."
                : "Faculty added successfully.",
          );
          onSuccess({
            id: next.id,
            name: String(formData.get("fullName") ?? ""),
            registerNumber: String(formData.get("registerNumber") ?? ""),
          });
        } else {
          toast.error(
            academicFeedbackMessage(
              next.message,
              kind === "students"
                ? "Unable to save student. Please try again."
                : "Unable to save faculty. Please try again.",
            ),
          );
        }
        return next;
      } finally {
        inFlightRef.current = false;
      }
    },
    null,
  );

  return (
    <AcademicDialog
      title={
        mode === "edit"
          ? `Edit ${kind === "students" ? "student" : "faculty"}`
          : `Add ${kind === "students" ? "student" : "faculty"}`
      }
      size="workspace"
      onClose={onClose}
      footer={
        <>
          <Button type="button" size="compact" variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <ConfirmSubmitButton
            action={mode === "edit" ? "UPDATE" : "SAVE"}
            form="people-form"
            size="compact"
            pending={pending}
            loadingLabel={mode === "edit" ? "Saving..." : "Creating..."}
            recordLabel={
              editing
                ? String(editing.full_name ?? "")
                : undefined
            }
            confirmLabel={mode === "edit" ? "Save changes" : "Create"}
          >
            {mode === "edit" ? "Save changes" : "Create"}
          </ConfirmSubmitButton>
        </>
      }
    >
      <form data-issm-confirm="save" id="people-form" action={formAction} className="space-y-4">
        {editing?.id ? <input type="hidden" name="id" value={String(editing.id)} /> : null}
        {kind === "students" ? (
          <StudentForm defaults={studentDefaults(editing)} result={result} pending={pending} hideSubmit />
        ) : (
          <FacultyForm defaults={facultyDefaults(editing)} result={result} pending={pending} hideSubmit />
        )}
      </form>
    </AcademicDialog>
  );
}

function DeleteConfirmButton({
  kind,
  id,
  onDone,
}: {
  kind: Kind;
  id: string;
  onDone: () => void;
}) {
  const toast = useAcademicToast();
  const action = kind === "students" ? setStudentStatusAction : setFacultyStatusAction;
  const [result, formAction, pending] = useActionState(
    async (_prev: PeopleActionResult | null, formData: FormData) => {
      const next = await action(formData);
      if (next.ok) {
        toast.success(
          kind === "students"
            ? "Student deactivated successfully."
            : "Faculty deactivated successfully.",
        );
        onDone();
      } else {
        toast.error(
          academicFeedbackMessage(next.message, "Unable to deactivate. Please try again."),
        );
      }
      return next;
    },
    null,
  );

  return (
    <form action={formAction}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value="INACTIVE" />
      <Button
        type="submit"
        size="compact"
        disabled={pending}
        className="bg-[var(--issm-danger)] text-white hover:bg-[var(--issm-danger)]/90"
       loading={pending} loadingLabel="Working...">
        Delete
      </Button>
      {result && !result.ok ? <p className="mt-2 text-xs text-destructive">{result.message}</p> : null}
    </form>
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
  const toast = useAcademicToast();
  const nextStatus = current === "ACTIVE" ? "INACTIVE" : "ACTIVE";
  const action = kind === "students" ? setStudentStatusAction : setFacultyStatusAction;
  const [result, formAction, pending] = useActionState(
    async (_prev: PeopleActionResult | null, formData: FormData) => {
      const next = await action(formData);
      if (next.ok) {
        toast.success(
          kind === "students"
            ? nextStatus === "INACTIVE"
              ? "Student deactivated successfully."
              : "Student activated successfully."
            : nextStatus === "INACTIVE"
              ? "Faculty deactivated successfully."
              : "Faculty activated successfully.",
        );
      } else {
        toast.error(academicFeedbackMessage(next.message, "Unable to update status. Please try again."));
      }
      return next;
    },
    null,
  );

  const label = nextStatus === "INACTIVE" ? "Deactivate" : "Reactivate";

  return (
    <form data-issm-confirm="delete" action={formAction} className="inline">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value={nextStatus} />
      <AcademicIconAction
        type="submit"
        label={label}
        icon={nextStatus === "INACTIVE" ? "archive" : "restore"}
        variant="ghost"
        disabled={pending}
        data-record-id={id}
      />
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
