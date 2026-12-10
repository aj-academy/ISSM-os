"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { FileSpreadsheet, ListChecks } from "lucide-react";
import { AcademicAssessmentForm } from "@/components/academic-assessments/academic-assessment-form";
import { AssessmentFilters } from "@/components/academic-assessments/assessment-filters";
import { AssessmentTableRowActions } from "@/components/academic-assessments/assessment-table-actions";
import {
  AdmissionsEmptyState,
  AdmissionsSectionCard,
  AdmissionsStatCard,
  AdmissionsStatusBadge,
  AdmissionsTabs,
  type AdmissionsStatusTone,
} from "@/components/admissions/ui";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  filterAssessmentsByOpsView,
  parseAssessmentOpsView,
  type AssessmentOpsView,
} from "@/lib/academic/assessment-calendar";
import type { FacultyAssessmentAssignment } from "@/lib/academic/assessment-faculty";
import type { AssessmentScopeOptions } from "@/lib/academic/assessment-form";
import { assessmentReportsPath } from "@/lib/academic/assessment-reports";
import type {
  AssessmentFormSubmitHandler,
  AssessmentListResult,
} from "@/lib/academic/assessment-service-contract";
import {
  assessmentActionHref,
  assessmentRowActions,
  assessmentStatusLabel,
  assessmentStudentVisibilityLabel,
  assessmentTypeLabel,
  formatAssessmentMaximumMarks,
  type AssessmentListFilters,
  type AssessmentListItem,
  type AssessmentWorkspaceRole,
} from "@/lib/academic/assessment-ui";
import {
  SoftDeskPageCache,
  buildSoftDeskPageKey,
} from "@/lib/academics/soft-desk-page-cache";
import { ISSM_DATA_TABLE_PAGE_SIZES, type IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import { formatInstantInTimeZone } from "@/lib/placement/institution-datetime";
import {
  submitAcademicAssessmentFormAction,
  submitFacultyAssessmentFormAction,
} from "@/server/actions/academic-assessments";
import type { AcademicAssessmentStatus } from "@/types/academic-assessments";

const FACULTY_FILTER_FIELDS = ["subjectId", "sectionId"] as const;

type CreationMethod = "NATIVE" | "FILE_FORM";

function statusTone(status: AcademicAssessmentStatus): AdmissionsStatusTone {
  switch (status) {
    case "SCHEDULED":
      return "info";
    case "COMPLETED":
      return "success";
    case "CANCELLED":
      return "danger";
    default:
      return "neutral";
  }
}

function marksStatusLabel(status: AssessmentListItem["marksStatus"]): string {
  switch (status) {
    case "DRAFT":
      return "Draft";
    case "SUBMITTED":
      return "Submitted";
    case "LOCKED":
      return "Locked";
    default:
      return "Not started";
  }
}

function marksStatusTone(status: AssessmentListItem["marksStatus"]): AdmissionsStatusTone {
  switch (status) {
    case "LOCKED":
      return "success";
    case "SUBMITTED":
      return "info";
    case "DRAFT":
      return "warning";
    default:
      return "neutral";
  }
}

function marksBasePath(role: AssessmentWorkspaceRole): string {
  if (role === "ACADEMIC_ADMIN") return "/academics/admin/marks";
  if (role === "FACULTY_COORDINATOR") return "/academics/coordinator/marks";
  return "/academics/faculty/marks";
}

function classLabel(item: AssessmentListItem): string {
  return `${item.programmeLabel} · ${item.batchLabel} · ${item.semesterLabel} · Section ${item.sectionLabel}`;
}

export function AcademicAssessmentCenterWorkspace({
  role,
  basePath,
  filters,
  filterError,
  list,
  scopeOptions,
  timeZone,
  canCreate,
  facultyAssignments,
  ops: opsProp = "all",
  nowIso,
  deskAuthKey = "session",
}: {
  role: AssessmentWorkspaceRole;
  basePath: string;
  filters: AssessmentListFilters;
  filterError: string | null;
  list: AssessmentListResult;
  scopeOptions: AssessmentScopeOptions;
  timeZone: string | null;
  canCreate: boolean;
  facultyAssignments?: readonly FacultyAssessmentAssignment[];
  ops?: AssessmentOpsView | string;
  nowIso: string;
  deskAuthKey?: string;
}) {
  const [query, setQuery] = useState("");
  const [liveList, setLiveList] = useState(list);
  const [liveFilters, setLiveFilters] = useState(filters);
  const [liveFilterError, setLiveFilterError] = useState(filterError);
  const [softPending, setSoftPending] = useState(false);
  type CachedAssessmentPage = {
    list: AssessmentListResult;
    filters: AssessmentListFilters;
    filterError: string | null;
  };
  const pageCacheRef = useRef(new SoftDeskPageCache<CachedAssessmentPage>({ ttlMs: 120_000, maxEntries: 32 }));
  const hydratedSnapRef = useRef<unknown>(null);
  useEffect(() => {
    const cache = pageCacheRef.current;
    return () => {
      cache.dispose();
    };
  }, []);
  const abortRef = useRef<AbortController | null>(null);
  const fetchGenRef = useRef(0);
  const [serverSnap, setServerSnap] = useState({ list, filters, filterError });
  const serverPropsChanged =
    list !== serverSnap.list ||
    filters !== serverSnap.filters ||
    filterError !== serverSnap.filterError;
  if (serverPropsChanged) {
    setServerSnap({ list, filters, filterError });
    setLiveList(list);
    setLiveFilters(filters);
    setLiveFilterError(filterError);
  }
  useEffect(() => {
    const cache = pageCacheRef.current;
    cache.bindAuthKey(deskAuthKey);
    if (hydratedSnapRef.current !== null && hydratedSnapRef.current !== serverSnap) {
      cache.clear();
    }
    hydratedSnapRef.current = serverSnap;
    const key = buildSoftDeskPageKey(
      { authKey: deskAuthKey, resource: `academics-assessments-${role.toLowerCase()}` },
      serverSnap.filters as unknown as Record<string, string | number | boolean | null | undefined>,
    );
    cache.set(key, {
      rows: [
        {
          list: serverSnap.list,
          filters: serverSnap.filters,
          filterError: serverSnap.filterError,
        },
      ],
      total: serverSnap.list.total,
      totalExact: true,
    });
  }, [deskAuthKey, role, serverSnap]);
  const ops = parseAssessmentOpsView(opsProp);
  const baseItems = useMemo(
    () =>
      ops === "all"
        ? liveList.items
        : filterAssessmentsByOpsView(liveList.items, ops, nowIso, timeZone),
    [liveList.items, nowIso, ops, timeZone],
  );

  const filteredLibrary = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return baseItems;
    return baseItems.filter((item) =>
      `${item.title} ${item.subjectLabel} ${item.programmeLabel} ${item.batchLabel} ${item.semesterLabel} ${item.sectionLabel} ${item.status} ${assessmentTypeLabel(item.assessmentType)}`
        .toLowerCase()
        .includes(needle),
    );
  }, [baseItems, query]);

  async function softApplyFilters(next: AssessmentListFilters) {
    const key = buildSoftDeskPageKey(
      { authKey: deskAuthKey, resource: `academics-assessments-${role.toLowerCase()}` },
      next as unknown as Record<string, string | number | boolean | null | undefined>,
    );
    const cached = pageCacheRef.current.get(key);
    if (cached && cached.rows[0]) {
      setLiveFilters(cached.rows[0].filters);
      setLiveFilterError(cached.rows[0].filterError);
      setLiveList(cached.rows[0].list);
      return;
    }
    abortRef.current?.abort();
    const abort = new AbortController();
    abortRef.current = abort;
    const gen = ++fetchGenRef.current;
    setSoftPending(true);
    try {
      const entry = await pageCacheRef.current.load(key, async () => {
        const res = await fetch("/api/academics/assessments/page", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ role, ...next }),
          signal: abort.signal,
          cache: "no-store",
        });
        const json = (await res.json()) as {
          ok?: boolean;
          message?: string;
          rows?: AssessmentListItem[];
          total?: number;
          summary?: AssessmentListResult["summary"];
          filters?: AssessmentListFilters;
          filterError?: string | null;
        };
        if (!res.ok || json.ok === false) {
          throw new Error(json.message || "Assessments could not be loaded.");
        }
        const resolvedRows = json.rows ?? [];
        const resolvedTotal = Number(json.total ?? 0);
        const resolvedList: AssessmentListResult = {
          ...liveList,
          items: resolvedRows,
          total: resolvedTotal,
          summary: json.summary ?? liveList.summary,
          page: next.page,
          pageCount: Math.max(1, Math.ceil(resolvedTotal / Math.max(1, resolvedRows.length || 25))),
        };
        return {
          rows: [
            {
              list: resolvedList,
              filters: json.filters ?? next,
              filterError: json.filterError ?? null,
            },
          ],
          total: resolvedTotal,
          totalExact: true,
        };
      });
      if (gen !== fetchGenRef.current || abort.signal.aborted || !entry?.rows[0]) return;
      setLiveFilters(entry.rows[0].filters);
      setLiveFilterError(entry.rows[0].filterError);
      setLiveList(entry.rows[0].list);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (gen !== fetchGenRef.current) return;
      setLiveFilterError("Assessments could not be loaded.");
    } finally {
      if (gen === fetchGenRef.current) setSoftPending(false);
    }
  }

  const scheduledRows = useMemo(
    () => liveList.items.filter((item) => item.status === "SCHEDULED"),
    [liveList.items],
  );
  const completedRows = useMemo(
    () => liveList.items.filter((item) => item.status === "COMPLETED"),
    [liveList.items],
  );
  const publishedCount = useMemo(
    () => completedRows.filter((item) => Boolean(item.resultsPublishedAt)).length,
    [completedRows],
  );

  const libraryColumns = useMemo<IssmDataTableColumn<AssessmentListItem>[]>(
    () => [
      {
        key: "assessment",
        label: "Assessment",
        getValue: (item) => `${item.title} ${assessmentTypeLabel(item.assessmentType)}`,
      },
      { key: "subject", label: "Subject", getValue: (item) => item.subjectLabel },
      { key: "class", label: "Class / Section", getValue: (item) => classLabel(item) },
      {
        key: "schedule",
        label: "Schedule",
        getValue: (item) => formatInstantInTimeZone(item.startsAt, timeZone),
      },
      {
        key: "max",
        label: "Max",
        getValue: (item) => formatAssessmentMaximumMarks(item.maximumMarks),
      },
      {
        key: "status",
        label: "Status",
        getValue: (item) => assessmentStatusLabel(item.status),
      },
      { key: "actions", label: "Actions", sortable: false, getValue: () => "" },
    ],
    [timeZone],
  );

  const scheduledColumns = useMemo<IssmDataTableColumn<AssessmentListItem>[]>(
    () => [
      {
        key: "assessment",
        label: "Assessment",
        getValue: (item) => `${item.title} ${assessmentTypeLabel(item.assessmentType)}`,
      },
      { key: "subject", label: "Subject", getValue: (item) => item.subjectLabel },
      { key: "class", label: "Class / Section", getValue: (item) => classLabel(item) },
      {
        key: "schedule",
        label: "Start",
        getValue: (item) => formatInstantInTimeZone(item.startsAt, timeZone),
      },
      {
        key: "visibility",
        label: "Visibility",
        getValue: (item) => assessmentStudentVisibilityLabel(item),
      },
      {
        key: "status",
        label: "Status",
        getValue: (item) => assessmentStatusLabel(item.status),
      },
      { key: "actions", label: "Actions", sortable: false, getValue: () => "" },
    ],
    [timeZone],
  );

  const resultsColumns = useMemo<IssmDataTableColumn<AssessmentListItem>[]>(
    () => [
      {
        key: "assessment",
        label: "Assessment",
        getValue: (item) => `${item.title} ${assessmentTypeLabel(item.assessmentType)}`,
      },
      { key: "subject", label: "Subject", getValue: (item) => item.subjectLabel },
      { key: "class", label: "Class / Section", getValue: (item) => classLabel(item) },
      {
        key: "max",
        label: "Max Marks",
        getValue: (item) => formatAssessmentMaximumMarks(item.maximumMarks),
      },
      {
        key: "marksStatus",
        label: "Marks Status",
        getValue: (item) => marksStatusLabel(item.marksStatus),
      },
      {
        key: "resultStatus",
        label: "Result",
        getValue: (item) => (item.resultsPublishedAt ? "Published" : "Unpublished"),
      },
      { key: "actions", label: "Actions", sortable: false, getValue: () => "" },
    ],
    [],
  );

  const createHandler: AssessmentFormSubmitHandler =
    role === "FACULTY"
      ? submitFacultyAssessmentFormAction
      : submitAcademicAssessmentFormAction;

  const marksHref = marksBasePath(role);
  const reportsHref = assessmentReportsPath(role);

  return (
    <AdmissionsTabs
      syncToUrl
      defaultTabId={ops !== "all" ? "library" : "overview"}
      tabs={[
        {
          id: "overview",
          label: "Overview",
          content: (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <AdmissionsStatCard label="Total assessments" value={liveList.summary.total} />
              <AdmissionsStatCard
                label="Scheduled assessments"
                value={liveList.summary.scheduled}
                tone="brand"
              />
              <AdmissionsStatCard label="Draft assessments" value={liveList.summary.draft} />
              <AdmissionsStatCard label="Upcoming assessments" value={liveList.summary.upcoming} />
              <AdmissionsStatCard
                label="Completion pending"
                value={liveList.summary.completionPending}
                tone="warning"
              />
              <AdmissionsStatCard
                label="Completed assessments"
                value={liveList.summary.completed}
                tone="success"
              />
              <AdmissionsStatCard
                label="Results published"
                value={publishedCount}
                tone="success"
              />
              <AdmissionsStatCard
                label="Cancelled assessments"
                value={liveList.summary.cancelled}
                tone="danger"
              />
            </div>
          ),
        },
        {
          id: "library",
          label: "Library",
          content: (
            <div className="space-y-3">
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search assessment, subject, class, or status"
                aria-label="Search assessments"
              />
              <AssessmentFilters
                basePath={basePath}
                filters={liveFilters}
                options={scopeOptions}
                scopeFields={role === "FACULTY" ? FACULTY_FILTER_FIELDS : undefined}
                onSoftApply={softApplyFilters}
              />
              {liveFilterError ? (
                <p role="alert" className="text-sm text-red-700">
                  {liveFilterError}
                </p>
              ) : null}
              {softPending ? (
                <p className="text-[12px] text-[var(--issm-muted)]" role="status">
                  Updating assessments…
                </p>
              ) : null}
              {filteredLibrary.length === 0 ? (
                <AdmissionsEmptyState
                  title="No assessments yet"
                  description={
                    role === "FACULTY"
                      ? "No assessments are available for your assigned subjects."
                      : "Create a native question paper or attach a file/form assessment."
                  }
                />
              ) : (
                <AdmissionsSectionCard title="Assessment library" count={filteredLibrary.length}>
                  <IssmDataTable
                    tableId={`academics-assessment-library-${role.toLowerCase()}`}
                    className="lead-desk-datatable"
                    mode="client"
                    columnSort={false}
                    rows={filteredLibrary}
                    columns={libraryColumns}
                    getRowKey={(row) => row.id}
                    defaultPageSize={25}
                    pageSizeOptions={ISSM_DATA_TABLE_PAGE_SIZES}
                    emptyMessage="No assessments yet"
                    renderRow={(item) => (
                      <>
                        <td>
                          <Link
                            href={assessmentActionHref(basePath, item.id, "VIEW")}
                            className="font-semibold text-[var(--issm-ink)] hover:underline"
                          >
                            {item.title}
                          </Link>
                          <div className="text-[11px] text-[var(--issm-muted)]">
                            {assessmentTypeLabel(item.assessmentType)}
                          </div>
                        </td>
                        <td>{item.subjectLabel}</td>
                        <td className="text-xs text-[var(--issm-muted)]">{classLabel(item)}</td>
                        <td className="whitespace-nowrap">
                          {formatInstantInTimeZone(item.startsAt, timeZone)}
                        </td>
                        <td>{formatAssessmentMaximumMarks(item.maximumMarks)}</td>
                        <td>
                          <AdmissionsStatusBadge
                            label={assessmentStatusLabel(item.status)}
                            tone={statusTone(item.status)}
                          />
                        </td>
                        <td>
                          <AssessmentTableRowActions
                            item={item}
                            basePath={basePath}
                            role={role}
                            timeZone={timeZone}
                            rowActions={assessmentRowActions(item.status, role)}
                          />
                        </td>
                      </>
                    )}
                  />
                </AdmissionsSectionCard>
              )}
            </div>
          ),
        },
        {
          id: "create",
          label: "Create",
          content: canCreate ? (
            <AcademicCreateWizard
              role={role}
              basePath={basePath}
              scopeOptions={scopeOptions}
              facultyAssignments={facultyAssignments}
              timeZone={timeZone}
              onSubmit={createHandler}
            />
          ) : (
            <AdmissionsEmptyState
              title="View only"
              description="You do not have permission or active assignments to create assessments."
            />
          ),
        },
        {
          id: "scheduled",
          label: "Scheduled",
          content:
            scheduledRows.length === 0 ? (
              <AdmissionsEmptyState
                title="No scheduled assessments"
                description="Schedule a draft assessment from Library or Create to publish its timetable to students."
              />
            ) : (
              <AdmissionsSectionCard title="Scheduled assessments" count={scheduledRows.length}>
                <IssmDataTable
                  tableId={`academics-assessment-scheduled-${role.toLowerCase()}`}
                  className="lead-desk-datatable"
                  mode="client"
                  columnSort={false}
                  rows={scheduledRows}
                  columns={scheduledColumns}
                  getRowKey={(row) => row.id}
                  defaultPageSize={25}
                  pageSizeOptions={ISSM_DATA_TABLE_PAGE_SIZES}
                  emptyMessage="No scheduled assessments"
                  renderRow={(item) => (
                    <>
                      <td>
                        <Link
                          href={assessmentActionHref(basePath, item.id, "VIEW")}
                          className="font-semibold text-[var(--issm-ink)] hover:underline"
                        >
                          {item.title}
                        </Link>
                        <div className="text-[11px] text-[var(--issm-muted)]">
                          {assessmentTypeLabel(item.assessmentType)}
                        </div>
                      </td>
                      <td>{item.subjectLabel}</td>
                      <td className="text-xs text-[var(--issm-muted)]">{classLabel(item)}</td>
                      <td className="whitespace-nowrap">
                        {formatInstantInTimeZone(item.startsAt, timeZone)}
                      </td>
                      <td className="text-xs text-[var(--issm-muted)]">
                        {assessmentStudentVisibilityLabel(item)}
                      </td>
                      <td>
                        <AdmissionsStatusBadge
                          label={assessmentStatusLabel(item.status)}
                          tone={statusTone(item.status)}
                        />
                      </td>
                      <td>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button asChild size="sm" variant="outline">
                            <Link href={assessmentActionHref(basePath, item.id, "VIEW")}>
                              Details
                            </Link>
                          </Button>
                          <AssessmentTableRowActions
                            item={item}
                            basePath={basePath}
                            role={role}
                            timeZone={timeZone}
                            rowActions={assessmentRowActions(item.status, role)}
                          />
                        </div>
                      </td>
                    </>
                  )}
                />
              </AdmissionsSectionCard>
            ),
        },
        {
          id: "results",
          label: "Results",
          content:
            completedRows.length === 0 ? (
              <AdmissionsEmptyState
                title="No results yet"
                description="Completed assessments appear here with marks entry status and publication status."
              />
            ) : (
              <AdmissionsSectionCard title="Results" count={completedRows.length}>
                <IssmDataTable
                  tableId={`academics-assessment-results-${role.toLowerCase()}`}
                  className="lead-desk-datatable"
                  mode="client"
                  columnSort={false}
                  rows={completedRows}
                  columns={resultsColumns}
                  getRowKey={(row) => row.id}
                  defaultPageSize={25}
                  pageSizeOptions={ISSM_DATA_TABLE_PAGE_SIZES}
                  emptyMessage="No results yet"
                  renderRow={(item) => (
                    <>
                      <td>
                        <Link
                          href={assessmentActionHref(basePath, item.id, "VIEW")}
                          className="font-semibold text-[var(--issm-ink)] hover:underline"
                        >
                          {item.title}
                        </Link>
                        <div className="text-[11px] text-[var(--issm-muted)]">
                          {assessmentTypeLabel(item.assessmentType)}
                        </div>
                      </td>
                      <td>{item.subjectLabel}</td>
                      <td className="text-xs text-[var(--issm-muted)]">{classLabel(item)}</td>
                      <td>{formatAssessmentMaximumMarks(item.maximumMarks)}</td>
                      <td>
                        <AdmissionsStatusBadge
                          label={marksStatusLabel(item.marksStatus)}
                          tone={marksStatusTone(item.marksStatus)}
                        />
                      </td>
                      <td>
                        <AdmissionsStatusBadge
                          label={item.resultsPublishedAt ? "Published" : "Unpublished"}
                          tone={item.resultsPublishedAt ? "success" : "neutral"}
                        />
                      </td>
                      <td>
                        <div className="flex flex-wrap gap-1.5">
                          <Button asChild size="sm" variant="outline">
                            <Link href={`${marksHref}/${item.id}`}>Manage Marks</Link>
                          </Button>
                          <Button asChild size="sm" variant="outline">
                            <Link href={assessmentActionHref(basePath, item.id, "VIEW")}>
                              Details
                            </Link>
                          </Button>
                        </div>
                      </td>
                    </>
                  )}
                />
              </AdmissionsSectionCard>
            ),
        },
        {
          id: "reports",
          label: "Reports",
          content: (
            <AdmissionsSectionCard
              title="Assessment report"
              description="Counts from the current academic scope."
              actions={
                <Button asChild size="sm">
                  <Link href={reportsHref} data-nav="assessment-reports">
                    Open full reports
                  </Link>
                </Button>
              }
            >
              <ul className="m-0 list-disc space-y-1 pl-5 text-sm">
                <li>{liveList.summary.scheduled} scheduled assessments</li>
                <li>{liveList.summary.completed} completed assessments</li>
                <li>{liveList.summary.completionPending} completion pending</li>
                <li>{publishedCount} published assessment results</li>
              </ul>
            </AdmissionsSectionCard>
          ),
        },
      ]}
    />
  );
}

function AcademicCreateWizard({
  role,
  basePath,
  scopeOptions,
  facultyAssignments,
  timeZone,
  onSubmit,
}: {
  role: AssessmentWorkspaceRole;
  basePath: string;
  scopeOptions: AssessmentScopeOptions;
  facultyAssignments?: readonly FacultyAssessmentAssignment[];
  timeZone: string | null;
  onSubmit: AssessmentFormSubmitHandler;
}) {
  const [step, setStep] = useState<1 | 2>(1);
  const [method, setMethod] = useState<CreationMethod | null>(null);

  return (
    <div className="mx-auto w-full max-w-5xl space-y-4">
      <ol className="grid gap-2 sm:grid-cols-3" aria-label="Creation steps">
        {[
          ["1", "Select method"],
          ["2", "Assessment details"],
          ["3", "Build assessment"],
        ].map(([number, label], index) => {
          const currentStep = index + 1 === step;
          const complete = index + 1 < step;
          return (
            <li
              key={label}
              aria-current={currentStep ? "step" : undefined}
              className={`rounded-lg border px-4 py-3 text-sm ${
                currentStep
                  ? "border-[var(--issm-brand)] bg-[var(--issm-surface)]"
                  : "border-[var(--issm-line)] text-[var(--issm-muted)]"
              }`}
            >
              <span className="font-semibold">Step {number}</span>
              <span className="mt-0.5 block">{label}</span>
              {complete ? <span className="mt-1 block text-xs">Done</span> : null}
            </li>
          );
        })}
      </ol>

      {step === 1 || !method ? (
        <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <MethodCard
              title="Native Assessment"
              description="Create MCQ, short-answer, and descriptive question banks directly in ISSM OS"
              selected={method === "NATIVE"}
              icon={<ListChecks aria-hidden className="h-6 w-6" />}
              onSelect={() => setMethod("NATIVE")}
            />
            <MethodCard
              title="File / Form Assessment"
              description="Attach Excel/CSV question banks, PDF papers, or Google Forms in Step 3"
              selected={method === "FILE_FORM"}
              icon={<FileSpreadsheet aria-hidden className="h-6 w-6" />}
              onSelect={() => setMethod("FILE_FORM")}
            />
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              disabled={!method}
              onClick={() => {
                if (!method) return;
                setStep(2);
              }}
            >
              Continue
            </Button>
          </div>
        </div>
      ) : (
        <AdmissionsSectionCard
          title={method === "FILE_FORM" ? "File / Form Assessment" : "Native Assessment"}
          description="Select Programme, Batch, Semester, Section, and Subject, then save draft to continue to Step 3 (Build assessment)."
          actions={
            <Button type="button" size="sm" variant="outline" onClick={() => setStep(1)}>
              Back
            </Button>
          }
        >
          <AcademicAssessmentForm
            mode="create"
            basePath={basePath}
            cancelHref={basePath}
            scopeOptions={role === "FACULTY" ? undefined : scopeOptions}
            facultyAssignments={role === "FACULTY" ? facultyAssignments : undefined}
            timeZone={timeZone}
            onSubmit={onSubmit}
          />
        </AdmissionsSectionCard>
      )}
    </div>
  );
}

function MethodCard({
  title,
  description,
  selected,
  icon,
  onSelect,
}: {
  title: string;
  description: string;
  selected: boolean;
  icon: ReactNode;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={`flex h-full min-h-40 flex-col items-start gap-4 rounded-lg border bg-[var(--issm-surface)] p-6 text-left shadow-[var(--issm-shadow-soft)] hover:border-[var(--issm-brand)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--issm-brand)] ${
        selected
          ? "border-[var(--issm-brand)] ring-2 ring-[var(--issm-brand)]"
          : "border-[var(--issm-line)]"
      }`}
    >
      <span className="inline-flex h-12 w-12 items-center justify-center rounded-md bg-[var(--issm-surface-muted)]">
        {icon}
      </span>
      <span>
        <span className="block text-lg font-semibold">{title}</span>
        <span className="mt-1 block text-sm text-[var(--issm-muted)]">{description}</span>
      </span>
      <span className="text-sm font-semibold text-[var(--issm-brand)]">
        {selected ? "Selected" : "Select"}
      </span>
    </button>
  );
}

