"use client";

import { useActionState, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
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
  cancelApplicationAction,
  createApplicantAction,
  createApplicationAction,
  type AdmissionsCrmActionResult,
} from "@/server/actions/admissions-applications";
import { listStagePresentation } from "@/lib/admissions/application-next-action";
import {
  AdmissionsStatusBadge,
  toneForApplicationStatus,
} from "@/components/admissions/ui";
import {
  ADMISSION_APPLICATION_STATUS_LABELS,
  ADMISSION_APPLICATION_STATUSES,
  admissionApplicantDisplayName,
  type AdmissionApplicant,
  type AdmissionApplicationListItem,
  type AdmissionApplicationStatus,
  type AdmissionCycle,
  type AdmissionIntake,
} from "@/types/admissions";

const BASE = "/admissions/applications";

type OfferingOption = {
  id: string;
  label: string;
  cycle_id: string;
  intake_id: string;
  programme_code: string;
  programme_name: string;
};

function StatusBadge({ status }: { status: AdmissionApplicationStatus }) {
  return (
    <AdmissionsStatusBadge
      domain="application"
      value={status}
      tone={toneForApplicationStatus(status)}
    />
  );
}

function formatDate(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function AdmissionsApplicationsWorkspace({
  applications,
  total,
  page,
  pageSize,
  filters,
  cycles,
  intakes,
  programmes,
  openOfferings,
  searchedApplicants,
  institutionId,
  canManageApplications,
  configured,
  loadError,
  roleLabel,
}: {
  applications: AdmissionApplicationListItem[];
  total: number;
  page: number;
  pageSize: number;
  filters: {
    search: string;
    status: string;
    cycleId: string;
    intakeId: string;
    programmeId: string;
    applicantSearch: string;
  };
  cycles: AdmissionCycle[];
  intakes: AdmissionIntake[];
  programmes: Array<{ id: string; code: string; name: string }>;
  openOfferings: OfferingOption[];
  searchedApplicants: AdmissionApplicant[];
  institutionId: string;
  canManageApplications: boolean;
  configured: boolean;
  loadError?: string;
  roleLabel: string;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"list" | "new">("list");
  const [selectedApplicant, setSelectedApplicant] = useState<AdmissionApplicant | null>(null);
  const [createApplicantOpen, setCreateApplicantOpen] = useState(false);

  const filteredIntakes = useMemo(
    () =>
      filters.cycleId
        ? intakes.filter((intake) => intake.admission_cycle_id === filters.cycleId)
        : intakes,
    [filters.cycleId, intakes],
  );

  const [createApplicantResult, createApplicantFormAction, createApplicantPending] = useActionState(
    async (_prev: AdmissionsCrmActionResult | null, formData: FormData) => {
      const result = await createApplicantAction(formData);
      if (result.ok && result.id) {
        setCreateApplicantOpen(false);
        setSelectedApplicant({
          id: result.id,
          institution_id: institutionId,
          user_id: null,
          first_name: String(formData.get("firstName") ?? ""),
          middle_name: String(formData.get("middleName") ?? "") || null,
          last_name: String(formData.get("lastName") ?? ""),
          email: String(formData.get("email") ?? ""),
          mobile: String(formData.get("mobile") ?? ""),
          alternate_mobile: String(formData.get("alternateMobile") ?? "") || null,
          date_of_birth: String(formData.get("dateOfBirth") ?? "") || null,
          status: "ACTIVE",
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          created_by: null,
          updated_by: null,
        });
      }
      return result;
    },
    null,
  );

  const [createAppResult, createAppFormAction, createAppPending] = useActionState(
    async (_prev: AdmissionsCrmActionResult | null, formData: FormData) => {
      const result = await createApplicationAction(formData);
      if (result.ok && result.id) {
        router.push(`${BASE}/${result.id}`);
      }
      return result;
    },
    null,
  );

  function hrefFor(next: Partial<typeof filters> & { page?: number }) {
    const params = new URLSearchParams();
    const merged = { ...filters, ...next };
    if (merged.search) params.set("search", merged.search);
    if (merged.status && merged.status !== "ALL") params.set("status", merged.status);
    if (merged.cycleId) params.set("cycleId", merged.cycleId);
    if (merged.intakeId) params.set("intakeId", merged.intakeId);
    if (merged.programmeId) params.set("programmeId", merged.programmeId);
    if (merged.applicantSearch) params.set("applicantSearch", merged.applicantSearch);
    if (next.page && next.page > 1) params.set("page", String(next.page));
    const qs = params.toString();
    return qs ? `${BASE}?${qs}` : BASE;
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm text-[var(--issm-muted)]">
            Operational applications workspace · {roleLabel}
          </p>
        </div>
        {canManageApplications ? (
          <Button
            type="button"
            onClick={() => {
              setMode(mode === "new" ? "list" : "new");
              setSelectedApplicant(null);
              setCreateApplicantOpen(false);
            }}
          >
            {mode === "new" ? "Back to list" : "New Application"}
          </Button>
        ) : null}
      </div>

      {!configured ? (
        <Card>
          <CardHeader>
            <CardTitle>Database is not configured</CardTitle>
            <CardDescription>
              Connect the development Supabase project before managing applications.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {loadError ? (
        <Card>
          <CardHeader>
            <CardTitle>Unable to load applications</CardTitle>
            <CardDescription>{loadError}</CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {mode === "new" && canManageApplications ? (
        <Card>
          <CardHeader>
            <CardTitle>New application</CardTitle>
            <CardDescription>
              Search for an existing applicant first. Create a new applicant only when no match
              exists.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <form
              className="flex flex-wrap items-end gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                const form = event.currentTarget;
                const value = new FormData(form).get("applicantSearch");
                router.push(
                  hrefFor({
                    applicantSearch: typeof value === "string" ? value : "",
                  }),
                );
                setMode("new");
              }}
            >
              <div className="min-w-[240px] flex-1 space-y-1">
                <label htmlFor="applicantSearch" className="text-xs font-semibold uppercase tracking-wide">
                  Search applicant (name, email, mobile)
                </label>
                <Input
                  id="applicantSearch"
                  name="applicantSearch"
                  defaultValue={filters.applicantSearch}
                  placeholder="e.g. 98765 or name@email.com"
                />
              </div>
              <Button type="submit" variant="outline">
                Search
              </Button>
            </form>

            {filters.applicantSearch ? (
              <div className="space-y-3">
                <p className="text-sm font-semibold">Matching applicants</p>
                {searchedApplicants.length === 0 ? (
                  <p className="text-sm text-[var(--issm-muted)]">
                    No matching ACTIVE applicants. Create a new applicant to continue.
                  </p>
                ) : (
                  <ul className="divide-y divide-[var(--issm-border)] rounded border border-[var(--issm-border)]">
                    {searchedApplicants.map((applicant) => (
                      <li
                        key={applicant.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-3 py-2"
                      >
                        <div>
                          <p className="font-semibold">
                            {admissionApplicantDisplayName(applicant)}
                          </p>
                          <p className="text-sm text-[var(--issm-muted)]">
                            {applicant.email} · {applicant.mobile}
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant={selectedApplicant?.id === applicant.id ? "default" : "outline"}
                          onClick={() => {
                            setSelectedApplicant(applicant);
                            setCreateApplicantOpen(false);
                          }}
                        >
                          Use existing
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setCreateApplicantOpen(true);
                    setSelectedApplicant(null);
                  }}
                >
                  Create new applicant
                </Button>
              </div>
            ) : (
              <p className="text-sm text-[var(--issm-muted)]">
                Enter a search term to look up existing applicants before creating a new identity.
              </p>
            )}

            {createApplicantOpen ? (
              <form action={createApplicantFormAction} className="space-y-3 rounded border border-[var(--issm-border)] p-4">
                <input type="hidden" name="institutionId" value={institutionId} />
                <p className="font-semibold">Create applicant</p>
                <div className="grid gap-3 md:grid-cols-3">
                  <div className="space-y-1">
                    <label htmlFor="firstName" className="text-xs font-semibold uppercase">
                      First name
                    </label>
                    <Input id="firstName" name="firstName" required />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="middleName" className="text-xs font-semibold uppercase">
                      Middle name
                    </label>
                    <Input id="middleName" name="middleName" />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="lastName" className="text-xs font-semibold uppercase">
                      Last name
                    </label>
                    <Input id="lastName" name="lastName" required />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="email" className="text-xs font-semibold uppercase">
                      Email
                    </label>
                    <Input id="email" name="email" type="email" required />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="mobile" className="text-xs font-semibold uppercase">
                      Mobile
                    </label>
                    <Input id="mobile" name="mobile" required />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="alternateMobile" className="text-xs font-semibold uppercase">
                      Alternate mobile
                    </label>
                    <Input id="alternateMobile" name="alternateMobile" />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="dateOfBirth" className="text-xs font-semibold uppercase">
                      Date of birth
                    </label>
                    <Input id="dateOfBirth" name="dateOfBirth" type="date" />
                  </div>
                </div>
                {createApplicantResult && !createApplicantResult.ok ? (
                  <p className="text-sm text-red-700" role="alert">
                    {createApplicantResult.message}
                  </p>
                ) : null}
                <Button type="submit" disabled={createApplicantPending}>
                  {createApplicantPending ? "Saving…" : "Save applicant"}
                </Button>
              </form>
            ) : null}

            {selectedApplicant ? (
              <form action={createAppFormAction} className="space-y-3 rounded border border-[var(--issm-border)] p-4">
                <input type="hidden" name="institutionId" value={institutionId} />
                <input type="hidden" name="applicantId" value={selectedApplicant.id} />
                <p className="font-semibold">
                  Create draft for {admissionApplicantDisplayName(selectedApplicant)}
                </p>
                <p className="text-sm text-[var(--issm-muted)]">
                  {selectedApplicant.email} · {selectedApplicant.mobile}
                </p>
                <div className="space-y-1">
                  <label htmlFor="admissionProgramOfferingId" className="text-xs font-semibold uppercase">
                    Programme offering
                  </label>
                  <select
                    id="admissionProgramOfferingId"
                    name="admissionProgramOfferingId"
                    required
                    className="h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                    defaultValue=""
                  >
                    <option value="" disabled>
                      Select an OPEN offering
                    </option>
                    {openOfferings.map((offering) => (
                      <option key={offering.id} value={offering.id}>
                        {offering.label}
                      </option>
                    ))}
                  </select>
                </div>
                {openOfferings.length === 0 ? (
                  <p className="text-sm text-[var(--issm-muted)]">
                    No OPEN programme offerings are available. Open an offering in Admissions Setup
                    first.
                  </p>
                ) : null}
                {createAppResult && !createAppResult.ok ? (
                  <p className="text-sm text-red-700" role="alert">
                    {createAppResult.message}
                  </p>
                ) : null}
                <Button type="submit" disabled={createAppPending || openOfferings.length === 0}>
                  {createAppPending ? "Creating…" : "Create draft application"}
                </Button>
              </form>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Filters</CardTitle>
              <CardDescription>
                Search by application ID, applicant, email, mobile, or programme.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                className="grid gap-3 md:grid-cols-2 lg:grid-cols-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  const formData = new FormData(event.currentTarget);
                  router.push(
                    hrefFor({
                      search: String(formData.get("search") ?? ""),
                      status: String(formData.get("status") ?? "ALL"),
                      cycleId: String(formData.get("cycleId") ?? ""),
                      intakeId: String(formData.get("intakeId") ?? ""),
                      programmeId: String(formData.get("programmeId") ?? ""),
                      page: 1,
                    }),
                  );
                }}
              >
                <div className="space-y-1 md:col-span-2 lg:col-span-3">
                  <label htmlFor="search" className="text-xs font-semibold uppercase">
                    Search
                  </label>
                  <Input id="search" name="search" defaultValue={filters.search} />
                </div>
                <div className="space-y-1">
                  <label htmlFor="status" className="text-xs font-semibold uppercase">
                    Status
                  </label>
                  <select
                    id="status"
                    name="status"
                    defaultValue={filters.status}
                    className="h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                  >
                    <option value="ALL">All</option>
                    {ADMISSION_APPLICATION_STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {ADMISSION_APPLICATION_STATUS_LABELS[status]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="cycleId" className="text-xs font-semibold uppercase">
                    Cycle
                  </label>
                  <select
                    id="cycleId"
                    name="cycleId"
                    defaultValue={filters.cycleId}
                    className="h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                  >
                    <option value="">All cycles</option>
                    {cycles.map((cycle) => (
                      <option key={cycle.id} value={cycle.id}>
                        {cycle.code} — {cycle.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="intakeId" className="text-xs font-semibold uppercase">
                    Intake
                  </label>
                  <select
                    id="intakeId"
                    name="intakeId"
                    defaultValue={filters.intakeId}
                    className="h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                  >
                    <option value="">All intakes</option>
                    {filteredIntakes.map((intake) => (
                      <option key={intake.id} value={intake.id}>
                        {intake.code} — {intake.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="programmeId" className="text-xs font-semibold uppercase">
                    Programme
                  </label>
                  <select
                    id="programmeId"
                    name="programmeId"
                    defaultValue={filters.programmeId}
                    className="h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                  >
                    <option value="">All programmes</option>
                    {programmes.map((programme) => (
                      <option key={programme.id} value={programme.id}>
                        {programme.code} — {programme.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-end gap-2 md:col-span-2 lg:col-span-3">
                  <Button type="submit">Apply filters</Button>
                  <Button type="button" variant="outline" asChild>
                    <Link href={BASE}>Reset</Link>
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Applications</CardTitle>
              <CardDescription>
                {total} record{total === 1 ? "" : "s"} · page {page} of {totalPages}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {applications.length === 0 ? (
                <p className="text-sm text-[var(--issm-muted)]">
                  No applications match the current filters.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-full text-left text-sm">
                    <thead className="border-b border-[var(--issm-border)] text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">
                      <tr>
                        <th className="px-2 py-2 font-semibold">Application</th>
                        <th className="px-2 py-2 font-semibold">Applicant</th>
                        <th className="hidden px-2 py-2 font-semibold md:table-cell">Programme</th>
                        <th className="hidden px-2 py-2 font-semibold lg:table-cell">Intake</th>
                        <th className="px-2 py-2 font-semibold">Status</th>
                        <th className="px-2 py-2 font-semibold">Stage</th>
                        <th className="hidden px-2 py-2 font-semibold xl:table-cell">Next</th>
                        <th className="hidden px-2 py-2 font-semibold sm:table-cell">Updated</th>
                        <th className="px-2 py-2 font-semibold">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {applications.map((row) => {
                        const stage = listStagePresentation(row.status);
                        return (
                        <tr key={row.id} className="border-b border-[var(--issm-border)]">
                          <td className="px-2 py-2 font-mono text-xs">{row.application_number}</td>
                          <td className="px-2 py-2">
                            <Link
                              href={`/admissions/applicants/${row.applicant_id}`}
                              className="font-semibold text-[var(--issm-ink)] no-underline hover:underline"
                            >
                              {admissionApplicantDisplayName({
                                first_name: row.applicant_first_name,
                                middle_name: row.applicant_middle_name,
                                last_name: row.applicant_last_name,
                              })}
                            </Link>
                            <span className="mt-0.5 block text-[10px] text-[var(--issm-muted)] md:hidden">
                              {row.programme_code}
                            </span>
                          </td>
                          <td className="hidden px-2 py-2 text-[11px] md:table-cell">
                            {row.programme_code} — {row.programme_name}
                          </td>
                          <td className="hidden px-2 py-2 text-[11px] lg:table-cell">
                            {row.intake_name}
                            <div className="text-[10px] text-[var(--issm-muted)]">{row.cycle_name}</div>
                          </td>
                          <td className="px-2 py-2">
                            <StatusBadge status={row.status} />
                          </td>
                          <td className="px-2 py-2 text-[11px] font-semibold">{stage.currentStage}</td>
                          <td className="hidden px-2 py-2 text-[11px] text-[var(--issm-muted)] xl:table-cell">
                            {stage.nextAction}
                          </td>
                          <td className="hidden px-2 py-2 text-[11px] sm:table-cell">
                            {row.status === "SUBMITTED"
                              ? formatDate(row.submitted_at)
                              : formatDate(row.updated_at ?? row.created_at)}
                          </td>
                          <td className="px-2 py-2">
                            <div className="flex flex-wrap gap-1">
                              <Button asChild size="sm" variant="outline">
                                <Link href={`${BASE}/${row.id}`}>Open</Link>
                              </Button>
                              {canManageApplications && row.status !== "CANCELLED" ? (
                                <form
                                  action={async (formData) => {
                                    await cancelApplicationAction(formData);
                                  }}
                                >
                                  <input type="hidden" name="institutionId" value={institutionId} />
                                  <input type="hidden" name="id" value={row.id} />
                                  <Button type="submit" size="sm" variant="ghost">
                                    Cancel
                                  </Button>
                                </form>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              {totalPages > 1 ? (
                <div className="mt-4 flex gap-2">
                  {page > 1 ? (
                    <Button asChild variant="outline" size="sm">
                      <Link href={hrefFor({ page: page - 1 })}>Previous</Link>
                    </Button>
                  ) : null}
                  {page < totalPages ? (
                    <Button asChild variant="outline" size="sm">
                      <Link href={hrefFor({ page: page + 1 })}>Next</Link>
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
