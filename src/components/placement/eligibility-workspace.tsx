"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import { ChevronRight } from "lucide-react";
import { useActionState, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn, IssmDataTableSortState } from "@/lib/datatable/initialize-datatable";
import { CandidatePicker } from "@/components/placement/candidate-picker";
import { PlacementStudentFilters } from "@/components/placement/placement-student-filters";
import { CandidatePoolTable, type CandidatePoolRow } from "@/components/placement/candidate-pool-table";
import { placementReadableLabel } from "@/lib/placement/display-label";
import { EligibilityRuleForm } from "@/components/placement/eligibility-form";
import { PlacementConfirmActionButton } from "@/components/placement/placement-modal";
import {
  PlacementEmptyState,
  PlacementFeedback,
  PlacementSectionHeading,
  PlacementSummaryStats,
} from "@/components/placement/placement-ui";
import { PlacementStatusBadge } from "@/components/placement/placement-status-badge";
import {
  PLACEMENT_FILTER_SELECT,
  PLACEMENT_TD,
  PLACEMENT_TD_LAST,
} from "@/components/placement/placement-table";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatEligibilityReasons } from "@/lib/placement/eligibility";
import {
  emptyQualificationFilter,
  matchesQualificationFilter,
  qualificationFilterIsActive,
  type ConsolidatedStudent,
  type QualificationFilter,
} from "@/lib/placement/student-dataset";
import {
  generatePlacementEligibilitySnapshotAction,
  savePlacementEligibilityRuleAction,
  updatePlacementDriveAudienceAction,
  type PlacementActionResult,
} from "@/server/actions/placement";
import {
  PLACEMENT_APPLICATION_AUDIENCE_LABELS,
  type PlacementApplicationAudience,
  type PlacementDriveStatus,
} from "@/types/placement";
import { ACADEMICS_PLACEMENT_DRIVES } from "@/lib/placement/paths";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";

type Option = { id: string; label: string };
type ResultRow = {
  id: string;
  register_number: string;
  full_name: string;
  eligible: boolean;
  reason_codes: string[];
  programme_id: string | null;
  batch_id: string | null;
  semester_id: string | null;
  section_id: string | null;
  specialization_id: string | null;
};

function selectedLabels(ids: string[], options: Option[]) {
  if (ids.length === 0) return "No restriction";
  const map = new Map(options.map((option) => [option.id, option.label]));
  return ids.map((id) => map.get(id) ?? id).join(", ");
}

function companyLabel(drive: Record<string, unknown>) {
  const nested = drive.placement_companies;
  const rec = (Array.isArray(nested) ? nested[0] : nested) as Record<string, unknown> | undefined;
  if (rec && rec.company_name) {
    return placementReadableLabel(String(rec.company_name));
  }
  return "—";
}

export function EligibilityWorkspace({
  drive,
  rule,
  generation,
  options,
  results,
  total,
  page,
  pageSize,
  search,
  filter,
  sort,
  labels,
  configured,
  pool = null,
  eligibleIds = [],
  manualIds = [],
  loadError,
  dataset = [],
  basePath = ACADEMICS_PLACEMENT_DRIVES,
}: {
  drive: Record<string, unknown>;
  rule: {
    rule_version: number;
    programme_ids: string[];
    batch_ids: string[];
    semester_ids: string[];
    section_ids: string[];
    specialization_ids: string[];
  } | null;
  generation: {
    rule_version: number;
    evaluated_at: string;
    total_evaluated: number;
    eligible_count: number;
    not_eligible_count: number;
  } | null;
  options: {
    programmes: Option[];
    batches: Option[];
    semesters: Option[];
    sections: Option[];
    specializations: Option[];
  };
  results: ResultRow[];
  total: number;
  page: number;
  pageSize: number;
  search: string;
  filter: string;
  sort: IssmDataTableSortState;
  labels: Record<string, string>;
  configured: boolean;
  pool?: CandidatePoolRow[] | null;
  eligibleIds?: string[];
  manualIds?: string[];
  loadError?: string;
  dataset?: ConsolidatedStudent[];
  basePath?: string;
}) {
  const [qualificationFilter, setQualificationFilter] = useState<QualificationFilter>(emptyQualificationFilter());
  const allowedStudentIds = useMemo(() => {
    if (!qualificationFilterIsActive(qualificationFilter)) return null;
    return dataset
      .filter((student) => matchesQualificationFilter(student, qualificationFilter))
      .map((student) => student.studentId);
  }, [dataset, qualificationFilter]);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const driveId = String(drive.id);
  const eligibilityFilterOptions = [
    { value: "ALL", label: "All results" },
    { value: "ELIGIBLE", label: "Eligible" },
    { value: "NOT_ELIGIBLE", label: "Not eligible" },
  ];
  const status = String(drive.status) as PlacementDriveStatus;
  const readOnly = status !== "DRAFT";
  const canGenerate = Boolean(rule) && !generation && !readOnly;
  const emptyEvaluation = Boolean(generation && generation.total_evaluated === 0);
  const [saveResult, saveAction, savePending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      savePlacementEligibilityRuleAction(formData),
    null,
  );
  useActionResultToast(saveResult);
  const [audienceResult, audienceAction, audiencePending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      updatePlacementDriveAudienceAction(formData),
    null,
  );
  useActionResultToast(audienceResult);
  const [criteriaOpen, setCriteriaOpen] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const audience = (drive.application_audience === "OPEN" ? "OPEN" : "RESTRICTED") as PlacementApplicationAudience;
  const audienceLocked = status === "COMPLETED" || status === "CANCELLED";
  const eligibleLabel = generation ? `${generation.eligible_count} eligible` : "Not configured";
  const manualLabel = `${manualIds.length} manually selected`;

  const columns = useMemo<IssmDataTableColumn<ResultRow>[]>(
    () => [
      {
        key: "register_number",
        label: "Register no.",
        sortable: false,
        getValue: (row) => row.register_number,
      },
      { key: "full_name", label: "Name", sortable: false, getValue: (row) => row.full_name },
      {
        key: "programme",
        label: "Programme",
        sortable: false,
        getValue: (row) => (row.programme_id ? (labels[row.programme_id] ?? "") : ""),
      },
      {
        key: "batch",
        label: "Batch",
        sortable: false,
        getValue: (row) => (row.batch_id ? (labels[row.batch_id] ?? "") : ""),
      },
      {
        key: "semester",
        label: "Semester",
        sortable: false,
        getValue: (row) => (row.semester_id ? (labels[row.semester_id] ?? "") : ""),
      },
      {
        key: "section",
        label: "Section",
        sortable: false,
        getValue: (row) => (row.section_id ? (labels[row.section_id] ?? "") : ""),
      },
      {
        key: "eligible",
        label: "Eligibility",
        getValue: (row) => (row.eligible ? "Eligible" : "Not eligible"),
      },
      {
        key: "reason",
        label: "Reason",
        sortable: false,
        getValue: (row) => formatEligibilityReasons(row.reason_codes),
      },
    ],
    [labels],
  );

  function applyQuery(next: {
    page: number;
    pageSize: number;
    search: string;
    sort: IssmDataTableSortState;
    filter?: string;
  }) {
    const params = new URLSearchParams();
    if (next.page > 1) params.set("page", String(next.page));
    if (next.pageSize !== DEFAULT_PAGE_SIZE) params.set("pageSize", String(next.pageSize));
    const term = next.search.trim();
    if (term) params.set("search", term);
    const nextFilter = next.filter ?? filter;
    if (nextFilter && nextFilter !== "ALL") params.set("filter", nextFilter);
    if (next.sort) {
      params.set("sortKey", next.sort.key);
      params.set("sortDirection", next.sort.direction);
    }
    const qs = params.toString();
    const href = `${basePath}/${driveId}/eligibility`;
    startTransition(() => {
      router.replace(qs ? `${href}?${qs}` : href, { scroll: false });
    });
  }

  function onServerQueryChange(query: {
    page: number;
    pageSize: number;
    search: string;
    sort: IssmDataTableSortState;
  }) {
    const run = () => applyQuery({ ...query, filter });
    if (query.search !== search) {
      if (searchTimer.current) clearTimeout(searchTimer.current);
      searchTimer.current = setTimeout(run, 250);
      return;
    }
    if (searchTimer.current) clearTimeout(searchTimer.current);
    run();
  }

  const summary = {
    programmes: selectedLabels(rule?.programme_ids ?? [], options.programmes),
    batches: selectedLabels(rule?.batch_ids ?? [], options.batches),
    semesters: selectedLabels(rule?.semester_ids ?? [], options.semesters),
    sections: selectedLabels(rule?.section_ids ?? [], options.sections),
    specializations: selectedLabels(rule?.specialization_ids ?? [], options.specializations),
  };

  const snapshotStatus = emptyEvaluation
    ? "Empty evaluation"
    : generation
      ? `Generated (v${generation.rule_version})`
      : rule
        ? "Not generated"
        : "Save rules first";

  const summaryItems = generation
    ? [
        { label: "Eligible", value: generation.eligible_count },
        { label: "Not eligible", value: generation.not_eligible_count },
        { label: "Evaluated", value: generation.total_evaluated },
      ]
    : [
        { label: "Eligible", value: "—" },
        { label: "Not eligible", value: "—" },
        { label: "Evaluated", value: "—" },
      ];

  return (
    <div className="space-y-6">
      {loadError ? (
        <Card>
          <CardHeader>
            <CardTitle>Unable to load eligibility</CardTitle>
            <CardDescription>{loadError}</CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-[var(--issm-navy)]">Student Entry</h2>
        <div className="grid gap-3 lg:grid-cols-3">
          <div className="rounded-md border border-[var(--issm-line)] bg-white p-4">
            <p className="text-sm font-medium text-[var(--issm-navy)]">Qualification Based</p>
            <p className="mt-1 text-sm text-[var(--issm-muted)]">{eligibleLabel}</p>
            <Button
              type="button"
              className="mt-3"
              variant={criteriaOpen ? "secondary" : "default"}
              onClick={() => setCriteriaOpen((open) => !open)}
            >
              Set Criteria
            </Button>
          </div>
          <div className="rounded-md border border-[var(--issm-line)] bg-white p-4">
            <p className="text-sm font-medium text-[var(--issm-navy)]">Manual Selection</p>
            <p className="mt-1 text-sm text-[var(--issm-muted)]">{manualLabel}</p>
            {readOnly ? null : (
              <Button
                type="button"
                className="mt-3"
                variant={selecting ? "secondary" : "default"}
                onClick={() => setSelecting((open) => !open)}
              >
                Select Students
              </Button>
            )}
          </div>
          <div className="rounded-md border border-[var(--issm-line)] bg-white p-4">
            <p className="text-sm font-medium text-[var(--issm-navy)]">Open to Students</p>
            <p className="mt-1 text-sm text-[var(--issm-muted)]">
              {PLACEMENT_APPLICATION_AUDIENCE_LABELS[audience]}
            </p>
            {audienceLocked ? null : (
              <form data-issm-confirm="save" action={audienceAction} className="mt-3 flex flex-wrap items-center gap-2">
                <input type="hidden" name="id" value={driveId} />
                <select
                  name="applicationAudience"
                  defaultValue={audience}
                  className={PLACEMENT_FILTER_SELECT}
                  aria-label="Application audience"
                  disabled={!configured || audiencePending}
                >
                  <option value="RESTRICTED">{PLACEMENT_APPLICATION_AUDIENCE_LABELS.RESTRICTED}</option>
                  <option value="OPEN">{PLACEMENT_APPLICATION_AUDIENCE_LABELS.OPEN}</option>
                </select>
                <Button type="submit" disabled={!configured || audiencePending} loading={audiencePending} loadingLabel="Saving...">
                  Save
                </Button>
              </form>
            )}
            {audienceResult ? (
              <div className="mt-2">
                <PlacementFeedback ok={audienceResult.ok} message={audienceResult.message} />
              </div>
            ) : null}
          </div>
        </div>
      </section>

      <PlacementStudentFilters value={qualificationFilter} onChange={setQualificationFilter} />

      {selecting && !readOnly ? (
        <CandidatePicker driveId={driveId} mode="pool" restrictTo={allowedStudentIds} />
      ) : null}

      {criteriaOpen ? (
      <>
      <PlacementSummaryStats items={summaryItems} />

      <Card>
        <CardContent className="space-y-4 pt-6">
          {readOnly ? (
            <EligibilityRuleForm
              options={options}
              selected={{
                programmeIds: rule?.programme_ids ?? [],
                batchIds: rule?.batch_ids ?? [],
                semesterIds: rule?.semester_ids ?? [],
                sectionIds: rule?.section_ids ?? [],
                specializationIds: rule?.specialization_ids ?? [],
              }}
              result={null}
              readOnly
            />
          ) : (
            <form data-issm-confirm="save" action={saveAction} className="space-y-4">
              <input type="hidden" name="driveId" value={driveId} />
              <EligibilityRuleForm
                options={options}
                selected={{
                  programmeIds: rule?.programme_ids ?? [],
                  batchIds: rule?.batch_ids ?? [],
                  semesterIds: rule?.semester_ids ?? [],
                  sectionIds: rule?.section_ids ?? [],
                  specializationIds: rule?.specialization_ids ?? [],
                }}
                result={saveResult}
                readOnly={false}
              />
              <Button type="submit" disabled={savePending || !configured} loading={savePending} loadingLabel="Saving...">
                Save criteria
              </Button>
              {saveResult ? (
                <PlacementFeedback ok={saveResult.ok} message={saveResult.message} />
              ) : null}
            </form>
          )}
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center gap-3">
          {canGenerate ? (
            <PlacementConfirmActionButton
              label="Find Students"
              title="Find Students"
              message="Find students who match these criteria."
              fields={{ driveId }}
              action={generatePlacementEligibilitySnapshotAction}
              submitLabel="Generate"
              pendingLabel="Generating…"
              triggerVariant="default"
            />
          ) : (
            <p className="text-sm text-[var(--issm-muted)]">
              {readOnly
                ? "Eligibility cannot be generated after the drive leaves Draft."
                : rule
                  ? "Eligibility is already generated for the current rules."
                  : "Save eligibility rules before generating."}
            </p>
          )}
      </div>

      <details className="group rounded-md border border-[var(--issm-line)] px-3 py-2">
        <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium text-[var(--issm-navy)] [&::-webkit-details-marker]:hidden">
          <ChevronRight className="h-4 w-4 shrink-0 transition-transform group-open:rotate-90" aria-hidden />
          Advanced details
        </summary>
        <div className="mt-3 space-y-4 text-sm">
          <PlacementSectionHeading title="Snapshot" />
          <div className="grid gap-2 sm:grid-cols-2">
            <p>
              <span className="text-[var(--issm-muted)]">Drive: </span>
              {placementReadableLabel(String(drive.title))}
            </p>
            <p>
              <span className="text-[var(--issm-muted)]">Company: </span>
              {companyLabel(drive)}
            </p>
            <p className="flex flex-wrap items-center gap-2">
              <span className="text-[var(--issm-muted)]">Rule version:</span>
              {rule ? (
                <PlacementStatusBadge label={`Version ${rule.rule_version}`} tone="info" />
              ) : (
                "—"
              )}
            </p>
            <p className="flex flex-wrap items-center gap-2">
              <span className="text-[var(--issm-muted)]">Snapshot:</span>
              <PlacementStatusBadge
                label={snapshotStatus}
                tone={
                  emptyEvaluation ? "danger" : generation ? "success" : rule ? "warning" : "neutral"
                }
              />
            </p>
            <p>
              <span className="text-[var(--issm-muted)]">Programmes: </span>
              {summary.programmes}
            </p>
            <p>
              <span className="text-[var(--issm-muted)]">Batches: </span>
              {summary.batches}
            </p>
            <p>
              <span className="text-[var(--issm-muted)]">Semesters: </span>
              {summary.semesters}
            </p>
            <p>
              <span className="text-[var(--issm-muted)]">Sections: </span>
              {summary.sections}
            </p>
            <p className="sm:col-span-2">
              <span className="text-[var(--issm-muted)]">Specializations: </span>
              {summary.specializations}
            </p>
            {generation ? (
              <p className="sm:col-span-2 text-[var(--issm-muted)]">
                Evaluated at {formatDisplayDateTime(generation.evaluated_at)}.
              </p>
            ) : null}
          </div>

          {emptyEvaluation ? (
            <PlacementEmptyState
              title="No students available for evaluation"
              description="No students were available for eligibility evaluation. Review the academic student/enrolment data before opening this drive."
            />
          ) : null}
        </div>
      </details>
      </>
      ) : null}

      <Card>
        <CardHeader>
          <PlacementSectionHeading title="Candidate Pool" />
        </CardHeader>
        <CardContent className="space-y-4">
          {pool ? (
            <CandidatePoolTable
              driveId={driveId}
              rows={
                allowedStudentIds
                  ? pool.filter((row) => allowedStudentIds.includes(row.student_id))
                  : pool
              }
              eligibleIds={eligibleIds}
              manualIds={manualIds}
            />
          ) : (
          <>
          <label className="block text-sm">
            <span className="sr-only">Eligibility</span>
            <select
              className={PLACEMENT_FILTER_SELECT}
              value={filter}
              aria-label="Eligibility"
              onChange={(event) =>
                applyQuery({ page: 1, pageSize, search, sort, filter: event.target.value })
              }
            >
              {eligibilityFilterOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          {!generation ? (
            <PlacementEmptyState title="No students found yet." />
          ) : emptyEvaluation ? (
            <PlacementEmptyState title="No students found." />
          ) : (
            <div className="issm-placements-directory">
              <IssmDataTable
                tableId="placement-eligibility-results"
                mode="server"
                rows={results}
                columns={columns}
                getRowKey={(row) => row.id}
                serverTotal={total}
                serverPage={page}
                serverPageSize={pageSize}
                serverSearch={search}
                serverSort={sort}
                onServerQueryChange={onServerQueryChange}
                loading={pending}
                emptyMessage="No matching results"
                searchPlaceholder="Search student name or register number"
                tableClassName="min-w-[880px]"
                renderRow={(row) => (
                  <>
                    <td className={PLACEMENT_TD}>{row.register_number}</td>
                    <td className={PLACEMENT_TD}>{row.full_name}</td>
                    <td className={PLACEMENT_TD}>
                      {row.programme_id ? (labels[row.programme_id] ?? "—") : "—"}
                    </td>
                    <td className={PLACEMENT_TD}>
                      {row.batch_id ? (labels[row.batch_id] ?? "—") : "—"}
                    </td>
                    <td className={PLACEMENT_TD}>
                      {row.semester_id ? (labels[row.semester_id] ?? "—") : "—"}
                    </td>
                    <td className={PLACEMENT_TD}>
                      {row.section_id ? (labels[row.section_id] ?? "—") : "—"}
                    </td>
                    <td className={PLACEMENT_TD}>
                      <PlacementStatusBadge
                        label={row.eligible ? "Eligible" : "Not eligible"}
                        tone={row.eligible ? "success" : "danger"}
                      />
                    </td>
                    <td className={PLACEMENT_TD_LAST}>
                      {formatEligibilityReasons(row.reason_codes)}
                    </td>
                  </>
                )}
              />
            </div>
          )}
          </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
