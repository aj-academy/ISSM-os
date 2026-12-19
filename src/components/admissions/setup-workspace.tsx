"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";

import { useActionState, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useIssmConfirm } from "@/components/feedback/issm-confirm-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import {
  AdmissionsPageHeader,
  AdmissionsStatusBadge,
  AdmissionsSectionCard,
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsModal,
} from "@/components/admissions/ui";
import { SetupStatusMoreMenu } from "@/components/admissions/setup-status-more-menu";

const BASE = "/admissions/settings";

export type SetupMastersSection = "cycles" | "intakes" | "offerings";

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
  section = "all",
  embedded = false,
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
  /** When set (or via "all"), controls which masters section(s) render. */
  section?: SetupMastersSection | "all";
  /** Hub panel mode: hide page chrome and long intro copy. */
  embedded?: boolean;
}) {
  const router = useRouter();
  const { report } = useGuardedMutation();
  const { confirm } = useIssmConfirm();
  const selectedCycle = cycles.find((cycle) => cycle.id === selectedCycleId) ?? null;
  const selectedIntake = intakes.find((intake) => intake.id === selectedIntakeId) ?? null;
  const showCycles = section === "all" || section === "cycles";
  const showIntakes = section === "all" || section === "intakes";
  const showOfferings = section === "all" || section === "offerings";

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
  useActionResultToast(cycleResult);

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
  useActionResultToast(intakeResult);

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
  useActionResultToast(offeringResult);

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
      const ok = await confirm({
        action: "DELETE",
        title: "Archive this record?",
        message: "Are you sure you want to delete this record?",
        consequence: "Archiving cannot be undone from Setup.",
        confirmLabel: "Archive",
      });
      if (!ok) return;
    }
    const formData = new FormData();
    formData.set("id", id);
    formData.set("status", status);
    formData.set("institutionId", institutionId);
    const result = await action(formData);
    report(result);
    router.refresh();
  }

  return (
    <div className={embedded ? "space-y-4" : "space-y-6"}>
      {!embedded ? (
        <AdmissionsPageHeader
          title="Admissions Setup"
          description={`Configure cycles, intakes, and programme offerings · ${roleLabel}`}
        />
      ) : null}

      {!configured ? (
        <AdmissionsEmptyState
          title="Database is not configured"
          description="Connect the development Supabase project and apply Admissions migrations before entering masters data."
        />
      ) : null}

      {configured && loadError ? (
        <AdmissionsErrorState title="Unable to load Admissions Setup" description={loadError} />
      ) : null}

      {showCycles ? (
        <AdmissionsSectionCard title="Admission Cycles">
          <div className="space-y-4">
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

            <AdmissionsModal
              open={cycleMode !== "list"}
              onClose={() => {
                setCycleMode("list");
                setEditingCycle(null);
              }}
              title={cycleMode === "edit" ? "Edit cycle" : "Create cycle"}
              size="lg"
              footer={
                <>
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
                  <Button type="submit" form="setup-cycle-form" disabled={cyclePending}>
                    {cyclePending ? "Saving…" : cycleMode === "edit" ? "Save cycle" : "Create cycle"}
                  </Button>
                </>
              }
            >
              <form data-issm-confirm="save" id="setup-cycle-form" action={cycleFormAction} className="grid gap-3 sm:grid-cols-2">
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
                    disabled={cyclePending}
                  />
                </div>
                {cycleResult ? (
                  <p className="sm:col-span-2 text-sm" role={cycleResult.ok ? "status" : "alert"}>
                    {cycleResult.message}
                  </p>
                ) : null}
              </form>
            </AdmissionsModal>

            {cycles.length === 0 ? (
              <AdmissionsEmptyState
                title="No admission cycles yet"
                description="Create the first cycle to start configuring intakes and programme offerings."
              />
            ) : (
              <div className="space-y-3">
                {cycles.map((cycle) => (
                  <div
                    key={cycle.id}
                    className="flex flex-col gap-3 rounded-lg border border-[var(--issm-line)] p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="m-0 break-words font-semibold text-[var(--issm-ink)]">
                          {cycle.name}
                        </p>
                        <StatusBadge label={ADMISSION_CYCLE_STATUS_LABELS[cycle.status]} />
                      </div>
                      <p className="m-0 text-xs text-[var(--issm-muted)]">
                        {cycle.code} · {cycle.academic_year_label} ·{" "}
                        {cycle.starts_on ?? "Not set"} → {cycle.ends_on ?? "Not set"}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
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
                      <SetupStatusMoreMenu
                        label={cycle.name}
                        actions={ADMISSION_CYCLE_TRANSITIONS[cycle.status].map((status) => ({
                          key: status,
                          label: ADMISSION_CYCLE_STATUS_LABELS[status as AdmissionCycleStatus],
                          onSelect: () =>
                            void runStatus(
                              setAdmissionCycleStatusAction,
                              cycle.id,
                              status,
                              true,
                            ),
                        }))}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </AdmissionsSectionCard>
      ) : null}

      {showIntakes ? (
        <AdmissionsSectionCard
          title="Intakes"
          description={
            selectedCycle
              ? `${selectedCycle.name} · ${selectedCycle.academic_year_label}`
              : "Select a cycle first."
          }
        >
          <div className="space-y-4">
            {!selectedCycle ? (
              <p className="m-0 text-sm text-[var(--issm-muted)]">
                Choose a cycle from Admission Cycles before managing intakes.
              </p>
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

                <AdmissionsModal
                  open={intakeMode !== "list"}
                  onClose={() => {
                    setIntakeMode("list");
                    setEditingIntake(null);
                  }}
                  title={intakeMode === "edit" ? "Edit intake" : "Create intake"}
                  description={`Cycle: ${selectedCycle.name}`}
                  size="lg"
                  footer={
                    <>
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
                      <Button type="submit" form="setup-intake-form" disabled={intakePending}>
                        {intakePending
                          ? "Saving…"
                          : intakeMode === "edit"
                            ? "Save intake"
                            : "Create intake"}
                      </Button>
                    </>
                  }
                >
                  <form data-issm-confirm="save"
                    id="setup-intake-form"
                    action={intakeFormAction}
                    className="grid gap-3 sm:grid-cols-2"
                  >
                    <input type="hidden" name="institutionId" value={institutionId} />
                    <input type="hidden" name="admissionCycleId" value={selectedCycle.id} />
                    {editingIntake ? (
                      <input type="hidden" name="id" value={editingIntake.id} />
                    ) : null}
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
                        defaultValue={editingIntake?.starts_on ?? selectedCycle.starts_on ?? ""}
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
                        defaultValue={editingIntake?.ends_on ?? selectedCycle.ends_on ?? ""}
                        disabled={intakePending}
                      />
                    </div>
                    {intakeResult ? (
                      <p
                        className="sm:col-span-2 text-sm"
                        role={intakeResult.ok ? "status" : "alert"}
                      >
                        {intakeResult.message}
                      </p>
                    ) : null}
                  </form>
                </AdmissionsModal>

                {intakes.length === 0 ? (
                  <p className="m-0 text-sm text-[var(--issm-muted)]">
                    No intakes for this cycle yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {intakes.map((intake) => (
                      <div
                        key={intake.id}
                        className="flex flex-col gap-3 rounded-lg border border-[var(--issm-line)] p-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="m-0 break-words font-semibold">{intake.name}</p>
                            <StatusBadge label={ADMISSION_INTAKE_STATUS_LABELS[intake.status]} />
                          </div>
                          <p className="m-0 text-xs text-[var(--issm-muted)]">
                            {intake.code} · {intake.starts_on ?? "Not set"} →{" "}
                            {intake.ends_on ?? "Not set"}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Button asChild variant="outline" size="sm">
                            <Link
                              href={hrefFor({ cycleId: selectedCycle.id, intakeId: intake.id })}
                            >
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
                          <SetupStatusMoreMenu
                            label={intake.name}
                            actions={ADMISSION_INTAKE_TRANSITIONS[intake.status].map((status) => ({
                              key: status,
                              label:
                                ADMISSION_INTAKE_STATUS_LABELS[status as AdmissionIntakeStatus],
                              onSelect: () =>
                                void runStatus(
                                  setAdmissionIntakeStatusAction,
                                  intake.id,
                                  status,
                                  true,
                                ),
                            }))}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </AdmissionsSectionCard>
      ) : null}

      {showOfferings ? (
        <AdmissionsSectionCard
          title="Program Offerings"
          description={
            selectedIntake
              ? `Intake: ${selectedIntake.name}`
              : "Select an intake first."
          }
        >
          <div className="space-y-4">
            {!selectedIntake ? (
              <p className="m-0 text-sm text-[var(--issm-muted)]">
                Choose an intake before managing programme offerings.
              </p>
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
                  <p className="m-0 text-sm text-[var(--issm-muted)]">
                    No active canonical programmes are available for this institution.
                  </p>
                ) : null}

                <AdmissionsModal
                  open={offeringMode !== "list"}
                  onClose={() => {
                    setOfferingMode("list");
                    setEditingOffering(null);
                  }}
                  title={
                    offeringMode === "edit"
                      ? "Edit programme offering"
                      : "Create programme offering"
                  }
                  description={`Intake: ${selectedIntake.name}`}
                  size="lg"
                  footer={
                    <>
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
                      <Button type="submit" form="setup-offering-form" disabled={offeringPending}>
                        {offeringPending
                          ? "Saving…"
                          : offeringMode === "edit"
                            ? "Save offering"
                            : "Create offering"}
                      </Button>
                    </>
                  }
                >
                  <form data-issm-confirm="save"
                    id="setup-offering-form"
                    action={offeringFormAction}
                    className="grid gap-3 sm:grid-cols-2"
                  >
                    <input type="hidden" name="institutionId" value={institutionId} />
                    <input type="hidden" name="admissionIntakeId" value={selectedIntake.id} />
                    {editingOffering ? (
                      <input type="hidden" name="id" value={editingOffering.id} />
                    ) : null}
                    <div className="sm:col-span-2">
                      <label
                        className="mb-1 block text-xs font-semibold"
                        htmlFor="offering-programme"
                      >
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
                          editingOffering?.application_opens_at
                            ? toLocalInputValue(editingOffering.application_opens_at)
                            : ""
                        }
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
                          editingOffering?.application_closes_at
                            ? toLocalInputValue(editingOffering.application_closes_at)
                            : ""
                        }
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
                        defaultValue={editingOffering?.seat_capacity ?? ""}
                        placeholder="Not configured"
                        disabled={offeringPending}
                      />
                    </div>
                    <div>
                      <label
                        className="mb-1 block text-xs font-semibold"
                        htmlFor="offering-waitlist"
                      >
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
                    {offeringResult ? (
                      <p
                        className="sm:col-span-2 text-sm"
                        role={offeringResult.ok ? "status" : "alert"}
                      >
                        {offeringResult.message}
                      </p>
                    ) : null}
                  </form>
                </AdmissionsModal>

                {offerings.length === 0 ? (
                  <p className="m-0 text-sm text-[var(--issm-muted)]">
                    No programme offerings for this intake yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {offerings.map((offering) => (
                      <div
                        key={offering.id}
                        className="flex flex-col gap-3 rounded-lg border border-[var(--issm-line)] p-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="m-0 break-words font-semibold">
                              {offering.programme_code} — {offering.programme_name}
                            </p>
                            <StatusBadge
                              label={
                                ADMISSION_PROGRAM_OFFERING_STATUS_LABELS[offering.status]
                              }
                            />
                          </div>
                          <p className="m-0 text-xs text-[var(--issm-muted)]">
                            Seats {offering.seat_capacity ?? "Not configured"} · Waitlist{" "}
                            {offering.waitlist_capacity ?? "Not configured"} ·{" "}
                            {offering.application_opens_at
                              ? formatDisplayDateTime(offering.application_opens_at)
                              : "Unscheduled"}{" "}
                            →{" "}
                            {offering.application_closes_at
                              ? formatDisplayDateTime(offering.application_closes_at)
                              : "Unscheduled"}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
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
                          <SetupStatusMoreMenu
                            label={`${offering.programme_code} — ${offering.programme_name}`}
                            actions={ADMISSION_PROGRAM_OFFERING_TRANSITIONS[offering.status].map(
                              (status) => ({
                                key: status,
                                label:
                                  ADMISSION_PROGRAM_OFFERING_STATUS_LABELS[
                                    status as AdmissionProgramOfferingStatus
                                  ],
                                onSelect: () =>
                                  void runStatus(
                                    setAdmissionProgramOfferingStatusAction,
                                    offering.id,
                                    status,
                                    true,
                                  ),
                              }),
                            )}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </AdmissionsSectionCard>
      ) : null}

      <p className="sr-only">
        Status vocabularies: {ADMISSION_CYCLE_STATUSES.join(",")},{" "}
        {ADMISSION_INTAKE_STATUSES.join(",")}, {ADMISSION_PROGRAM_OFFERING_STATUSES.join(",")}
      </p>
    </div>
  );
}
