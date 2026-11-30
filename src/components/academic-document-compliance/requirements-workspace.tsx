"use client";
import { formatDisplayDate } from "@/lib/datetime/display-format";

import { useMemo, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AcademicIconAction,
  AcademicIconActions,
} from "@/components/academic/academic-icon-action";
import { AcademicConfirmDialog } from "@/components/academic/academic-confirm-dialog";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import {
  academicFeedbackMessage,
  useAcademicToast,
} from "@/components/academic/academic-toast";
import {
  DataTablePagination,
  DataTableSearch,
  DataTableShell,
  TableHeaderFilter,
} from "@/components/data-table";
import { Button } from "@/components/ui/button";
import {
  complianceRequirementsHref,
  type ComplianceRequirementsQuery,
} from "@/lib/academic/document-compliance-query";
import {
  deactivateAcademicDocumentRequirementAction,
  upsertAcademicDocumentRequirementAction,
} from "@/server/actions/academic-document-compliance";
import type { ComplianceHubPageData } from "@/server/services/academic-document-compliance/workspace";
import {
  ACADEMIC_COMPLIANCE_CATEGORY_LABELS,
  ACADEMIC_COMPLIANCE_REQUIREMENT_LEVEL_LABELS,
  ACADEMIC_COMPLIANCE_REQUIREMENT_LEVELS,
  ACADEMIC_COMPLIANCE_REQUIREMENT_STATUS_LABELS,
  ACADEMIC_COMPLIANCE_REQUIREMENT_STATUSES,
  ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_BYTES,
  type AcademicDocumentRequirement,
} from "@/types/academic-document-compliance";

function scopeLabel(row: AcademicDocumentRequirement) {
  const parts = [
    row.campusId ? "Campus" : null,
    row.programmeId ? "Programme" : null,
    row.academicYearId ? "Year" : null,
    row.batchId ? "Batch" : null,
    row.semesterId ? "Semester" : null,
    row.sectionId ? "Section" : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Institution-wide";
}

export function RequirementsWorkspace({
  data,
}: {
  data: Pick<
    ComplianceHubPageData,
    "listBasePath" | "requirements" | "options" | "canManageRequirements" | "loadError" | "persistence"
  >;
}) {
  const router = useRouter();
  const toast = useAcademicToast();
  const [pending, startTransition] = useTransition();
  const query = data.requirements.query;
  const pageCount = Math.max(1, Math.ceil(data.requirements.total / query.pageSize));
  const searchParams = useSearchParams();
  const composeRequested =
    searchParams.get("compose") === "1" && data.canManageRequirements;
  const [editorChoice, setEditor] = useState<
    AcademicDocumentRequirement | "new" | null | undefined
  >(undefined);
  const editor = editorChoice !== undefined ? editorChoice : composeRequested ? "new" : null;
  const [deactivateId, setDeactivateId] = useState<string | null>(null);

  const [programmeId, setProgrammeId] = useState("");
  const [academicYearId, setAcademicYearId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [semesterId, setSemesterId] = useState("");

  const batches = useMemo(
    () =>
      data.options.batches.filter((row) => {
        if (programmeId && row.programmeId !== programmeId) return false;
        if (academicYearId && row.academicYearId && row.academicYearId !== academicYearId) {
          return false;
        }
        return true;
      }),
    [data.options.batches, programmeId, academicYearId],
  );
  const semesters = useMemo(
    () => data.options.semesters.filter((row) => !programmeId || row.programmeId === programmeId),
    [data.options.semesters, programmeId],
  );
  const sections = useMemo(
    () =>
      data.options.sections.filter((row) => {
        if (batchId && row.batchId !== batchId) return false;
        if (semesterId && row.semesterId !== semesterId) return false;
        if (academicYearId && row.academicYearId && row.academicYearId !== academicYearId) {
          return false;
        }
        return true;
      }),
    [data.options.sections, batchId, semesterId, academicYearId],
  );

  function hrefFor(patch: Partial<ComplianceRequirementsQuery>) {
    return complianceRequirementsHref(data.listBasePath, query, patch);
  }

  function openCreate() {
    setProgrammeId("");
    setAcademicYearId("");
    setBatchId("");
    setSemesterId("");
    setEditor("new");
  }

  function openEdit(row: AcademicDocumentRequirement) {
    setProgrammeId(row.programmeId ?? "");
    setAcademicYearId(row.academicYearId ?? "");
    setBatchId(row.batchId ?? "");
    setSemesterId(row.semesterId ?? "");
    setEditor(row);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-[16px] font-semibold text-[var(--issm-ink)]">Request Document</h2>
          <p className="text-[13px] text-[var(--issm-muted)]">
            Ask students in an authorized programme or section to submit a document. Faculty personal
            files stay in their own documents area; compliance requests are issued to students.
          </p>
        </div>
        {data.canManageRequirements ? (
          <Button type="button" size="compact" onClick={openCreate} disabled={data.persistence !== "READY"}>
            Request Document
          </Button>
        ) : null}
      </div>

      <DataTableShell
        hasError={Boolean(data.loadError)}
        isEmpty={!data.loadError && data.requirements.items.length === 0}
        error={
          data.loadError ? (
            <div className="rounded-md border border-destructive/30 bg-white px-3 py-3">
              <p className="text-[13px] font-semibold text-destructive">Unable to load requirements</p>
              <p className="mt-1 text-[13px] text-muted-foreground">{data.loadError}</p>
            </div>
          ) : null
        }
        empty={
          <p className="py-6 text-[13px] text-muted-foreground" data-empty-state="requirements">
            No document requirements yet.
          </p>
        }
        toolbar={
          <DataTableSearch
            key={query.q}
            value={query.q}
            label="Search requirements"
            placeholder="Title or description"
            loading={pending}
            className="max-w-md"
            onChange={(next) => router.push(hrefFor({ q: next, page: 1 }))}
          />
        }
        footer={
          <DataTablePagination
            page={query.page}
            totalPages={pageCount}
            total={data.requirements.total}
            pageSize={query.pageSize}
            pending={pending}
            getPageHref={(nextPage) => hrefFor({ page: nextPage })}
            getPageSizeHref={(size) => hrefFor({ page: 1, pageSize: size })}
          />
        }
      >
        <div className="academic-table-wrap issm-table-scroll rounded-md border border-[var(--issm-line)] bg-white">
          <table className="academic-table w-full min-w-[860px] text-left text-[13px]">
            <thead>
              <tr className="border-b border-[var(--issm-line)] bg-white">
                <th className="px-3 py-2 font-semibold">Title</th>
                <th className="px-3 py-2 font-semibold">
                  <TableHeaderFilter
                    label="Category"
                    value={query.category}
                    options={data.options.categories}
                    onChange={(value) =>
                      router.push(
                        hrefFor({
                          category: value as ComplianceRequirementsQuery["category"],
                          page: 1,
                        }),
                      )
                    }
                  />
                </th>
                <th className="px-3 py-2 font-semibold">
                  <TableHeaderFilter
                    label="Level"
                    value={query.level}
                    options={ACADEMIC_COMPLIANCE_REQUIREMENT_LEVELS.map((value) => ({
                      value,
                      label: ACADEMIC_COMPLIANCE_REQUIREMENT_LEVEL_LABELS[value],
                    }))}
                    onChange={(value) =>
                      router.push(
                        hrefFor({
                          level: value as ComplianceRequirementsQuery["level"],
                          page: 1,
                        }),
                      )
                    }
                  />
                </th>
                <th className="px-3 py-2 font-semibold">Scope</th>
                <th className="px-3 py-2 font-semibold">Due</th>
                <th className="px-3 py-2 font-semibold">
                  <TableHeaderFilter
                    label="Status"
                    value={query.status}
                    options={ACADEMIC_COMPLIANCE_REQUIREMENT_STATUSES.map((value) => ({
                      value,
                      label: ACADEMIC_COMPLIANCE_REQUIREMENT_STATUS_LABELS[value],
                    }))}
                    onChange={(value) =>
                      router.push(
                        hrefFor({
                          status: value as ComplianceRequirementsQuery["status"],
                          page: 1,
                        }),
                      )
                    }
                  />
                </th>
                <th className="px-3 py-2 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.requirements.items.map((row) => (
                <tr key={row.id} className="border-b border-[var(--issm-line)]">
                  <td className="px-3 py-2">{row.title}</td>
                  <td className="px-3 py-2">{ACADEMIC_COMPLIANCE_CATEGORY_LABELS[row.category]}</td>
                  <td className="px-3 py-2">
                    {ACADEMIC_COMPLIANCE_REQUIREMENT_LEVEL_LABELS[row.requirementLevel]}
                  </td>
                  <td className="px-3 py-2">{scopeLabel(row)}</td>
                  <td className="px-3 py-2">
                    {row.dueAt ? formatDisplayDate(row.dueAt) : "—"}
                  </td>
                  <td className="px-3 py-2">
                    {ACADEMIC_COMPLIANCE_REQUIREMENT_STATUS_LABELS[row.status]}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <AcademicIconActions>
                      <AcademicIconAction
                        label={`Edit ${row.title}`}
                        icon="edit"
                        disabled={!data.canManageRequirements || pending}
                        onClick={() => openEdit(row)}
                      />
                      {row.status === "ACTIVE" ? (
                        <AcademicIconAction
                          label={`Deactivate ${row.title}`}
                          icon="archive"
                          disabled={!data.canManageRequirements || pending}
                          onClick={() => setDeactivateId(row.id)}
                        />
                      ) : null}
                    </AcademicIconActions>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </DataTableShell>

      {editor ? (
        <AcademicsLargeModal
          title={editor === "new" ? "Request Document" : "Edit requirement"}
          subtitle="Target by campus / programme / year / batch / semester / section (blank = any)."
          onClose={() => setEditor(null)}
          footer={
            <>
              <Button type="button" size="compact" variant="outline" onClick={() => setEditor(null)}>
                Cancel
              </Button>
              <Button type="submit" size="compact" form="requirement-form" disabled={pending} loading={pending} loadingLabel="Saving…">
                Save requirement
              </Button>
            </>
          }
        >
          <form data-issm-confirm="save"
            id="requirement-form"
            className="grid gap-2 text-[13px] sm:grid-cols-2"
            onSubmit={(event) => {
              event.preventDefault();
              const formData = new FormData(event.currentTarget);
              startTransition(async () => {
                const result = await upsertAcademicDocumentRequirementAction(formData);
                if (result.ok) {
                  toast.success("Requirement saved.");
                  setEditor(null);
                  router.refresh();
                } else {
                  toast.error(academicFeedbackMessage(result.message, "Unable to save requirement."));
                }
              });
            }}
          >
            {editor !== "new" ? <input type="hidden" name="id" value={editor.id} /> : null}
            <label className="grid gap-1 sm:col-span-2">
              <span>Title</span>
              <input
                name="title"
                required
                maxLength={200}
                defaultValue={editor === "new" ? "" : editor.title}
                className="rounded border px-2 py-1"
              />
            </label>
            <label className="grid gap-1 sm:col-span-2">
              <span>Description</span>
              <textarea
                name="description"
                maxLength={2000}
                defaultValue={editor === "new" ? "" : editor.description ?? ""}
                className="min-h-[72px] rounded border px-2 py-1"
              />
            </label>
            <label className="grid gap-1">
              <span>Category</span>
              <select
                name="category"
                required
                defaultValue={editor === "new" ? data.options.categories[0]?.value : editor.category}
                className="rounded border px-2 py-1"
              >
                {data.options.categories.map((category) => (
                  <option key={category.value} value={category.value}>
                    {category.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1">
              <span>Level</span>
              <select
                name="requirementLevel"
                required
                defaultValue={editor === "new" ? "REQUIRED" : editor.requirementLevel}
                className="rounded border px-2 py-1"
              >
                {ACADEMIC_COMPLIANCE_REQUIREMENT_LEVELS.map((level) => (
                  <option key={level} value={level}>
                    {ACADEMIC_COMPLIANCE_REQUIREMENT_LEVEL_LABELS[level]}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1">
              <span>Campus</span>
              <select name="campusId" defaultValue={editor === "new" ? "" : editor.campusId ?? ""} className="rounded border px-2 py-1">
                <option value="">Any campus</option>
                {data.options.campuses.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1">
              <span>Programme</span>
              <select
                name="programmeId"
                value={programmeId}
                onChange={(event) => {
                  setProgrammeId(event.target.value);
                  setBatchId("");
                  setSemesterId("");
                }}
                className="rounded border px-2 py-1"
              >
                <option value="">Any programme</option>
                {data.options.programmes.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1">
              <span>Academic year</span>
              <select
                name="academicYearId"
                value={academicYearId}
                onChange={(event) => {
                  setAcademicYearId(event.target.value);
                  setBatchId("");
                }}
                className="rounded border px-2 py-1"
              >
                <option value="">Any year</option>
                {data.options.academicYears.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1">
              <span>Batch</span>
              <select
                name="batchId"
                value={batchId}
                onChange={(event) => {
                  setBatchId(event.target.value);
                }}
                className="rounded border px-2 py-1"
              >
                <option value="">Any batch</option>
                {batches.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1">
              <span>Semester</span>
              <select
                name="semesterId"
                value={semesterId}
                onChange={(event) => setSemesterId(event.target.value)}
                className="rounded border px-2 py-1"
              >
                <option value="">Any semester</option>
                {semesters.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1">
              <span>Section</span>
              <select
                name="sectionId"
                defaultValue={editor === "new" ? "" : editor.sectionId ?? ""}
                className="rounded border px-2 py-1"
              >
                <option value="">Any section</option>
                {sections.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1">
              <span>Due date</span>
              <input
                type="datetime-local"
                name="dueAt"
                defaultValue={
                  editor !== "new" && editor.dueAt
                    ? new Date(editor.dueAt).toISOString().slice(0, 16)
                    : ""
                }
                className="rounded border px-2 py-1"
              />
            </label>
            <label className="grid gap-1">
              <span>Display order</span>
              <input
                type="number"
                name="displayOrder"
                min={0}
                defaultValue={editor === "new" ? 100 : editor.displayOrder}
                className="rounded border px-2 py-1"
              />
            </label>
            <input type="hidden" name="maxFileSizeBytes" value={ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_BYTES} />
            <input
              type="hidden"
              name="allowedMimeTypes"
              value="application/pdf,image/jpeg,image/png"
            />
          </form>
        </AcademicsLargeModal>
      ) : null}

      {deactivateId ? (
        <AcademicConfirmDialog
          title="Deactivate requirement?"
          message="Students will stop seeing this as a new obligation. Existing submissions remain for history."
          confirmLabel="Deactivate"
          destructive
          pending={pending}
          onClose={() => setDeactivateId(null)}
          onConfirm={() => {
            startTransition(async () => {
              const result = await deactivateAcademicDocumentRequirementAction(deactivateId);
              setDeactivateId(null);
              if (result.ok) {
                toast.success("Requirement deactivated.");
                router.refresh();
              } else {
                toast.error(academicFeedbackMessage(result.message, "Unable to deactivate."));
              }
            });
          }}
        />
      ) : null}
    </div>
  );
}
