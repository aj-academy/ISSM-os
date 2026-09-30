"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { Pencil } from "lucide-react";
import { PlacementMoreMenu } from "@/components/placement/placement-more-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  PlacementConfirmActionButton,
  PlacementModal,
  PlacementModalFooter,
  PLACEMENT_MODAL_DESTRUCTIVE_BUTTON,
} from "@/components/placement/placement-modal";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  PlacementEmptyState,
  PlacementFeedback,
  PlacementSectionHeading,
  PlacementSummaryStats,
} from "@/components/placement/placement-ui";
import { PlacementOfferStatusBadge } from "@/components/placement/placement-status-badge";
import {
  PlacementTable,
  PLACEMENT_FILTER_SELECT,
  PLACEMENT_ROW_ACTION,
  PLACEMENT_ROW_ACTIONS_CELL,
  PLACEMENT_TD,
  PLACEMENT_TH,
  PLACEMENT_TR_BODY,
} from "@/components/placement/placement-table";
import {
  correctPlacementOfferAction,
  createPlacementOfferAction,
  transitionPlacementOfferAction,
  updatePlacementOfferDraftAction,
  type PlacementActionResult,
} from "@/server/actions/placement";
import {
  PLACEMENT_FINAL_SELECTION_STATUS_LABELS,
  PLACEMENT_OFFER_DECLINE_REASON_CODE_LABELS,
  PLACEMENT_OFFER_EMPLOYMENT_TYPE_LABELS,
  PLACEMENT_OFFER_EMPLOYMENT_TYPES,
  PLACEMENT_OFFER_STATUS_LABELS,
  PLACEMENT_OFFER_STATUSES,
  type PlacementFinalSelectionStatus,
  type PlacementOffer,
  type PlacementOfferEmploymentType,
  type PlacementOfferStatus,
} from "@/types/placement";
import { cn } from "@/lib/utils";

function MutationSuccessWatcher({
  result,
  onSuccess,
}: {
  result: PlacementActionResult | null;
  onSuccess: (message: string) => void;
}) {
  useEffect(() => {
    if (result?.ok) onSuccess(result.message);
  }, [result, onSuccess]);
  return null;
}

type EligibleSource = {
  resultId: string;
  studentId: string;
  registerNumber: string;
  fullName: string;
  selectedRole: string | null;
  selectedLocation: string | null;
};

type ModalKind =
  | null
  | { kind: "create" }
  | { kind: "edit"; offer: PlacementOffer }
  | { kind: "correct"; offer: PlacementOffer }
  | { kind: "withdraw"; offer: PlacementOffer }
  | { kind: "publish"; offer: PlacementOffer };

function formatMoney(value: number | null | undefined, currency: string) {
  if (value == null || !Number.isFinite(value)) return null;
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: currency || "INR",
      maximumFractionDigits: 0,
    }).format(value);
  } catch {
    return `${currency} ${value}`;
  }
}

function compensationSummary(offer: PlacementOffer) {
  const parts: string[] = [];
  const ctc = formatMoney(offer.annual_ctc, offer.currency);
  const stipend = formatMoney(offer.stipend, offer.currency);
  if (ctc) parts.push(`CTC ${ctc}`);
  if (stipend) parts.push(`Stipend ${stipend}`);
  return parts.length > 0 ? parts.join(" · ") : "—";
}

function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  return value.length >= 10 ? value.slice(0, 10) : value;
}

function formatDateTime(value: string | null | undefined) {
  if (!value) return "—";
  try {
    return new Intl.DateTimeFormat("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(value));
  } catch {
    return value;
  }
}

function toDatetimeLocalValue(value: string | null | undefined) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const STATUS_FILTER_OPTIONS: Array<{ value: "ALL" | PlacementOfferStatus; label: string }> = [
  { value: "ALL", label: "All statuses" },
  ...PLACEMENT_OFFER_STATUSES.map((status) => ({
    value: status,
    label: PLACEMENT_OFFER_STATUS_LABELS[status],
  })),
];

const EMPLOYMENT_FILTER_OPTIONS: Array<{
  value: "ALL" | PlacementOfferEmploymentType;
  label: string;
}> = [
  { value: "ALL", label: "All employment types" },
  ...PLACEMENT_OFFER_EMPLOYMENT_TYPES.map((type) => ({
    value: type,
    label: PLACEMENT_OFFER_EMPLOYMENT_TYPE_LABELS[type],
  })),
];

function OfferTermsFields({
  offer,
  defaults,
}: {
  offer?: PlacementOffer | null;
  defaults?: { role?: string | null; location?: string | null };
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)] sm:col-span-2">
        Offered role
        <Input
          name="offeredRole"
          defaultValue={offer?.offered_role ?? defaults?.role ?? ""}
          maxLength={160}
          className="h-9"
          required
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
        Offered location
        <Input
          name="offeredLocation"
          defaultValue={offer?.offered_location ?? defaults?.location ?? ""}
          maxLength={160}
          className="h-9"
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
        Employment type
        <select
          name="employmentType"
          defaultValue={offer?.employment_type ?? "FULL_TIME"}
          className={PLACEMENT_FILTER_SELECT}
          required
        >
          {PLACEMENT_OFFER_EMPLOYMENT_TYPES.map((type) => (
            <option key={type} value={type}>
              {PLACEMENT_OFFER_EMPLOYMENT_TYPE_LABELS[type]}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
        Annual CTC
        <Input
          name="annualCtc"
          type="number"
          min={0}
          step="0.01"
          defaultValue={offer?.annual_ctc ?? ""}
          className="h-9"
          placeholder="Optional"
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
        Fixed compensation
        <Input
          name="fixedCompensation"
          type="number"
          min={0}
          step="0.01"
          defaultValue={offer?.fixed_compensation ?? ""}
          className="h-9"
          placeholder="Optional"
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
        Variable compensation
        <Input
          name="variableCompensation"
          type="number"
          min={0}
          step="0.01"
          defaultValue={offer?.variable_compensation ?? ""}
          className="h-9"
          placeholder="Optional"
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
        Stipend
        <Input
          name="stipend"
          type="number"
          min={0}
          step="0.01"
          defaultValue={offer?.stipend ?? ""}
          className="h-9"
          placeholder="Optional for internships"
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
        Offer date
        <Input
          name="offerDate"
          type="date"
          defaultValue={offer?.offer_date ?? ""}
          className="h-9"
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
        Acceptance deadline
        <Input
          name="acceptanceDeadline"
          type="datetime-local"
          defaultValue={toDatetimeLocalValue(offer?.acceptance_deadline)}
          className="h-9"
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
        Expected joining date
        <Input
          name="expectedJoiningDate"
          type="date"
          defaultValue={offer?.expected_joining_date ?? ""}
          className="h-9"
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)] sm:col-span-2">
        Offer letter reference
        <Input
          name="offerLetterReference"
          defaultValue={offer?.offer_letter_reference ?? ""}
          maxLength={500}
          className="h-9"
          placeholder="Optional secure reference"
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)] sm:col-span-2">
        Staff remarks
        <textarea
          name="staffRemarks"
          defaultValue={offer?.staff_remarks ?? ""}
          maxLength={4000}
          rows={3}
          className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-2 text-sm text-[var(--issm-navy)]"
        />
      </label>
    </div>
  );
}

export function OffersWorkspace({
  drive,
  driveId,
  offers,
  eligibleSources,
  finalSelectionStatus,
  canPublish,
  canCorrect,
  canWithdraw,
  configured,
  loadError,
}: {
  drive: Record<string, unknown>;
  driveId: string;
  offers: PlacementOffer[];
  eligibleSources: EligibleSource[];
  finalSelectionStatus: PlacementFinalSelectionStatus | null;
  canPublish: boolean;
  canCorrect: boolean;
  canWithdraw: boolean;
  configured: boolean;
  loadError?: string;
}) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | PlacementOfferStatus>("ALL");
  const [employmentFilter, setEmploymentFilter] = useState<"ALL" | PlacementOfferEmploymentType>(
    "ALL",
  );
  const [modal, setModal] = useState<ModalKind>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [createState, createAction, createPending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      createPlacementOfferAction(formData),
    null,
  );
  const [editState, editAction, editPending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      updatePlacementOfferDraftAction(formData),
    null,
  );
  const [correctState, correctAction, correctPending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      correctPlacementOfferAction(formData),
    null,
  );
  const [transitionState, transitionAction, transitionPending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      transitionPlacementOfferAction(formData),
    null,
  );

  const companyName = String(
    (drive.placement_companies as { company_name?: string } | null)?.company_name ??
      drive.company_name ??
      "Company",
  );
  const driveTitle = String(drive.title ?? "Drive");

  const counts = useMemo(() => {
    const byStatus = Object.fromEntries(PLACEMENT_OFFER_STATUSES.map((s) => [s, 0])) as Record<
      PlacementOfferStatus,
      number
    >;
    for (const offer of offers) {
      byStatus[offer.status] = (byStatus[offer.status] ?? 0) + 1;
    }
    return {
      total: offers.length,
      draft: byStatus.DRAFT + byStatus.READY_TO_PUBLISH,
      issued: offers.filter((offer) => offer.published_at != null).length,
      awaiting: byStatus.PUBLISHED,
      accepted: byStatus.ACCEPTED,
      declined: byStatus.DECLINED,
      published: byStatus.PUBLISHED,
      decided: byStatus.ACCEPTED + byStatus.DECLINED,
      closed: byStatus.WITHDRAWN + byStatus.EXPIRED,
      eligible: eligibleSources.length,
    };
  }, [offers, eligibleSources.length]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return offers.filter((offer) => {
      if (statusFilter !== "ALL" && offer.status !== statusFilter) return false;
      if (employmentFilter !== "ALL" && offer.employment_type !== employmentFilter) return false;
      if (!q) return true;
      const hay = [
        offer.register_number,
        offer.full_name,
        offer.offered_role,
        offer.offered_location,
        offer.company_name,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [offers, search, statusFilter, employmentFilter]);

  const handleMutationSuccess = (message: string) => {
    setFeedback(message);
    setModal(null);
  };

  if (!configured) {
    return (
      <PlacementEmptyState
        title="Database is not configured"
        description="Offers cannot be loaded until Supabase is configured."
      />
    );
  }

  if (loadError) {
    return (
      <PlacementEmptyState title="Could not load offers" description={loadError} />
    );
  }

  return (
    <div className="space-y-4">
      <MutationSuccessWatcher result={createState} onSuccess={handleMutationSuccess} />
      <MutationSuccessWatcher result={editState} onSuccess={handleMutationSuccess} />
      <MutationSuccessWatcher result={correctState} onSuccess={handleMutationSuccess} />
      <MutationSuccessWatcher result={transitionState} onSuccess={handleMutationSuccess} />

      <PlacementSectionHeading
        title="Offers"
        description={`${companyName} · ${driveTitle}. Selected students can receive an offer after results are published.`}
      />

      {feedback ? <PlacementFeedback ok message={feedback} /> : null}
      {createState && !createState.ok ? (
        <PlacementFeedback ok={false} message={createState.message} />
      ) : null}
      {editState && !editState.ok ? (
        <PlacementFeedback ok={false} message={editState.message} />
      ) : null}
      {correctState && !correctState.ok ? (
        <PlacementFeedback ok={false} message={correctState.message} />
      ) : null}
      {transitionState && !transitionState.ok ? (
        <PlacementFeedback ok={false} message={transitionState.message} />
      ) : null}

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle className="text-base">Offer pipeline</CardTitle>
            <CardDescription>
              {finalSelectionStatus
                ? PLACEMENT_FINAL_SELECTION_STATUS_LABELS[finalSelectionStatus]
                : "Results not prepared"}
              . Selected students without an offer: {counts.eligible}.
            </CardDescription>
          </div>
          <Button
            type="button"
            size="compact"
            onClick={() => setModal({ kind: "create" })}
            disabled={eligibleSources.length === 0}
          >
            Create Offer
          </Button>
        </CardHeader>
      </Card>

      <PlacementSummaryStats
        items={[
          { label: "Offers issued", value: counts.issued },
          { label: "Awaiting response", value: counts.awaiting },
          { label: "Accepted", value: counts.accepted },
          { label: "Declined", value: counts.declined },
          { label: "In preparation", value: counts.draft },
        ]}
      />

      <div className="academic-filter-row flex flex-col gap-2 lg:flex-row lg:items-end">
        <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
          Search
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Register number, student, or role"
            className="h-9"
          />
        </label>
        <label className="flex w-full flex-col gap-1 text-xs font-medium text-[var(--issm-muted)] sm:w-48">
          Status
          <select
            className={PLACEMENT_FILTER_SELECT}
            value={statusFilter}
            onChange={(event) =>
              setStatusFilter(event.target.value as "ALL" | PlacementOfferStatus)
            }
          >
            {STATUS_FILTER_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex w-full flex-col gap-1 text-xs font-medium text-[var(--issm-muted)] sm:w-56">
          Employment type
          <select
            className={PLACEMENT_FILTER_SELECT}
            value={employmentFilter}
            onChange={(event) =>
              setEmploymentFilter(event.target.value as "ALL" | PlacementOfferEmploymentType)
            }
          >
            {EMPLOYMENT_FILTER_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {offers.length === 0 ? (
        <PlacementEmptyState
          title="No offers yet"
          description={
            eligibleSources.length > 0
              ? "Create an offer for a selected student."
              : "Offers are prepared after results are published, for selected students who do not already have an offer."
          }
        />
      ) : null}

      {offers.length > 0 && filtered.length === 0 ? (
        <PlacementEmptyState
          title="No offers match"
          description="Try a different search, status, or employment type filter."
        />
      ) : null}

      {filtered.length > 0 ? (
        <PlacementTable minWidth={1100}>
          <thead>
            <tr>
              <th className={PLACEMENT_TH}>Student</th>
              <th className={PLACEMENT_TH}>Company</th>
              <th className={PLACEMENT_TH}>Offered role</th>
              <th className={PLACEMENT_TH}>Location</th>
              <th className={PLACEMENT_TH}>Employment</th>
              <th className={PLACEMENT_TH}>Compensation</th>
              <th className={PLACEMENT_TH}>Offer date</th>
              <th className={PLACEMENT_TH}>Deadline</th>
              <th className={PLACEMENT_TH}>Status</th>
              <th className={cn(PLACEMENT_TH, "text-right")}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((offer) => {
              const studentLabel = `${offer.register_number ?? "—"} · ${offer.full_name ?? "Student"}`;
              return (
                <tr key={offer.id} className={PLACEMENT_TR_BODY}>
                  <td className={PLACEMENT_TD}>
                    <div className="font-medium text-[var(--issm-navy)]">{studentLabel}</div>
                    {offer.student_decision_at ? (
                      <div className="mt-0.5 text-xs text-[var(--issm-muted)]">
                        Decided {formatDateTime(offer.student_decision_at)}
                        {offer.decline_reason_code
                          ? ` · ${PLACEMENT_OFFER_DECLINE_REASON_CODE_LABELS[offer.decline_reason_code]}`
                          : ""}
                      </div>
                    ) : null}
                  </td>
                  <td className={PLACEMENT_TD}>{offer.company_name ?? companyName}</td>
                  <td className={PLACEMENT_TD}>{offer.offered_role}</td>
                  <td className={PLACEMENT_TD}>{offer.offered_location || "—"}</td>
                  <td className={PLACEMENT_TD}>
                    {PLACEMENT_OFFER_EMPLOYMENT_TYPE_LABELS[offer.employment_type]}
                  </td>
                  <td className={PLACEMENT_TD}>{compensationSummary(offer)}</td>
                  <td className={PLACEMENT_TD}>{formatDate(offer.offer_date)}</td>
                  <td className={PLACEMENT_TD}>{formatDateTime(offer.acceptance_deadline)}</td>
                  <td className={PLACEMENT_TD}>
                    <PlacementOfferStatusBadge status={offer.status} />
                  </td>
                  <td className={cn(PLACEMENT_TD, PLACEMENT_ROW_ACTIONS_CELL)}>
                    <div className="flex flex-nowrap items-center justify-end gap-1">
                      {offer.status === "DRAFT" ? (
                        <>
                          <button
                            type="button"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-input text-[var(--issm-navy)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--issm-brand)]"
                            title="Edit"
                            aria-label={`Edit ${offer.full_name || "offer"}`}
                            onClick={() => setModal({ kind: "edit", offer })}
                          >
                            <Pencil className="h-4 w-4" aria-hidden />
                          </button>
                          <PlacementConfirmActionButton
                            label="Mark ready"
                            title="Mark ready to publish?"
                            message="Preparation will be marked complete. Only Placement Head can publish."
                            fields={{
                              driveId,
                              id: offer.id,
                              expectedStatus: "DRAFT",
                              nextStatus: "READY_TO_PUBLISH",
                            }}
                            action={transitionPlacementOfferAction}
                            submitLabel="Mark ready"
                            triggerVariant="outline"
                            triggerClassName={PLACEMENT_ROW_ACTION}
                          />
                        </>
                      ) : null}
                      {offer.status === "READY_TO_PUBLISH" ? (
                        <>
                          {canPublish ? (
                            <button
                              type="button"
                              className={PLACEMENT_ROW_ACTION}
                              onClick={() => setModal({ kind: "publish", offer })}
                            >
                              Publish
                            </button>
                          ) : null}
                          <PlacementMoreMenu label={`More actions for ${offer.full_name || "offer"}`}>
                            <PlacementConfirmActionButton
                              label="Return to draft"
                              title="Return offer to draft?"
                              message="The offer will return to draft for further preparation."
                              fields={{
                                driveId,
                                id: offer.id,
                                expectedStatus: "READY_TO_PUBLISH",
                                nextStatus: "DRAFT",
                              }}
                              action={transitionPlacementOfferAction}
                              submitLabel="Return to draft"
                              triggerVariant="outline"
                              triggerClassName={PLACEMENT_ROW_ACTION}
                            />
                          </PlacementMoreMenu>
                        </>
                      ) : null}
                      {offer.status === "PUBLISHED" || offer.status === "ACCEPTED" ? (
                        <>
                          {canCorrect ? (
                            <button
                              type="button"
                              className={PLACEMENT_ROW_ACTION}
                              onClick={() => setModal({ kind: "correct", offer })}
                            >
                              Correct
                            </button>
                          ) : null}
                          {canWithdraw ? (
                            <PlacementMoreMenu label={`More actions for ${offer.full_name || "offer"}`}>
                              <button
                                type="button"
                                className={PLACEMENT_ROW_ACTION}
                                onClick={() => setModal({ kind: "withdraw", offer })}
                              >
                                Withdraw
                              </button>
                            </PlacementMoreMenu>
                          ) : null}
                        </>
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </PlacementTable>
      ) : null}

      {modal?.kind === "create" ? (
        <PlacementModal
          title="Create offer"
          description="Select an eligible Final Selection SELECTED student. The offer starts as a draft."
          size="lg"
          onClose={() => setModal(null)}
        >
          <form action={createAction} className="space-y-4">
            <input type="hidden" name="driveId" value={driveId} />
            <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
              Eligible SELECTED student
              <select
                name="finalSelectionResultId"
                className={PLACEMENT_FILTER_SELECT}
                required
                defaultValue=""
              >
                <option value="" disabled>
                  Select student
                </option>
                {eligibleSources.map((source) => (
                  <option key={source.resultId} value={source.resultId}>
                    {source.registerNumber} · {source.fullName}
                    {source.selectedRole ? ` · ${source.selectedRole}` : ""}
                  </option>
                ))}
              </select>
            </label>
            {eligibleSources.length === 0 ? (
              <p className="text-sm text-[var(--issm-muted)]">
                No eligible SELECTED sources remain for this drive.
              </p>
            ) : null}
            <OfferTermsFields
              defaults={{
                role: eligibleSources[0]?.selectedRole,
                location: eligibleSources[0]?.selectedLocation,
              }}
            />
            <PlacementModalFooter>
              <Button type="button" variant="outline" size="compact" onClick={() => setModal(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                size="compact"
                disabled={createPending || eligibleSources.length === 0}
              >
                {createPending ? "Creating…" : "Create draft"}
              </Button>
            </PlacementModalFooter>
          </form>
        </PlacementModal>
      ) : null}

      {modal?.kind === "edit" ? (
        <PlacementModal
          title="Edit draft offer"
          description={`${modal.offer.register_number ?? ""} · ${modal.offer.full_name ?? ""}`}
          size="lg"
          onClose={() => setModal(null)}
        >
          <form action={editAction} className="space-y-4">
            <input type="hidden" name="driveId" value={driveId} />
            <input type="hidden" name="offerId" value={modal.offer.id} />
            <OfferTermsFields offer={modal.offer} />
            <PlacementModalFooter>
              <Button type="button" variant="outline" size="compact" onClick={() => setModal(null)}>
                Cancel
              </Button>
              <Button type="submit" size="compact" disabled={editPending}>
                {editPending ? "Saving…" : "Save draft"}
              </Button>
            </PlacementModalFooter>
          </form>
        </PlacementModal>
      ) : null}

      {modal?.kind === "publish" && canPublish ? (
        <PlacementModal
          title="Publish offer?"
          description="Publishing makes this offer visible and actionable to the student."
          size="md"
          onClose={() => setModal(null)}
        >
          <form action={transitionAction} className="space-y-4">
            <input type="hidden" name="driveId" value={driveId} />
            <input type="hidden" name="id" value={modal.offer.id} />
            <input type="hidden" name="expectedStatus" value="READY_TO_PUBLISH" />
            <input type="hidden" name="nextStatus" value="PUBLISHED" />
            <dl className="grid gap-2 text-sm text-[var(--issm-navy)]">
              <div>
                <dt className="text-xs text-[var(--issm-muted)]">Student</dt>
                <dd>
                  {modal.offer.register_number} · {modal.offer.full_name}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--issm-muted)]">Company</dt>
                <dd>{modal.offer.company_name ?? companyName}</dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--issm-muted)]">Role</dt>
                <dd>{modal.offer.offered_role}</dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--issm-muted)]">Compensation</dt>
                <dd>{compensationSummary(modal.offer)}</dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--issm-muted)]">Acceptance deadline</dt>
                <dd>{formatDateTime(modal.offer.acceptance_deadline)}</dd>
              </div>
            </dl>
            <PlacementModalFooter>
              <Button type="button" variant="outline" size="compact" onClick={() => setModal(null)}>
                Cancel
              </Button>
              <Button type="submit" size="compact" disabled={transitionPending}>
                {transitionPending ? "Publishing…" : "Publish offer"}
              </Button>
            </PlacementModalFooter>
          </form>
        </PlacementModal>
      ) : null}

      {modal?.kind === "correct" && canCorrect ? (
        <PlacementModal
          title="Correct published offer"
          description="Head-only correction. A reason is required."
          size="lg"
          onClose={() => setModal(null)}
        >
          <form action={correctAction} className="space-y-4">
            <input type="hidden" name="driveId" value={driveId} />
            <input type="hidden" name="offerId" value={modal.offer.id} />
            <OfferTermsFields offer={modal.offer} />
            <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
              Correction reason
              <Input name="reason" required maxLength={500} className="h-9" />
            </label>
            <PlacementModalFooter>
              <Button type="button" variant="outline" size="compact" onClick={() => setModal(null)}>
                Cancel
              </Button>
              <Button type="submit" size="compact" disabled={correctPending}>
                {correctPending ? "Saving…" : "Save correction"}
              </Button>
            </PlacementModalFooter>
          </form>
        </PlacementModal>
      ) : null}

      {modal?.kind === "withdraw" && canWithdraw ? (
        <PlacementModal
          title="Withdraw offer?"
          description="Withdrawal keeps offer history. A reason is required."
          size="md"
          onClose={() => setModal(null)}
        >
          <form action={transitionAction} className="space-y-4">
            <input type="hidden" name="driveId" value={driveId} />
            <input type="hidden" name="id" value={modal.offer.id} />
            <input type="hidden" name="expectedStatus" value={modal.offer.status} />
            <input type="hidden" name="nextStatus" value="WITHDRAWN" />
            <p className="text-sm text-[var(--issm-navy)]">
              {modal.offer.register_number} · {modal.offer.full_name} · {modal.offer.offered_role}
            </p>
            <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
              Withdrawal reason
              <Input name="reason" required maxLength={500} className="h-9" />
            </label>
            <PlacementModalFooter>
              <Button type="button" variant="outline" size="compact" onClick={() => setModal(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                size="compact"
                disabled={transitionPending}
                className={PLACEMENT_MODAL_DESTRUCTIVE_BUTTON}
              >
                {transitionPending ? "Withdrawing…" : "Withdraw offer"}
              </Button>
            </PlacementModalFooter>
          </form>
        </PlacementModal>
      ) : null}
    </div>
  );
}
