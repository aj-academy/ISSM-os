"use client";

import { useActionState, useState } from "react";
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
  createAdmissionCycleAction,
  createAdmissionIntakeAction,
  createAdmissionProgramOfferingAction,
  setAdmissionCycleStatusAction,
  setAdmissionIntakeStatusAction,
  setAdmissionProgramOfferingStatusAction,
  updateAdmissionCycleAction,
  updateAdmissionIntakeAction,
  updateAdmissionProgramOfferingAction,
  type AdmissionsMastersActionResult,
} from "@/server/actions/admissions-masters";
import {
  ADMISSION_CYCLE_STATUS_LABELS,
  ADMISSION_CYCLE_STATUSES,
  ADMISSION_CYCLE_TRANSITIONS,
  ADMISSION_INTAKE_STATUS_LABELS,
  ADMISSION_INTAKE_STATUSES,
  ADMISSION_INTAKE_TRANSITIONS,
  ADMISSION_PROGRAM_OFFERING_STATUS_LABELS,
  ADMISSION_PROGRAM_OFFERING_STATUSES,
  ADMISSION_PROGRAM_OFFERING_TRANSITIONS,
  type AdmissionCycle,
  type AdmissionCycleStatus,
  type AdmissionIntake,
  type AdmissionIntakeStatus,
  type AdmissionProgramOfferingListItem,
  type AdmissionProgramOfferingStatus,
  type CanonicalProgrammeOption,
} from "@/types/admissions";
import { AdmissionsPageHeader, AdmissionsStatusBadge } from "@/components/admissions/ui";

const BASE = "/admissions/settings";

function toLocalInputValue(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function StatusBadge({ label }: { label: string }) {
  return <AdmissionsStatusBadge label={label} />;
}

export function AdmissionsSetupWorkspace({
  cycles,
  intakes,
  offerings,
  programmes,
  selectedCycleId,
  selectedIntakeId,
  institutionId,
  configured,
  loadError,
  roleLabel,
}: {
  cycles: AdmissionCycle[];
  intakes: AdmissionIntake[];
  offerings: AdmissionProgramOfferingListItem[];
  programmes: CanonicalProgrammeOption[];
  selectedCycleId: string;
  selectedIntakeId: string;
  institutionId: string;
  configured: boolean;
  loadError?: string;
  roleLabel: string;
}) {
  const router = useRouter();
  const selectedCycle = cycles.find((cycle) => cycle.id === selectedCycleId) ?? null;
  const selectedIntake = intakes.find((intake) => intake.id === selectedIntakeId) ?? null;

  const [cycleMode, setCycleMode] = useState<"list" | "create" | "edit">("list");
  const [editingCycle, setEditingCycle] = useState<AdmissionCycle | null>(null);
  const [intakeMode, setIntakeMode] = useState<"list" | "create" | "edit">("list");
  const [editingIntake, setEditingIntake] = useState<AdmissionIntake | null>(null);
  const [offeringMode, setOfferingMode] = useState<"list" | "create" | "edit">("list");
  const [editingOffering, setEditingOffering] = useState<AdmissionProgramOfferingListItem | null>(
    null,
  );

  const cycleAction = cycleMode === "edit" ? updateAdmissionCycleAction : createAdmissionCycleAction;
  const [cycleResult, cycleFormAction, cyclePending] = useActionState(
    async (_prev: AdmissionsMastersActionResult | null, formData: FormData) => {
      const result = await cycleAction(formData);
      if (result.ok) {
        setCycleMode("list");
        setEditingCycle(null);
        router.refresh();
      }
      return result;
    },
    null,
  );

  const intakeAction =
    intakeMode === "edit" ? updateAdmissionIntakeAction : createAdmissionIntakeAction;
  const [intakeResult, intakeFormAction, intakePending] = useActionState(
    async (_prev: AdmissionsMastersActionResult | null, formData: FormData) => {
      const result = await intakeAction(formData);
      if (result.ok) {
        setIntakeMode("list");
        setEditingIntake(null);
        router.refresh();
      }
      return result;
    },
    null,
  );

  const offeringAction =
    offeringMode === "edit"
      ? updateAdmissionProgramOfferingAction
      : createAdmissionProgramOfferingAction;
  const [offeringResult, offeringFormAction, offeringPending] = useActionState(
    async (_prev: AdmissionsMastersActionResult | null, formData: FormData) => {
      const result = await offeringAction(formData);
      if (result.ok) {
        setOfferingMode("list");
        setEditingOffering(null);
        router.refresh();
      }
      return result;
    },
    null,
  );

  function hrefFor(next: { cycleId?: string; intakeId?: string }) {
    const params = new URLSearchParams();
    const cycleId = next.cycleId ?? selectedCycleId;
    const intakeId = next.intakeId ?? selectedIntakeId;
    if (cycleId) params.set("cycleId", cycleId);
    if (intakeId) params.set("intakeId", intakeId);
    const query = params.toString();
    return query ? `${BASE}?${query}` : BASE;
  }

  async function runStatus(
    action: (formData: FormData) => Promise<AdmissionsMastersActionResult>,
    id: string,
    status: string,
    confirmArchive: boolean,
  ) {
    if (confirmArchive && status === "ARCHIVED") {
      const ok = window.confirm("Archive this record? Archiving cannot be undone from Setup.");
      if (!ok) return;
    }
    const formData = new FormData();
    formData.set("id", id);
    formData.set("status", status);
    formData.set("institutionId", institutionId);
    await action(formData);
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <AdmissionsPageHeader
        title="Admissions Setup"
        description={`Configure cycles, intakes, and programme offerings · ${roleLabel}`}
      />

      {!configured ? (
        <Card>
          <CardHeader>
            <CardTitle>Database is not configured</CardTitle>
            <CardDescription>
              Admissions Setup is ready in code. Connect the development Supabase project and apply
              Phase 1–2B Admissions migrations before entering masters data.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {configured && loadError ? (
        <Card>
          <CardHeader>
            <CardTitle>Unable to load Admissions Setup</CardTitle>
            <CardDescription>{loadError}</CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Admission Cycles</CardTitle>
          <CardDescription>
            Institution-scoped admission years. Signed in as {roleLabel}. Soft archive only — no
            hard delete.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={() => {
                setCycleMode("create");
                setEditingCycle(null);
              }}
            >
              Create cycle
            </Button>
          </div>

          {cycleMode !== "list" ? (
            <form action={cycleFormAction} className="grid gap-3 rounded border border-[var(--issm-border)] p-4 sm:grid-cols-2">
              <input type="hidden" name="institutionId" value={institutionId} />
              {editingCycle ? <input type="hidden" name="id" value={editingCycle.id} /> : null}
              <div>
                <label className="mb-1 block text-xs font-semibold" htmlFor="cycle-code">
                  Code
                </label>
                <Input
                  id="cycle-code"
                  name="code"
                  defaultValue={editingCycle?.code ?? ""}
                  required
                  disabled={cyclePending}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold" htmlFor="cycle-name">
                  Name
                </label>
                <Input
                  id="cycle-name"
                  name="name"
                  defaultValue={editingCycle?.name ?? ""}
                  required
                  disabled={cyclePending}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold" htmlFor="cycle-year">
                  Academic year label
                </label>
                <Input
                  id="cycle-year"
                  name="academicYearLabel"
                  defaultValue={editingCycle?.academic_year_label ?? ""}
                  required
                  disabled={cyclePending}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold" htmlFor="cycle-starts">
                  Starts on
                </label>
                <Input
                  id="cycle-starts"
                  type="date"
                  name="startsOn"
                  defaultValue={editingCycle?.starts_on ?? ""}
                  required
                  disabled={cyclePending}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold" htmlFor="cycle-ends">
                  Ends on
                </label>
                <Input
                  id="cycle-ends"
                  type="date"
                  name="endsOn"
                  defaultValue={editingCycle?.ends_on ?? ""}
                  required
                  disabled={cyclePending}
                />
              </div>
              <div className="flex items-end gap-2 sm:col-span-2">
                <Button type="submit" disabled={cyclePending}>
                  {cyclePending ? "Saving…" : cycleMode === "edit" ? "Save cycle" : "Create cycle"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={cyclePending}
                  onClick={() => {
                    setCycleMode("list");
                    setEditingCycle(null);
                  }}
                >
                  Cancel
                </Button>
              </div>
              {cycleResult ? (
                <p
                  className="sm:col-span-2 text-sm"
                  role={cycleResult.ok ? "status" : "alert"}
                >
                  {cycleResult.message}
                </p>
              ) : null}
            </form>
          ) : null}

          {cycles.length === 0 ? (
            <p className="text-sm text-[var(--issm-muted)]">No admission cycles yet.</p>
          ) : (
            <div className="space-y-3">
              {cycles.map((cycle) => (
                <div
                  key={cycle.id}
                  className="flex flex-col gap-3 rounded border border-[var(--issm-border)] p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold">{cycle.name}</p>
                      <StatusBadge label={ADMISSION_CYCLE_STATUS_LABELS[cycle.status]} />
                    </div>
                    <p className="text-xs text-[var(--issm-muted)]">
                      {cycle.code} · {cycle.academic_year_label} · {cycle.starts_on} → {cycle.ends_on}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button asChild variant="outline" size="sm">
                      <Link href={hrefFor({ cycleId: cycle.id, intakeId: "" })}>Select</Link>
                    </Button>
                    {cycle.status !== "ARCHIVED" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setEditingCycle(cycle);
                          setCycleMode("edit");
                        }}
                      >
                        Edit
                      </Button>
                    ) : null}
                    {ADMISSION_CYCLE_TRANSITIONS[cycle.status].map((status) => (
                      <Button
                        key={status}
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          runStatus(
                            setAdmissionCycleStatusAction,
                            cycle.id,
                            status,
                            true,
                          )
                        }
                      >
                        {ADMISSION_CYCLE_STATUS_LABELS[status as AdmissionCycleStatus]}
                      </Button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Intakes</CardTitle>
          <CardDescription>
            {selectedCycle
              ? `Intakes for ${selectedCycle.name} (${selectedCycle.code}).`
              : "Select a cycle to manage intakes."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!selectedCycle ? (
            <p className="text-sm text-[var(--issm-muted)]">Choose a cycle above to continue.</p>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  disabled={selectedCycle.status === "ARCHIVED"}
                  onClick={() => {
                    setIntakeMode("create");
                    setEditingIntake(null);
                  }}
                >
                  Create intake
                </Button>
              </div>

              {intakeMode !== "list" ? (
                <form
                  action={intakeFormAction}
                  className="grid gap-3 rounded border border-[var(--issm-border)] p-4 sm:grid-cols-2"
                >
                  <input type="hidden" name="institutionId" value={institutionId} />
                  <input type="hidden" name="admissionCycleId" value={selectedCycle.id} />
                  {editingIntake ? <input type="hidden" name="id" value={editingIntake.id} /> : null}
                  <div>
                    <label className="mb-1 block text-xs font-semibold" htmlFor="intake-code">
                      Code
                    </label>
                    <Input
                      id="intake-code"
                      name="code"
                      defaultValue={editingIntake?.code ?? ""}
                      required
                      disabled={intakePending}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold" htmlFor="intake-name">
                      Name
                    </label>
                    <Input
                      id="intake-name"
                      name="name"
                      defaultValue={editingIntake?.name ?? ""}
                      required
                      disabled={intakePending}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold" htmlFor="intake-starts">
                      Starts on
                    </label>
                    <Input
                      id="intake-starts"
                      type="date"
                      name="startsOn"
                      defaultValue={editingIntake?.starts_on ?? selectedCycle.starts_on}
                      required
                      disabled={intakePending}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold" htmlFor="intake-ends">
                      Ends on
                    </label>
                    <Input
                      id="intake-ends"
                      type="date"
                      name="endsOn"
                      defaultValue={editingIntake?.ends_on ?? selectedCycle.ends_on}
                      required
                      disabled={intakePending}
                    />
                  </div>
                  <div className="flex items-end gap-2 sm:col-span-2">
                    <Button type="submit" disabled={intakePending}>
                      {intakePending
                        ? "Saving…"
                        : intakeMode === "edit"
                          ? "Save intake"
                          : "Create intake"}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={intakePending}
                      onClick={() => {
                        setIntakeMode("list");
                        setEditingIntake(null);
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                  {intakeResult ? (
                    <p className="sm:col-span-2 text-sm" role={intakeResult.ok ? "status" : "alert"}>
                      {intakeResult.message}
                    </p>
                  ) : null}
                </form>
              ) : null}

              {intakes.length === 0 ? (
                <p className="text-sm text-[var(--issm-muted)]">No intakes for this cycle yet.</p>
              ) : (
                <div className="space-y-3">
                  {intakes.map((intake) => (
                    <div
                      key={intake.id}
                      className="flex flex-col gap-3 rounded border border-[var(--issm-border)] p-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold">{intake.name}</p>
                          <StatusBadge label={ADMISSION_INTAKE_STATUS_LABELS[intake.status]} />
                        </div>
                        <p className="text-xs text-[var(--issm-muted)]">
                          {intake.code} · {intake.starts_on} → {intake.ends_on}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button asChild variant="outline" size="sm">
                          <Link href={hrefFor({ cycleId: selectedCycle.id, intakeId: intake.id })}>
                            Select
                          </Link>
                        </Button>
                        {intake.status !== "ARCHIVED" ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setEditingIntake(intake);
                              setIntakeMode("edit");
                            }}
                          >
                            Edit
                          </Button>
                        ) : null}
                        {ADMISSION_INTAKE_TRANSITIONS[intake.status].map((status) => (
                          <Button
                            key={status}
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              runStatus(
                                setAdmissionIntakeStatusAction,
                                intake.id,
                                status,
                                true,
                              )
                            }
                          >
                            {ADMISSION_INTAKE_STATUS_LABELS[status as AdmissionIntakeStatus]}
                          </Button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Program Offerings</CardTitle>
          <CardDescription>
            {selectedIntake
              ? `Canonical programme mappings for ${selectedIntake.name}.`
              : "Select an intake to manage programme offerings."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!selectedIntake ? (
            <p className="text-sm text-[var(--issm-muted)]">Choose an intake above to continue.</p>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  disabled={selectedIntake.status === "ARCHIVED" || programmes.length === 0}
                  onClick={() => {
                    setOfferingMode("create");
                    setEditingOffering(null);
                  }}
                >
                  Create programme offering
                </Button>
              </div>

              {programmes.length === 0 ? (
                <p className="text-sm text-[var(--issm-muted)]">
                  No active canonical programmes are available for this institution.
                </p>
              ) : null}

              {offeringMode !== "list" ? (
                <form
                  action={offeringFormAction}
                  className="grid gap-3 rounded border border-[var(--issm-border)] p-4 sm:grid-cols-2"
                >
                  <input type="hidden" name="institutionId" value={institutionId} />
                  <input type="hidden" name="admissionIntakeId" value={selectedIntake.id} />
                  {editingOffering ? (
                    <input type="hidden" name="id" value={editingOffering.id} />
                  ) : null}
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-semibold" htmlFor="offering-programme">
                      Canonical programme
                    </label>
                    <select
                      id="offering-programme"
                      name="programmeId"
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                      defaultValue={editingOffering?.programme_id ?? ""}
                      required
                      disabled={offeringPending}
                    >
                      <option value="">Select programme</option>
                      {programmes.map((programme) => (
                        <option key={programme.id} value={programme.id}>
                          {programme.code} — {programme.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold" htmlFor="offering-opens">
                      Applications open
                    </label>
                    <Input
                      id="offering-opens"
                      type="datetime-local"
                      name="applicationOpensAt"
                      defaultValue={
                        editingOffering
                          ? toLocalInputValue(editingOffering.application_opens_at)
                          : ""
                      }
                      required
                      disabled={offeringPending}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold" htmlFor="offering-closes">
                      Applications close
                    </label>
                    <Input
                      id="offering-closes"
                      type="datetime-local"
                      name="applicationClosesAt"
                      defaultValue={
                        editingOffering
                          ? toLocalInputValue(editingOffering.application_closes_at)
                          : ""
                      }
                      required
                      disabled={offeringPending}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold" htmlFor="offering-seats">
                      Seat capacity
                    </label>
                    <Input
                      id="offering-seats"
                      type="number"
                      min={1}
                      step={1}
                      name="seatCapacity"
                      defaultValue={editingOffering?.seat_capacity ?? 1}
                      required
                      disabled={offeringPending}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold" htmlFor="offering-waitlist">
                      Waitlist capacity
                    </label>
                    <Input
                      id="offering-waitlist"
                      type="number"
                      min={0}
                      step={1}
                      name="waitlistCapacity"
                      defaultValue={editingOffering?.waitlist_capacity ?? 0}
                      required
                      disabled={offeringPending}
                    />
                  </div>
                  <div className="flex items-end gap-2 sm:col-span-2">
                    <Button type="submit" disabled={offeringPending}>
                      {offeringPending
                        ? "Saving…"
                        : offeringMode === "edit"
                          ? "Save offering"
                          : "Create offering"}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={offeringPending}
                      onClick={() => {
                        setOfferingMode("list");
                        setEditingOffering(null);
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                  {offeringResult ? (
                    <p
                      className="sm:col-span-2 text-sm"
                      role={offeringResult.ok ? "status" : "alert"}
                    >
                      {offeringResult.message}
                    </p>
                  ) : null}
                </form>
              ) : null}

              {offerings.length === 0 ? (
                <p className="text-sm text-[var(--issm-muted)]">
                  No programme offerings for this intake yet.
                </p>
              ) : (
                <div className="space-y-3">
                  {offerings.map((offering) => (
                    <div
                      key={offering.id}
                      className="flex flex-col gap-3 rounded border border-[var(--issm-border)] p-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold">
                            {offering.programme_code} — {offering.programme_name}
                          </p>
                          <StatusBadge
                            label={ADMISSION_PROGRAM_OFFERING_STATUS_LABELS[offering.status]}
                          />
                        </div>
                        <p className="text-xs text-[var(--issm-muted)]">
                          Seats {offering.seat_capacity} · Waitlist {offering.waitlist_capacity} ·{" "}
                          {new Date(offering.application_opens_at).toLocaleString()} →{" "}
                          {new Date(offering.application_closes_at).toLocaleString()}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {offering.status !== "ARCHIVED" ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setEditingOffering(offering);
                              setOfferingMode("edit");
                            }}
                          >
                            Edit
                          </Button>
                        ) : null}
                        {ADMISSION_PROGRAM_OFFERING_TRANSITIONS[offering.status].map((status) => (
                          <Button
                            key={status}
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              runStatus(
                                setAdmissionProgramOfferingStatusAction,
                                offering.id,
                                status,
                                true,
                              )
                            }
                          >
                            {
                              ADMISSION_PROGRAM_OFFERING_STATUS_LABELS[
                                status as AdmissionProgramOfferingStatus
                              ]
                            }
                          </Button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <p className="sr-only">
        Status vocabularies: {ADMISSION_CYCLE_STATUSES.join(",")},{" "}
        {ADMISSION_INTAKE_STATUSES.join(",")}, {ADMISSION_PROGRAM_OFFERING_STATUSES.join(",")}
      </p>
    </div>
  );
}
