"use client";

import { useActionState } from "react";
import Link from "next/link";
import { EligibilityRuleForm } from "@/components/placement/eligibility-form";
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
import { PLACEMENT_DRIVE_STATUS_LABELS, type PlacementDriveStatus } from "@/types/placement";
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

  return (
    <div className="space-y-6">
      <p>
        <Link href={basePath} className="text-sm text-primary underline-offset-4 hover:underline">
          Back to drives
        </Link>
      </p>

      {loadError ? (
        <Card>
          <CardHeader>
            <CardTitle>Unable to load eligibility</CardTitle>
            <CardDescription>{loadError}</CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{String(drive.title ?? "Drive")}</CardTitle>
          <CardDescription>
            {String(drive.drive_code ?? "")} · {companyLabel(drive)} ·{" "}
            {PLACEMENT_DRIVE_STATUS_LABELS[status] ?? status}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <p className="text-muted-foreground">Current rule version</p>
            <p>{rule ? `Version ${rule.rule_version}` : "Not saved yet"}</p>
          </div>
          <div>
            <p className="text-muted-foreground">Current snapshot</p>
            <p>
              {emptyEvaluation
                ? "No students were available for eligibility evaluation."
                : generation
                  ? `Generated for version ${generation.rule_version}`
                  : rule
                    ? "Not generated for the current version"
                    : "Save rules first"}
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Eligibility rules</CardTitle>
          <CardDescription>
            Restricted dimensions combine with AND. Empty dimensions are unrestricted. Saving
            changed criteria creates a new rule version and does not alter historical snapshots.
            CGPA, marks, backlogs, and attendance are not available from canonical Academic data.
          </CardDescription>
        </CardHeader>
        <CardContent>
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
                <p className={saveResult.ok ? "text-sm" : "text-sm text-destructive"}>
                  {saveResult.message}
                </p>
              ) : null}
            </form>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Generate eligibility</CardTitle>
          <CardDescription>
            Evaluation runs in the database for all students in this institution. It is not
            calculated in the browser and does not invite or notify students.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <div className="grid gap-2 sm:grid-cols-2">
            <p>
              <span className="text-muted-foreground">Drive: </span>
              {String(drive.drive_code)} — {String(drive.title)}
            </p>
            <p>
              <span className="text-muted-foreground">Company: </span>
              {companyLabel(drive)}
            </p>
            <p>
              <span className="text-muted-foreground">Rule version: </span>
              {rule ? rule.rule_version : "—"}
            </p>
            <p>
              <span className="text-muted-foreground">Programmes: </span>
              {summary.programmes}
            </p>
            <p>
              <span className="text-muted-foreground">Batches: </span>
              {summary.batches}
            </p>
            <p>
              <span className="text-muted-foreground">Semesters: </span>
              {summary.semesters}
            </p>
            <p>
              <span className="text-muted-foreground">Sections: </span>
              {summary.sections}
            </p>
            <p>
              <span className="text-muted-foreground">Specializations: </span>
              {summary.specializations}
            </p>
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
            <p className="text-muted-foreground">
              {readOnly
                ? "Eligibility rules cannot be regenerated after the drive leaves Draft."
                : rule
                  ? "A snapshot already exists for this rule version. Save changed rules to create a new version."
                  : "Save eligibility rules before generating a snapshot."}
            </p>
          )}
          {generateResult ? (
            <p className={generateResult.ok ? "text-sm" : "text-sm text-destructive"}>
              {generateResult.message}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {generation ? (
        emptyEvaluation ? (
          <Card>
            <CardHeader>
              <CardTitle>Generation summary</CardTitle>
              <CardDescription>
                Rule version {generation.rule_version}. Evaluated at{" "}
                {new Date(generation.evaluated_at).toLocaleString()}.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-destructive">
                No students were available for eligibility evaluation. Review the academic
                student/enrolment data before opening this drive.
              </p>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>Generation summary</CardTitle>
              <CardDescription>
                Rule version {generation.rule_version}. Evaluated at{" "}
                {new Date(generation.evaluated_at).toLocaleString()}.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm sm:grid-cols-3">
              <div>
                <p className="text-muted-foreground">Total evaluated</p>
                <p>{generation.total_evaluated}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Eligible</p>
                <p>{generation.eligible_count}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Not eligible</p>
                <p>{generation.not_eligible_count}</p>
              </div>
            </CardContent>
          </Card>
        )
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Eligibility results</CardTitle>
          <CardDescription>Server-side pagination. Historical snapshots are never overwritten.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            className="grid gap-3 sm:grid-cols-[1fr_180px_auto]"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              window.location.href = hrefFor({
                page: 1,
                search: String(form.get("search") ?? ""),
                filter: String(form.get("filter") ?? "ALL"),
              });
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
                {results.length === 0 ? (
                  <tr>
                    <td className="py-6 text-muted-foreground" colSpan={8}>
                      {emptyEvaluation
                      ? "No students were available for eligibility evaluation. Review the academic student/enrolment data before opening this drive."
                      : generation
                        ? "No matching results."
                        : "Generate an eligibility snapshot to see results."}
                    </td>
                  </tr>
                ) : (
                  results.map((row) => (
                    <tr key={row.id} className="border-b align-top">
                      <td className="py-2 pr-3">{row.register_number}</td>
                      <td className="py-2 pr-3">{row.full_name}</td>
                      <td className="py-2 pr-3">{row.programme_id ? labels[row.programme_id] ?? "—" : "—"}</td>
                      <td className="py-2 pr-3">{row.batch_id ? labels[row.batch_id] ?? "—" : "—"}</td>
                      <td className="py-2 pr-3">{row.semester_id ? labels[row.semester_id] ?? "—" : "—"}</td>
                      <td className="py-2 pr-3">{row.section_id ? labels[row.section_id] ?? "—" : "—"}</td>
                      <td className="py-2 pr-3">{row.eligible ? "Eligible" : "Not eligible"}</td>
                      <td className="py-2">{formatEligibilityReasons(row.reason_codes)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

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
