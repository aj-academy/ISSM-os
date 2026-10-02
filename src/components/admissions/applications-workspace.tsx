"use client";

import { useActionState, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  cancelApplicationAction,
  createApplicantAction,
  createApplicationAction,
  type AdmissionsCrmActionResult,
} from "@/server/actions/admissions-applications";
import { listStagePresentation } from "@/lib/admissions/application-next-action";
import {
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsField,
  AdmissionsPageHeader,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
  admissionsControlClassName,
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
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${dd}/${mm}/${yyyy}`;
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
  const creating = mode === "new";

  return (
    <div className="space-y-4">
      <AdmissionsPageHeader
        title="Applications"
        description={`Operational application desk · ${roleLabel}`}
        actions={
          canManageApplications ? (
            <Button
              type="button"
              size="sm"
              variant={creating ? "outline" : "default"}
              onClick={() => {
                setMode(creating ? "list" : "new");
                setSelectedApplicant(null);
                setCreateApplicantOpen(false);
              }}
            >
              {creating ? "Back to list" : "New application"}
            </Button>
          ) : undefined
        }
      />

      {!configured ? (
        <AdmissionsErrorState
          title="Database is not configured"
          description="Connect Supabase before managing applications."
        />
      ) : null}

      {loadError ? (
        <AdmissionsErrorState
          title="Unable to load applications"
          description="Applications could not be loaded. Check your connection and try again."
          onRetry={() => router.refresh()}
        />
      ) : null}

      {creating && canManageApplications ? (
        <AdmissionsSectionCard
          title="New application"
          description="Search for an existing applicant first. Create a new applicant only when no match exists."
        >
          <div className="space-y-5">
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
              <AdmissionsField
                id="applicantSearch"
                label="Search applicant"
                className="min-w-[240px] flex-1"
                help="Name, email, or mobile"
              >
                <Input
                  id="applicantSearch"
                  name="applicantSearch"
                  defaultValue={filters.applicantSearch}
                  placeholder="e.g. 98765 or name@email.com"
                />
              </AdmissionsField>
              <Button type="submit" variant="outline" size="sm">
                Search
              </Button>
            </form>

            {filters.applicantSearch ? (
              <div className="space-y-3">
                <p className="m-0 text-sm font-semibold text-[var(--issm-ink)]">Matching applicants</p>
                {searchedApplicants.length === 0 ? (
                  <AdmissionsEmptyState
                    title="No matching applicants"
                    description="No ACTIVE applicants match this search. Create a new applicant to continue."
                    className="py-5"
                  />
                ) : (
                  <ul className="m-0 divide-y divide-[var(--issm-line)] rounded-lg border border-[var(--issm-line)] p-0">
                    {searchedApplicants.map((applicant) => (
                      <li
                        key={applicant.id}
                        className="flex list-none flex-wrap items-center justify-between gap-3 px-3 py-2"
                      >
                        <div>
                          <p className="m-0 font-semibold">
                            {admissionApplicantDisplayName(applicant)}
                          </p>
                          <p className="m-0 text-sm text-[var(--issm-muted)]">
                            {applicant.email} · {applicant.mobile}
                          </p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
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
                  size="sm"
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
              <p className="m-0 text-sm text-[var(--issm-muted)]">
                Enter a search term to look up existing applicants before creating a new identity.
              </p>
            )}

            {createApplicantOpen ? (
              <form
                action={createApplicantFormAction}
                className="space-y-3 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)]/50 p-4"
              >
                <input type="hidden" name="institutionId" value={institutionId} />
                <p className="m-0 font-semibold">Create applicant</p>
                <div className="grid gap-3 md:grid-cols-3">
                  <AdmissionsField id="firstName" label="First name" required>
                    <Input id="firstName" name="firstName" required />
                  </AdmissionsField>
                  <AdmissionsField id="middleName" label="Middle name">
                    <Input id="middleName" name="middleName" />
                  </AdmissionsField>
                  <AdmissionsField id="lastName" label="Last name" required>
                    <Input id="lastName" name="lastName" required />
                  </AdmissionsField>
                  <AdmissionsField id="email" label="Email" required>
                    <Input id="email" name="email" type="email" required />
                  </AdmissionsField>
                  <AdmissionsField id="mobile" label="Mobile" required>
                    <Input id="mobile" name="mobile" required />
                  </AdmissionsField>
                  <AdmissionsField id="alternateMobile" label="Alternate mobile">
                    <Input id="alternateMobile" name="alternateMobile" />
                  </AdmissionsField>
                  <AdmissionsField id="dateOfBirth" label="Date of birth">
                    <Input id="dateOfBirth" name="dateOfBirth" type="date" />
                  </AdmissionsField>
                </div>
                {createApplicantResult && !createApplicantResult.ok ? (
                  <AdmissionsErrorState
                    title="Could not create applicant"
                    description={createApplicantResult.message}
                  />
                ) : null}
                <Button type="submit" size="sm" disabled={createApplicantPending}>
                  {createApplicantPending ? "Saving…" : "Save applicant"}
                </Button>
              </form>
            ) : null}

            {selectedApplicant ? (
              <form
                action={createAppFormAction}
                className="space-y-3 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)]/50 p-4"
              >
                <input type="hidden" name="institutionId" value={institutionId} />
                <input type="hidden" name="applicantId" value={selectedApplicant.id} />
                <p className="m-0 font-semibold">
                  Create draft for {admissionApplicantDisplayName(selectedApplicant)}
                </p>
                <p className="m-0 text-sm text-[var(--issm-muted)]">
                  {selectedApplicant.email} · {selectedApplicant.mobile}
                </p>
                <AdmissionsField id="admissionProgramOfferingId" label="Programme offering" required>
                  <select
                    id="admissionProgramOfferingId"
                    name="admissionProgramOfferingId"
                    required
                    className={admissionsControlClassName}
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
                </AdmissionsField>
                {openOfferings.length === 0 ? (
                  <p className="m-0 text-sm text-[var(--issm-muted)]">
                    No OPEN programme offerings are available. Open an offering in Admissions Setup
                    first.
                  </p>
                ) : null}
                {createAppResult && !createAppResult.ok ? (
                  <AdmissionsErrorState
                    title="Could not create application"
                    description={createAppResult.message}
                  />
                ) : null}
                <Button
                  type="submit"
                  size="sm"
                  disabled={createAppPending || openOfferings.length === 0}
                >
                  {createAppPending ? "Creating…" : "Create draft application"}
                </Button>
              </form>
            ) : null}
          </div>
        </AdmissionsSectionCard>
      ) : (
        <>
          <AdmissionsSectionCard inset>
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
              <AdmissionsField id="search" label="Search" className="md:col-span-2 lg:col-span-3">
                <Input
                  id="search"
                  name="search"
                  defaultValue={filters.search}
                  placeholder="Application ID, applicant, email, mobile…"
                />
              </AdmissionsField>
              <AdmissionsField id="status" label="Status">
                <select
                  id="status"
                  name="status"
                  defaultValue={filters.status}
                  className={admissionsControlClassName}
                >
                  <option value="ALL">All</option>
                  {ADMISSION_APPLICATION_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {ADMISSION_APPLICATION_STATUS_LABELS[status]}
                    </option>
                  ))}
                </select>
              </AdmissionsField>
              <AdmissionsField id="cycleId" label="Cycle">
                <select
                  id="cycleId"
                  name="cycleId"
                  defaultValue={filters.cycleId}
                  className={admissionsControlClassName}
                >
                  <option value="">All cycles</option>
                  {cycles.map((cycle) => (
                    <option key={cycle.id} value={cycle.id}>
                      {cycle.code} — {cycle.name}
                    </option>
                  ))}
                </select>
              </AdmissionsField>
              <AdmissionsField id="intakeId" label="Intake">
                <select
                  id="intakeId"
                  name="intakeId"
                  defaultValue={filters.intakeId}
                  className={admissionsControlClassName}
                >
                  <option value="">All intakes</option>
                  {filteredIntakes.map((intake) => (
                    <option key={intake.id} value={intake.id}>
                      {intake.code} — {intake.name}
                    </option>
                  ))}
                </select>
              </AdmissionsField>
              <AdmissionsField id="programmeId" label="Programme">
                <select
                  id="programmeId"
                  name="programmeId"
                  defaultValue={filters.programmeId}
                  className={admissionsControlClassName}
                >
                  <option value="">All programmes</option>
                  {programmes.map((programme) => (
                    <option key={programme.id} value={programme.id}>
                      {programme.code} — {programme.name}
                    </option>
                  ))}
                </select>
              </AdmissionsField>
              <div className="flex items-end gap-2 md:col-span-2 lg:col-span-3">
                <Button type="submit" size="sm">
                  Apply filters
                </Button>
                <Button type="button" size="sm" variant="outline" asChild>
                  <Link href={BASE}>Reset</Link>
                </Button>
              </div>
            </form>
          </AdmissionsSectionCard>

          <AdmissionsSectionCard
            title="Applications"
            description={`${total} record${total === 1 ? "" : "s"} · page ${page} of ${totalPages}`}
          >
            {applications.length === 0 ? (
              <AdmissionsEmptyState
                title="No applications match these filters"
                description="Adjust filters or create a new application to get started."
                action={
                  canManageApplications ? (
                    <Button type="button" size="sm" onClick={() => setMode("new")}>
                      New application
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <AdmissionsDataTable stickyHeader>
                <thead>
                  <tr>
                    <th>Application</th>
                    <th>Applicant</th>
                    <th className="hidden md:table-cell">Programme</th>
                    <th className="hidden lg:table-cell">Intake</th>
                    <th>Status</th>
                    <th>Stage</th>
                    <th className="hidden xl:table-cell">Next</th>
                    <th className="hidden sm:table-cell">Updated</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {applications.map((row) => {
                    const stage = listStagePresentation(row.status);
                    return (
                      <tr key={row.id}>
                        <td className="font-mono text-[11px]">{row.application_number}</td>
                        <td>
                          <Link
                            href={`/admissions/applicants/${row.applicant_id}`}
                            className="block max-w-[11rem] truncate font-semibold text-[var(--issm-ink)] no-underline hover:underline"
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
                        <td className="hidden max-w-[10rem] truncate text-[11px] md:table-cell">
                          {row.programme_code} — {row.programme_name}
                        </td>
                        <td className="hidden text-[11px] lg:table-cell">
                          {row.intake_name}
                          <div className="text-[10px] text-[var(--issm-muted)]">{row.cycle_name}</div>
                        </td>
                        <td>
                          <StatusBadge status={row.status} />
                        </td>
                        <td className="text-[11px] font-semibold">{stage.currentStage}</td>
                        <td className="hidden max-w-[9rem] truncate text-[11px] text-[var(--issm-muted)] xl:table-cell">
                          {stage.nextAction}
                        </td>
                        <td className="hidden whitespace-nowrap text-[11px] sm:table-cell">
                          {row.status === "SUBMITTED"
                            ? formatDate(row.submitted_at)
                            : formatDate(row.updated_at ?? row.created_at)}
                        </td>
                        <td>
                          <div className="flex flex-nowrap items-center gap-1">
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
              </AdmissionsDataTable>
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
          </AdmissionsSectionCard>
        </>
      )}
    </div>
  );
}
