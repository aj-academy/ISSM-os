"use client";
import { formatDisplayDate } from "@/lib/datetime/display-format";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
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
import { TableHeaderFilter } from "@/components/data-table";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn, IssmDataTableSortState } from "@/lib/datatable/initialize-datatable";
import { Button } from "@/components/ui/button";
import {
  SoftDeskPageCache,
  buildSoftDeskPageKey,
  softReplaceUrl,
} from "@/lib/academics/soft-desk-page-cache";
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
  if (row.studentProfileId) return "Individual student";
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
  deskAuthKey = "session",
}: {
  data: Pick<
    ComplianceHubPageData,
    "listBasePath" | "requirements" | "options" | "canManageRequirements" | "loadError" | "persistence"
  >;
  deskAuthKey?: string;
}) {
  const router = useRouter();
  const toast = useAcademicToast();
  const [pending, startTransition] = useTransition();
  const query = data.requirements.query;
  const [liveRows, setLiveRows] = useState(data.requirements.items);
  const [liveTotal, setLiveTotal] = useState(data.requirements.total);
  const [liveQuery, setLiveQuery] = useState(query);
  const [jsonPending, setJsonPending] = useState(false);
  const searchParams = useSearchParams();
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pageCacheRef = useRef(
    new SoftDeskPageCache<AcademicDocumentRequirement>({ ttlMs: 120_000, maxEntries: 32 }),
  );
  const hydratedSnapRef = useRef<unknown>(null);
  useEffect(() => {
    const cache = pageCacheRef.current;
    return () => {
      cache.dispose();
    };
  }, []);
  const abortRef = useRef<AbortController | null>(null);
  const fetchGenRef = useRef(0);
  const [serverSnap, setServerSnap] = useState({
    items: data.requirements.items,
    total: data.requirements.total,
    query,
  });
  if (
    data.requirements.items !== serverSnap.items ||
    data.requirements.total !== serverSnap.total ||
    query !== serverSnap.query
  ) {
    setServerSnap({ items: data.requirements.items, total: data.requirements.total, query });
    setLiveRows(data.requirements.items);
    setLiveTotal(data.requirements.total);
    setLiveQuery(query);
  }
  useEffect(() => {
    const cache = pageCacheRef.current;
    cache.bindAuthKey(deskAuthKey);
    if (hydratedSnapRef.current !== null && hydratedSnapRef.current !== serverSnap) {
      cache.clear();
    }
    hydratedSnapRef.current = serverSnap;
    const q = serverSnap.query;
    const key = buildSoftDeskPageKey(
      { authKey: deskAuthKey, resource: "academics-docs-requirements" },
      {
        page: q.page,
        pageSize: q.pageSize,
        q: q.q,
        category: q.category,
        level: q.level,
        status: q.status,
        campusId: q.campusId,
        programmeId: q.programmeId,
        academicYearId: q.academicYearId,
      },
    );
    cache.set(key, {
      rows: serverSnap.items,
      total: serverSnap.total,
      totalExact: true,
    });
  }, [deskAuthKey, serverSnap]);

  const role = data.listBasePath.includes("/coordinator")
    ? ("FACULTY_COORDINATOR" as const)
    : ("ACADEMIC_ADMIN" as const);

  function cacheAuth() {
    return { authKey: deskAuthKey, resource: "academics-docs-requirements" };
  }

  function queryCacheKey(q: ComplianceRequirementsQuery) {
    return {
      page: q.page,
      pageSize: q.pageSize,
      q: q.q,
      category: q.category,
      level: q.level,
      status: q.status,
      campusId: q.campusId,
      programmeId: q.programmeId,
      academicYearId: q.academicYearId,
    };
  }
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
    return complianceRequirementsHref(data.listBasePath, liveQuery, patch);
  }

  async function fetchRequirementsPage(next: ComplianceRequirementsQuery, signal?: AbortSignal) {
    const res = await fetch("/api/academics/documents/requirements/page", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role, ...next }),
      signal,
      cache: "no-store",
    });
    const json = (await res.json()) as {
      ok?: boolean;
      message?: string;
      rows?: AcademicDocumentRequirement[];
      total?: number;
    };
    if (!res.ok || json.ok === false) {
      throw new Error(json.message || "Requirements could not be loaded.");
    }
    return { rows: json.rows ?? [], total: Number(json.total ?? 0), totalExact: true as const };
  }

  async function loadRequirementsJson(patch: Partial<ComplianceRequirementsQuery>) {
    const next: ComplianceRequirementsQuery = { ...liveQuery, ...patch };
    softReplaceUrl(complianceRequirementsHref(data.listBasePath, liveQuery, patch));

    const key = buildSoftDeskPageKey(cacheAuth(), queryCacheKey(next));
    const cached = pageCacheRef.current.get(key);
    if (cached) {
      setLiveRows(cached.rows);
      setLiveTotal(cached.total);
      setLiveQuery(next);
      void pageCacheRef.current.load(
        buildSoftDeskPageKey(cacheAuth(), queryCacheKey({ ...next, page: next.page + 1 })),
        async () => fetchRequirementsPage({ ...next, page: next.page + 1 }),
      );
      return;
    }

    abortRef.current?.abort();
    const abort = new AbortController();
    abortRef.current = abort;
    const gen = ++fetchGenRef.current;
    setJsonPending(true);
    try {
      const entry = await pageCacheRef.current.load(key, async () =>
        fetchRequirementsPage(next, abort.signal),
      );
      if (gen !== fetchGenRef.current || abort.signal.aborted || !entry) return;
      setLiveRows(entry.rows);
      setLiveTotal(entry.total);
      setLiveQuery(next);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (gen !== fetchGenRef.current) return;
      startTransition(() => router.push(hrefFor(patch)));
    } finally {
      if (gen === fetchGenRef.current) setJsonPending(false);
    }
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

  const columns = useMemo<IssmDataTableColumn<AcademicDocumentRequirement>[]>(
    () => [
      { key: "title", label: "Title", getValue: (row) => row.title },
      {
        key: "category",
        label: "Category",
        getValue: (row) => ACADEMIC_COMPLIANCE_CATEGORY_LABELS[row.category],
      },
      {
        key: "level",
        label: "Level",
        getValue: (row) => ACADEMIC_COMPLIANCE_REQUIREMENT_LEVEL_LABELS[row.requirementLevel],
      },
      { key: "scope", label: "Scope", getValue: (row) => scopeLabel(row) },
      {
        key: "due",
        label: "Due",
        getValue: (row) => (row.dueAt ? formatDisplayDate(row.dueAt) : ""),
      },
      {
        key: "status",
        label: "Status",
        getValue: (row) => ACADEMIC_COMPLIANCE_REQUIREMENT_STATUS_LABELS[row.status],
      },
      { key: "actions", label: "Actions", sortable: false, getValue: () => "" },
    ],
    [],
  );

  useEffect(() => {
    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
  }, []);

  function onServerQueryChange(next: {
    page: number;
    pageSize: number;
    search: string;
    sort: IssmDataTableSortState;
  }) {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    const searchChanged = next.search !== liveQuery.q;
    if (searchChanged) {
      searchTimer.current = setTimeout(() => {
        void loadRequirementsJson({ q: next.search, page: 1, pageSize: next.pageSize });
      }, 300);
      return;
    }
    void loadRequirementsJson({
      page: next.page,
      pageSize: next.pageSize,
      q: next.search,
    });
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

      {data.loadError ? (
        <div className="rounded-md border border-destructive/30 bg-white px-3 py-3">
          <p className="text-[13px] font-semibold text-destructive">Unable to load requirements</p>
          <p className="mt-1 text-[13px] text-muted-foreground">{data.loadError}</p>
        </div>
      ) : (
        <IssmDataTable
          tableId="academic-compliance-requirements"
          className="lead-desk-datatable"
          mode="server"
          columnSort={false}
          preserveDataOnLoading
          rows={liveRows}
          columns={columns}
          getRowKey={(row) => row.id}
          serverTotal={liveTotal}
          serverPage={liveQuery.page}
          serverPageSize={liveQuery.pageSize}
          serverSearch={liveQuery.q}
          onServerQueryChange={onServerQueryChange}
          loading={jsonPending || pending}
          hasActiveSearch={Boolean(liveQuery.q.trim())}
          searchPlaceholder="Title or description"
          emptyMessage="No document requirements yet."
          noMatchMessage="No requirements match this search or filter."
          tableClassName="min-w-[860px]"
          toolbarEnd={
            <>
              <TableHeaderFilter
                label="Category"
                value={liveQuery.category}
                options={data.options.categories}
                onChange={(value) => {
                  void loadRequirementsJson({
                    category: value as ComplianceRequirementsQuery["category"],
                    page: 1,
                  });
                }}
              />
              <TableHeaderFilter
                label="Level"
                value={liveQuery.level}
                options={ACADEMIC_COMPLIANCE_REQUIREMENT_LEVELS.map((value) => ({
                  value,
                  label: ACADEMIC_COMPLIANCE_REQUIREMENT_LEVEL_LABELS[value],
                }))}
                onChange={(value) => {
                  void loadRequirementsJson({
                    level: value as ComplianceRequirementsQuery["level"],
                    page: 1,
                  });
                }}
              />
              <TableHeaderFilter
                label="Status"
                value={liveQuery.status}
                options={ACADEMIC_COMPLIANCE_REQUIREMENT_STATUSES.map((value) => ({
                  value,
                  label: ACADEMIC_COMPLIANCE_REQUIREMENT_STATUS_LABELS[value],
                }))}
                onChange={(value) => {
                  void loadRequirementsJson({
                    status: value as ComplianceRequirementsQuery["status"],
                    page: 1,
                  });
                }}
              />
            </>
          }
          renderRow={(row) => (
            <>
              <td>{row.title}</td>
              <td>{ACADEMIC_COMPLIANCE_CATEGORY_LABELS[row.category]}</td>
              <td>{ACADEMIC_COMPLIANCE_REQUIREMENT_LEVEL_LABELS[row.requirementLevel]}</td>
              <td>{scopeLabel(row)}</td>
              <td>{row.dueAt ? formatDisplayDate(row.dueAt) : "—"}</td>
              <td>{ACADEMIC_COMPLIANCE_REQUIREMENT_STATUS_LABELS[row.status]}</td>
              <td className="academic-col-actions text-right">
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
            </>
          )}
        />
      )}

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
