"use client";

import { useActionState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { EligibilityRuleForm } from "@/components/placement/eligibility-form";
import {
  PlacementEmptyState,
  PlacementFeedback,
  PlacementSectionHeading,
  PlacementSummaryStats,
} from "@/components/placement/placement-ui";
import { PlacementStatusBadge } from "@/components/placement/placement-status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatEligibilityReasons } from "@/lib/placement/eligibility";
import {
  generatePlacementEligibilitySnapshotAction,
  savePlacementEligibilityRuleAction,
  type PlacementActionResult,
} from "@/server/actions/placement";
import type { PlacementDriveStatus } from "@/types/placement";
import { ACADEMICS_PLACEMENT_DRIVES } from "@/lib/placement/paths";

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
  if (rec && rec.company_code && rec.company_name) {
    return `${String(rec.company_code)} — ${String(rec.company_name)}`;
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
  labels,
  configured,
  loadError,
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
  labels: Record<string, string>;
  configured: boolean;
  loadError?: string;
  basePath?: string;
}) {
  const router = useRouter();
  const driveId = String(drive.id);
  const status = String(drive.status) as PlacementDriveStatus;
  const readOnly = status !== "DRAFT";
  const canGenerate = Boolean(rule) && !generation && !readOnly;
  const emptyEvaluation = Boolean(generation && generation.total_evaluated === 0);
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const [saveResult, saveAction, savePending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      savePlacementEligibilityRuleAction(formData),
    null,
  );
  const [generateResult, generateAction, generatePending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      generatePlacementEligibilitySnapshotAction(formData),
    null,
  );

  function hrefFor(next: { page?: number; search?: string; filter?: string }) {
    const params = new URLSearchParams();
    params.set("page", String(next.page ?? page));
    params.set("pageSize", String(pageSize));
    params.set("search", next.search ?? search);
    params.set("filter", next.filter ?? filter);
    return `${basePath}/${driveId}/eligibility?${params.toString()}`;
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
        { label: "Ineligible", value: generation.not_eligible_count },
        { label: "Total evaluated", value: generation.total_evaluated },
        {
          label: "Rule version / Snapshot",
          value: `v${generation.rule_version} · ${snapshotStatus}`,
        },
      ]
    : [
        { label: "Eligible", value: "—" },
        { label: "Ineligible", value: "—" },
        { label: "Total evaluated", value: "—" },
        {
          label: "Rule version / Snapshot",
          value: rule ? `v${rule.rule_version} · ${snapshotStatus}` : snapshotStatus,
        },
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

      <PlacementSummaryStats items={summaryItems} />

      <Card>
        <CardHeader>
          <PlacementSectionHeading
            title="Eligibility Rules"
            description={
              readOnly
                ? "Rules are read-only after the drive leaves Draft. Saving changed criteria creates a new rule version and does not alter historical snapshots."
                : "Restricted dimensions combine with AND. Empty dimensions are unrestricted. Saving changed criteria creates a new rule version and does not alter historical snapshots."
            }
          />
        </CardHeader>
        <CardContent className="space-y-4">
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
            <form action={saveAction} className="space-y-4">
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
              <Button type="submit" disabled={savePending || !configured}>
                {savePending ? "Saving..." : "Save eligibility rules"}
              </Button>
              {saveResult ? (
                <PlacementFeedback ok={saveResult.ok} message={saveResult.message} />
              ) : null}
            </form>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <PlacementSectionHeading
            title="Snapshot"
            description="Evaluation runs in the database for all students in this institution. It is not calculated in the browser and does not invite or notify students."
          />
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <div className="grid gap-2 sm:grid-cols-2">
            <p>
              <span className="text-[var(--issm-muted)]">Drive: </span>
              {String(drive.drive_code)} — {String(drive.title)}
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
                Evaluated at {new Date(generation.evaluated_at).toLocaleString()}.
              </p>
            ) : null}
          </div>

          {canGenerate ? (
            <form
              action={generateAction}
              onSubmit={(event) => {
                if (
                  !window.confirm(
                    `Generate eligibility for ${String(drive.drive_code)} using rule version ${rule?.rule_version}? Historical snapshots are preserved.`,
                  )
                ) {
                  event.preventDefault();
                }
              }}
            >
              <input type="hidden" name="driveId" value={driveId} />
              <Button type="submit" disabled={generatePending}>
                {generatePending ? "Generating..." : "Generate Eligibility"}
              </Button>
            </form>
          ) : (
            <p className="text-[var(--issm-muted)]">
              {readOnly
                ? "Eligibility rules cannot be regenerated after the drive leaves Draft."
                : rule
                  ? "A snapshot already exists for this rule version. Save changed rules to create a new version."
                  : "Save eligibility rules before generating a snapshot."}
            </p>
          )}

          {generateResult ? (
            <PlacementFeedback ok={generateResult.ok} message={generateResult.message} />
          ) : null}

          {emptyEvaluation ? (
            <PlacementEmptyState
              title="No students available for evaluation"
              description="No students were available for eligibility evaluation. Review the academic student/enrolment data before opening this drive."
            />
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <PlacementSectionHeading
            title="Eligibility Results"
            description="Server-side pagination. Historical snapshots are never overwritten."
          />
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
                  filter: String(form.get("filter") ?? "ALL"),
                }),
              );
            }}
          >
            <Input name="search" defaultValue={search} placeholder="Register number or name" />
            <select
              name="filter"
              defaultValue={filter}
              className="flex h-10 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="ALL">All</option>
              <option value="ELIGIBLE">Eligible</option>
              <option value="NOT_ELIGIBLE">Not eligible</option>
            </select>
            <Button type="submit" variant="outline">
              Filter
            </Button>
          </form>

          {!generation ? (
            <PlacementEmptyState
              title="No eligibility snapshot yet"
              description="Generate an eligibility snapshot to see results."
              actionHint={
                readOnly
                  ? undefined
                  : rule
                    ? "Use Generate Eligibility in the Snapshot section."
                    : "Save eligibility rules first, then generate a snapshot."
              }
            />
          ) : emptyEvaluation ? (
            <PlacementEmptyState
              title="Empty evaluation"
              description="No students were available for eligibility evaluation. Review the academic student/enrolment data before opening this drive."
            />
          ) : results.length === 0 ? (
            <PlacementEmptyState
              title="No matching results"
              description="Try a different search or eligibility filter."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b">
                    <th className="py-2 pr-3">Register number</th>
                    <th className="py-2 pr-3">Student name</th>
                    <th className="py-2 pr-3">Programme</th>
                    <th className="py-2 pr-3">Batch</th>
                    <th className="py-2 pr-3">Semester</th>
                    <th className="py-2 pr-3">Section</th>
                    <th className="py-2 pr-3">Eligibility</th>
                    <th className="py-2">Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {results.map((row) => (
                    <tr key={row.id} className="border-b align-top">
                      <td className="py-2 pr-3">{row.register_number}</td>
                      <td className="py-2 pr-3">{row.full_name}</td>
                      <td className="py-2 pr-3">
                        {row.programme_id ? (labels[row.programme_id] ?? "—") : "—"}
                      </td>
                      <td className="py-2 pr-3">
                        {row.batch_id ? (labels[row.batch_id] ?? "—") : "—"}
                      </td>
                      <td className="py-2 pr-3">
                        {row.semester_id ? (labels[row.semester_id] ?? "—") : "—"}
                      </td>
                      <td className="py-2 pr-3">
                        {row.section_id ? (labels[row.section_id] ?? "—") : "—"}
                      </td>
                      <td className="py-2 pr-3">
                        <PlacementStatusBadge
                          label={row.eligible ? "Eligible" : "Not eligible"}
                          tone={row.eligible ? "success" : "danger"}
                        />
                      </td>
                      <td className="py-2">{formatEligibilityReasons(row.reason_codes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {pageCount > 1 ? (
            <div className="flex items-center gap-3 text-sm">
              {page > 1 ? (
                <Link href={hrefFor({ page: page - 1 })} className="text-primary">
                  Previous
                </Link>
              ) : null}
              <span>
                Page {page} of {pageCount}
              </span>
              {page < pageCount ? (
                <Link href={hrefFor({ page: page + 1 })} className="text-primary">
                  Next
                </Link>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
