"use client";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import { useActionState, useDeferredValue, useEffect, useMemo, useState } from "react";
import { BriefcaseBusiness, CheckCircle2, Clock3, UserCheck, XCircle } from "lucide-react";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  PlacementModal,
  PlacementModalFooter,
} from "@/components/placement/placement-modal";
import {
  PlacementEmptyState,
  PlacementFeedback,
  PlacementSummaryStats,
} from "@/components/placement/placement-ui";
import {
  PLACEMENT_FILTER_SELECT,
  PLACEMENT_TD,
} from "@/components/placement/placement-table";
import {
  displayAcceptanceStatus,
  displayJoiningStatus,
  displayOfferStatus,
  OFFERS_JOINING_EMPTY_STATUS,
} from "@/lib/placement/offers-joining-display";
import { cn } from "@/lib/utils";
import {
  createPlacementJoiningAction,
  createPlacementOfferAction,
  finalizePlacementJoiningJoinedAction,
  finalizePlacementJoiningNotJoinedAction,
  recordPlacementOfferDecisionAction,
  transitionPlacementOfferAction,
  updatePlacementJoiningAwaitingAction,
  updatePlacementOfferDraftAction,
  type PlacementActionResult,
} from "@/server/actions/placement";
import {
  PLACEMENT_JOINING_STATUS_LABELS,
  PLACEMENT_NOT_JOINED_REASON_LABELS,
  PLACEMENT_NOT_JOINED_REASONS,
  PLACEMENT_OFFER_DECISION_CONFIRMATION_SOURCE_LABELS,
  PLACEMENT_OFFER_DECISION_CONFIRMATION_SOURCES,
  PLACEMENT_OFFER_DECLINE_REASON_CODE_LABELS,
  PLACEMENT_OFFER_DECLINE_REASON_CODES,
  PLACEMENT_OFFER_EMPLOYMENT_TYPE_LABELS,
  PLACEMENT_OFFER_EMPLOYMENT_TYPES,
  type PlacementOffersJoiningBoardRow,
} from "@/types/placement";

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

type Summary = {
  finalCleared: number;
  awaitingOffer: number;
  offersIssued: number;
  offersAccepted: number;
  offersDeclined: number;
  awaitingJoining: number;
  joined: number;
  notJoined: number;
  draftClearedPrep: number;
  uniqueStudentsCleared: number;
  uniqueStudentsWithOffers: number;
  uniqueStudentsAccepted: number;
  uniqueStudentsJoined: number;
};

function progressSteps(row: PlacementOffersJoiningBoardRow) {
  const offerLabel = displayOfferStatus(row);
  const acceptLabel = displayAcceptanceStatus(row);
  const joinLabel = displayJoiningStatus(row);
  return [
    { key: "cleared", label: "Cleared", done: true },
    {
      key: "offer",
      label: offerLabel === "Awaiting Offer" ? "Awaiting Offer" : "Offer",
      done: Boolean(row.offer_id),
      active: !row.offer_id && row.is_actionable,
    },
    {
      key: "issued",
      label: "Issued",
      done: Boolean(row.published_at) || row.offer_status === "ACCEPTED" || row.offer_status === "DECLINED",
      active: row.offer_status === "PUBLISHED",
    },
    {
      key: "decision",
      label: acceptLabel === OFFERS_JOINING_EMPTY_STATUS ? "Decision" : acceptLabel,
      done: row.offer_status === "ACCEPTED" || row.offer_status === "DECLINED",
      active: row.offer_status === "PUBLISHED",
    },
    {
      key: "joining",
      label:
        joinLabel === OFFERS_JOINING_EMPTY_STATUS || joinLabel === "Not started"
          ? "Joining"
          : joinLabel,
      done: row.joining_status === "JOINED" || row.joining_status === "NOT_JOINED",
      active: row.joining_status === "AWAITING_JOINING" || (row.offer_status === "ACCEPTED" && !row.joining_id),
    },
  ];
}

export function OffersJoiningWorkspace({
  rows,
  summary,
  canRecordDecision,
  canPublish,
  canFinalizeJoining,
  configured,
  loadError,
  initialResultId,
}: {
  rows: PlacementOffersJoiningBoardRow[];
  summary: Summary;
  canRecordDecision: boolean;
  canPublish: boolean;
  canFinalizeJoining: boolean;
  configured: boolean;
  loadError?: string;
  initialResultId?: string;
}) {
  const [search, setSearch] = useState("");
  const [companyFilter, setCompanyFilter] = useState("ALL");
  const [driveFilter, setDriveFilter] = useState("ALL");
  const [campusFilter, setCampusFilter] = useState("ALL");
  const [specFilter, setSpecFilter] = useState("ALL");
  const [offerFilter, setOfferFilter] = useState("ALL");
  const [acceptFilter, setAcceptFilter] = useState("ALL");
  const [joiningFilter, setJoiningFilter] = useState("ALL");
  const [showDraftPrep, setShowDraftPrep] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(initialResultId ?? null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [decision, setDecision] = useState<"ACCEPTED" | "DECLINED">("ACCEPTED");
  const [declineCode, setDeclineCode] = useState("");

  const deferredSearch = useDeferredValue(search);

  const companies = useMemo(
    () => Array.from(new Set(rows.map((r) => r.company_name))).sort(),
    [rows],
  );
  const drives = useMemo(
    () =>
      Array.from(new Map(rows.map((r) => [r.drive_id, r.drive_title])).entries()).sort((a, b) =>
        a[1].localeCompare(b[1]),
      ),
    [rows],
  );
  const campuses = useMemo(
    () => Array.from(new Set(rows.map((r) => r.campus).filter(Boolean) as string[])).sort(),
    [rows],
  );
  const specs = useMemo(
    () =>
      Array.from(new Set(rows.map((r) => r.specialization).filter(Boolean) as string[])).sort(),
    [rows],
  );

  const filtered = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return rows.filter((row) => {
      if (!showDraftPrep && !row.is_actionable) return false;
      if (showDraftPrep && row.is_actionable) {
        /* keep both when draft toggle on */
      }
      if (companyFilter !== "ALL" && row.company_name !== companyFilter) return false;
      if (driveFilter !== "ALL" && row.drive_id !== driveFilter) return false;
      if (campusFilter !== "ALL" && row.campus !== campusFilter) return false;
      if (specFilter !== "ALL" && row.specialization !== specFilter) return false;
      const offerLabel = displayOfferStatus(row);
      const acceptLabel = displayAcceptanceStatus(row);
      const joinLabel = displayJoiningStatus(row);
      if (offerFilter !== "ALL" && offerLabel !== offerFilter) return false;
      if (acceptFilter !== "ALL" && acceptLabel !== acceptFilter) return false;
      if (joiningFilter !== "ALL" && joinLabel !== joiningFilter) return false;
      if (!q) return true;
      const hay = [
        row.full_name,
        row.register_number,
        row.company_name,
        row.drive_title,
        row.hiring_role,
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    }).sort((left, right) => {
      const primary = left.full_name.localeCompare(right.full_name, "en", {
        sensitivity: "base",
        numeric: true,
      });
      if (primary !== 0) return primary;
      if (left.final_selection_result_id === right.final_selection_result_id) return 0;
      return left.final_selection_result_id < right.final_selection_result_id ? -1 : 1;
    });
  }, [
    rows,
    deferredSearch,
    showDraftPrep,
    companyFilter,
    driveFilter,
    campusFilter,
    specFilter,
    offerFilter,
    acceptFilter,
    joiningFilter,
  ]);

  const boardColumns = useMemo<IssmDataTableColumn<PlacementOffersJoiningBoardRow>[]>(
    () => [
      {
        key: "student",
        label: "Student",
        getValue: (row) => `${row.full_name} ${row.register_number} ${row.drive_title}`,
      },
      { key: "company", label: "Company", getValue: (row) => row.company_name },
      { key: "role", label: "Role", getValue: (row) => row.hiring_role },
      {
        key: "campus",
        label: "Campus",
        getValue: (row) => `${row.campus ?? ""} ${row.specialization ?? ""}`,
      },
      { key: "final", label: "Final", sortable: false, getValue: () => "Cleared" },
      { key: "offer", label: "Offer", getValue: (row) => displayOfferStatus(row) },
      { key: "acceptance", label: "Acceptance", getValue: (row) => displayAcceptanceStatus(row) },
      { key: "joining", label: "Joining", getValue: (row) => displayJoiningStatus(row) },
      { key: "actions", label: "Action", sortable: false, getValue: () => "" },
    ],
    [],
  );

  const selected = useMemo(
    () => rows.find((row) => row.final_selection_result_id === selectedId) ?? null,
    [rows, selectedId],
  );

  const [createOfferState, createOfferAction, createOfferPending] = useActionState(
    async (_p: PlacementActionResult | null, fd: FormData) => createPlacementOfferAction(fd),
    null,
  );
  useActionResultToast(createOfferState);
  const [updateDraftState, updateDraftAction, updateDraftPending] = useActionState(
    async (_p: PlacementActionResult | null, fd: FormData) => updatePlacementOfferDraftAction(fd),
    null,
  );
  useActionResultToast(updateDraftState);
  const [transitionState, transitionAction, transitionPending] = useActionState(
    async (_p: PlacementActionResult | null, fd: FormData) => transitionPlacementOfferAction(fd),
    null,
  );
  useActionResultToast(transitionState);
  const [decisionState, decisionAction, decisionPending] = useActionState(
    async (_p: PlacementActionResult | null, fd: FormData) =>
      recordPlacementOfferDecisionAction(fd),
    null,
  );
  useActionResultToast(decisionState);
  const [createJoinState, createJoinAction, createJoinPending] = useActionState(
    async (_p: PlacementActionResult | null, fd: FormData) => createPlacementJoiningAction(fd),
    null,
  );
  useActionResultToast(createJoinState);
  const [updateJoinState, updateJoinAction, updateJoinPending] = useActionState(
    async (_p: PlacementActionResult | null, fd: FormData) =>
      updatePlacementJoiningAwaitingAction(fd),
    null,
  );
  useActionResultToast(updateJoinState);
  const [joinJoinedState, joinJoinedAction, joinJoinedPending] = useActionState(
    async (_p: PlacementActionResult | null, fd: FormData) =>
      finalizePlacementJoiningJoinedAction(fd),
    null,
  );
  useActionResultToast(joinJoinedState);
  const [joinNotState, joinNotAction, joinNotPending] = useActionState(
    async (_p: PlacementActionResult | null, fd: FormData) =>
      finalizePlacementJoiningNotJoinedAction(fd),
    null,
  );
  useActionResultToast(joinNotState);

  function onSuccess(message: string) {
    setFeedback(message);
  }

  if (!configured) {
    return (
      <PlacementEmptyState
        title="This page is unavailable"
        description="This page cannot be loaded right now. Try again later or contact your administrator."
      />
    );
  }

  return (
    <div className="space-y-5">
      <MutationSuccessWatcher result={createOfferState} onSuccess={onSuccess} />
      <MutationSuccessWatcher result={updateDraftState} onSuccess={onSuccess} />
      <MutationSuccessWatcher result={transitionState} onSuccess={onSuccess} />
      <MutationSuccessWatcher result={decisionState} onSuccess={onSuccess} />
      <MutationSuccessWatcher result={createJoinState} onSuccess={onSuccess} />
      <MutationSuccessWatcher result={updateJoinState} onSuccess={onSuccess} />
      <MutationSuccessWatcher result={joinJoinedState} onSuccess={onSuccess} />
      <MutationSuccessWatcher result={joinNotState} onSuccess={onSuccess} />

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[var(--staff-navy,#102A43)]">
            Offers & Joining
          </h1>
          <p className="mt-1 text-sm text-[var(--staff-muted,#627D98)]">
            Placement Admin records offer decisions and joining outcomes across the institution.
          </p>
        </div>
        <label className="flex items-center gap-2 text-xs text-[var(--staff-muted,#627D98)]">
          <input
            type="checkbox"
            checked={showDraftPrep}
            onChange={(e) => setShowDraftPrep(e.target.checked)}
          />
          Show draft Cleared (preparation only)
        </label>
      </div>

      {loadError ? <PlacementFeedback ok={false} message={loadError} /> : null}
      {feedback ? <PlacementFeedback ok message={feedback} /> : null}

      <PlacementSummaryStats
        items={[
          { label: "Final Cleared", value: summary.finalCleared, icon: UserCheck },
          { label: "Awaiting Offer", value: summary.awaitingOffer, icon: Clock3 },
          { label: "Offers Issued", value: summary.offersIssued, icon: BriefcaseBusiness },
          { label: "Offers Accepted", value: summary.offersAccepted, icon: CheckCircle2 },
          { label: "Offers Declined", value: summary.offersDeclined, icon: XCircle },
          { label: "Awaiting Joining", value: summary.awaitingJoining, icon: Clock3 },
          { label: "Joined", value: summary.joined, icon: CheckCircle2 },
          { label: "Not Joined", value: summary.notJoined, icon: XCircle },
        ]}
      />
      <p className="text-xs text-[var(--staff-muted,#627D98)]">
        Unique students — cleared {summary.uniqueStudentsCleared} · with offers{" "}
        {summary.uniqueStudentsWithOffers} · accepted {summary.uniqueStudentsAccepted} · joined{" "}
        {summary.uniqueStudentsJoined}
        {summary.draftClearedPrep > 0
          ? ` · draft prep rows ${summary.draftClearedPrep} (not actionable)`
          : ""}
      </p>

      <div className="grid gap-2 rounded-xl border border-[var(--staff-border,#D9E2EC)] bg-white p-3 md:grid-cols-4 lg:grid-cols-8">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search student…"
          className="h-9 md:col-span-2"
        />
        <select
          className={PLACEMENT_FILTER_SELECT}
          value={companyFilter}
          onChange={(e) => setCompanyFilter(e.target.value)}
        >
          <option value="ALL">All companies</option>
          {companies.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          className={PLACEMENT_FILTER_SELECT}
          value={driveFilter}
          onChange={(e) => setDriveFilter(e.target.value)}
        >
          <option value="ALL">All drives</option>
          {drives.map(([id, title]) => (
            <option key={id} value={id}>
              {title}
            </option>
          ))}
        </select>
        <select
          className={PLACEMENT_FILTER_SELECT}
          value={campusFilter}
          onChange={(e) => setCampusFilter(e.target.value)}
        >
          <option value="ALL">All campuses</option>
          {campuses.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          className={PLACEMENT_FILTER_SELECT}
          value={specFilter}
          onChange={(e) => setSpecFilter(e.target.value)}
        >
          <option value="ALL">All specializations</option>
          {specs.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <select
          className={PLACEMENT_FILTER_SELECT}
          value={offerFilter}
          onChange={(e) => setOfferFilter(e.target.value)}
        >
          <option value="ALL">All offer statuses</option>
          {[
            "Awaiting Offer",
            "Draft",
            "Ready to publish",
            "Issued",
            "Accepted",
            "Declined",
            "Withdrawn",
            "Expired",
          ].map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <select
          className={PLACEMENT_FILTER_SELECT}
          value={acceptFilter}
          onChange={(e) => setAcceptFilter(e.target.value)}
        >
          <option value="ALL">All acceptance statuses</option>
          {[
            OFFERS_JOINING_EMPTY_STATUS,
            "Awaiting decision",
            "Accepted",
            "Declined",
            "Expired",
            "Withdrawn",
          ].map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <select
          className={PLACEMENT_FILTER_SELECT}
          value={joiningFilter}
          onChange={(e) => setJoiningFilter(e.target.value)}
        >
          <option value="ALL">All joining statuses</option>
          {[
            "Not started",
            "Awaiting Joining",
            "Joined",
            "Not Joined",
            OFFERS_JOINING_EMPTY_STATUS,
          ].map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <PlacementEmptyState
          title="No candidates match"
          description="Adjust filters or publish Final Results for Cleared students."
        />
      ) : (
        <div className="issm-placements-directory">
          <IssmDataTable
            tableId="placement-offers-board"
            rows={filtered}
            columns={boardColumns}
            getRowKey={(row) => row.final_selection_result_id}
            emptyMessage="No candidates match"
            searchPlaceholder="Search student…"
            tableClassName="min-w-[960px]"
            renderRow={(row) => (
              <>
                <td className={PLACEMENT_TD}>
                  <div className="font-medium text-[var(--staff-navy,#102A43)]">{row.full_name}</div>
                  <div className="text-xs text-[var(--staff-muted,#627D98)]">
                    {row.register_number}
                    {!row.is_actionable ? " · Draft prep" : ""}
                  </div>
                </td>
                <td className={PLACEMENT_TD}>{row.company_name}</td>
                <td className={PLACEMENT_TD}>{row.hiring_role}</td>
                <td className={PLACEMENT_TD}>
                  {row.campus ?? "—"}
                  {row.specialization ? ` · ${row.specialization}` : ""}
                </td>
                <td className={PLACEMENT_TD}>Cleared</td>
                <td className={PLACEMENT_TD}>{displayOfferStatus(row)}</td>
                <td className={PLACEMENT_TD}>{displayAcceptanceStatus(row)}</td>
                <td className={PLACEMENT_TD}>{displayJoiningStatus(row)}</td>
                <td className={PLACEMENT_TD}>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8"
                    onClick={() => setSelectedId(row.final_selection_result_id)}
                  >
                    Manage
                  </Button>
                </td>
              </>
            )}
          />
        </div>
      )}

      {selected ? (
        <PlacementModal
          title={`Manage: ${selected.full_name}`}
          description={`${selected.company_name} · ${selected.drive_title}`}
          onClose={() => setSelectedId(null)}
          size="xl"
        >
          <div className="space-y-5">
            <div className="flex flex-wrap gap-2">
              {progressSteps(selected).map((step) => (
                <span
                  key={step.key}
                  className={cn(
                    "rounded-full px-2.5 py-1 text-xs font-medium",
                    step.done
                      ? "bg-[#E3F9E5] text-[#05603A]"
                      : step.active
                        ? "bg-[#DCEEFB] text-[#173B67]"
                        : "bg-[#F0F4F8] text-[#627D98]",
                  )}
                >
                  {step.label}
                </span>
              ))}
            </div>

            {!selected.is_actionable ? (
              <PlacementFeedback
                ok={false}
                message="Draft Final Result — preparation only. Publish Final Selection before creating or issuing an offer."
              />
            ) : null}

            {/* A. Offer details */}
            <section className="space-y-3 rounded-lg border border-[var(--staff-border,#D9E2EC)] p-3">
              <h3 className="text-sm font-semibold text-[var(--staff-blue,#173B67)]">
                A. Offer details
              </h3>
              {!selected.offer_id && selected.is_actionable ? (
                <form data-issm-confirm="save" action={createOfferAction} className="space-y-3">
                  <input type="hidden" name="driveId" value={selected.drive_id} />
                  <input
                    type="hidden"
                    name="finalSelectionResultId"
                    value={selected.final_selection_result_id}
                  />
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label className="text-xs">
                      Offered role
                      <Input
                        name="offeredRole"
                        defaultValue={selected.hiring_role}
                        className="mt-1 h-9"
                        required
                      />
                    </label>
                    <label className="text-xs">
                      Employment type
                      <select
                        name="employmentType"
                        defaultValue="FULL_TIME"
                        className={cn(PLACEMENT_FILTER_SELECT, "mt-1")}
                        required
                      >
                        {PLACEMENT_OFFER_EMPLOYMENT_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {PLACEMENT_OFFER_EMPLOYMENT_TYPE_LABELS[t]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-xs">
                      Offer date
                      <Input name="offerDate" type="date" className="mt-1 h-9" />
                    </label>
                    <label className="text-xs">
                      Annual CTC
                      <Input name="annualCtc" className="mt-1 h-9" />
                    </label>
                    <label className="text-xs">
                      Work location
                      <Input name="offeredLocation" className="mt-1 h-9" />
                    </label>
                    <label className="text-xs">
                      Expected joining date
                      <Input name="expectedJoiningDate" type="date" className="mt-1 h-9" />
                    </label>
                    <label className="text-xs sm:col-span-2">
                      Offer letter reference
                      <Input name="offerLetterReference" className="mt-1 h-9" maxLength={500} />
                    </label>
                    <label className="text-xs sm:col-span-2">
                      Remarks
                      <Input name="staffRemarks" className="mt-1 h-9" maxLength={4000} />
                    </label>
                  </div>
                  <Button type="submit" disabled={createOfferPending} className="h-9" loading={createOfferPending} loadingLabel="Creating…">
                    Create offer draft
                  </Button>
                </form>
              ) : null}

              {selected.offer_id ? (
                <div className="space-y-3">
                  <form data-issm-confirm="save" action={updateDraftAction} className="space-y-3">
                    <input type="hidden" name="driveId" value={selected.drive_id} />
                    <input type="hidden" name="offerId" value={selected.offer_id} />
                    <div className="grid gap-2 sm:grid-cols-2">
                      <label className="text-xs">
                        Offered role
                        <Input
                          name="offeredRole"
                          defaultValue={selected.offered_role ?? ""}
                          className="mt-1 h-9"
                          required
                          disabled={
                            selected.offer_status !== "DRAFT" &&
                            selected.offer_status !== "READY_TO_PUBLISH"
                          }
                        />
                      </label>
                      <label className="text-xs">
                        Employment type
                        <select
                          name="employmentType"
                          defaultValue={selected.employment_type ?? "FULL_TIME"}
                          className={cn(PLACEMENT_FILTER_SELECT, "mt-1")}
                          required
                          disabled={
                            selected.offer_status !== "DRAFT" &&
                            selected.offer_status !== "READY_TO_PUBLISH"
                          }
                        >
                          {PLACEMENT_OFFER_EMPLOYMENT_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {PLACEMENT_OFFER_EMPLOYMENT_TYPE_LABELS[t]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="text-xs">
                        Offer date
                        <Input
                          name="offerDate"
                          type="date"
                          defaultValue={selected.offer_date?.slice(0, 10) ?? ""}
                          className="mt-1 h-9"
                          disabled={
                            selected.offer_status !== "DRAFT" &&
                            selected.offer_status !== "READY_TO_PUBLISH"
                          }
                        />
                      </label>
                      <label className="text-xs">
                        Annual CTC
                        <Input
                          name="annualCtc"
                          defaultValue={selected.annual_ctc ?? ""}
                          className="mt-1 h-9"
                          disabled={
                            selected.offer_status !== "DRAFT" &&
                            selected.offer_status !== "READY_TO_PUBLISH"
                          }
                        />
                      </label>
                      <label className="text-xs">
                        Fixed compensation
                        <Input
                          name="fixedCompensation"
                          defaultValue={selected.fixed_compensation ?? ""}
                          className="mt-1 h-9"
                          disabled={
                            selected.offer_status !== "DRAFT" &&
                            selected.offer_status !== "READY_TO_PUBLISH"
                          }
                        />
                      </label>
                      <label className="text-xs">
                        Variable compensation
                        <Input
                          name="variableCompensation"
                          defaultValue={selected.variable_compensation ?? ""}
                          className="mt-1 h-9"
                          disabled={
                            selected.offer_status !== "DRAFT" &&
                            selected.offer_status !== "READY_TO_PUBLISH"
                          }
                        />
                      </label>
                      <label className="text-xs">
                        Stipend
                        <Input
                          name="stipend"
                          defaultValue={selected.stipend ?? ""}
                          className="mt-1 h-9"
                          disabled={
                            selected.offer_status !== "DRAFT" &&
                            selected.offer_status !== "READY_TO_PUBLISH"
                          }
                        />
                      </label>
                      <label className="text-xs">
                        Work location
                        <Input
                          name="offeredLocation"
                          defaultValue={selected.offered_location ?? ""}
                          className="mt-1 h-9"
                          disabled={
                            selected.offer_status !== "DRAFT" &&
                            selected.offer_status !== "READY_TO_PUBLISH"
                          }
                        />
                      </label>
                      <label className="text-xs">
                        Expected joining date
                        <Input
                          name="expectedJoiningDate"
                          type="date"
                          defaultValue={selected.expected_joining_date?.slice(0, 10) ?? ""}
                          className="mt-1 h-9"
                          disabled={
                            selected.offer_status !== "DRAFT" &&
                            selected.offer_status !== "READY_TO_PUBLISH"
                          }
                        />
                      </label>
                      <label className="text-xs sm:col-span-2">
                        Offer letter reference
                        <Input
                          name="offerLetterReference"
                          defaultValue={selected.offer_letter_reference ?? ""}
                          className="mt-1 h-9"
                          disabled={
                            selected.offer_status !== "DRAFT" &&
                            selected.offer_status !== "READY_TO_PUBLISH"
                          }
                        />
                      </label>
                      <label className="text-xs sm:col-span-2">
                        Remarks
                        <Input
                          name="staffRemarks"
                          defaultValue={selected.staff_remarks ?? ""}
                          className="mt-1 h-9"
                          disabled={
                            selected.offer_status !== "DRAFT" &&
                            selected.offer_status !== "READY_TO_PUBLISH"
                          }
                        />
                      </label>
                    </div>
                    {(selected.offer_status === "DRAFT" ||
                      selected.offer_status === "READY_TO_PUBLISH") && (
                      <Button type="submit" disabled={updateDraftPending} className="h-9" loading={updateDraftPending} loadingLabel="Saving…">
                        Save draft
                      </Button>
                    )}
                  </form>

                  <div className="flex flex-wrap gap-2">
                    {selected.offer_status === "DRAFT" ? (
                      <form data-issm-confirm="save" action={transitionAction}>
                        <input type="hidden" name="driveId" value={selected.drive_id} />
                        <input type="hidden" name="id" value={selected.offer_id} />
                        <input type="hidden" name="expectedStatus" value="DRAFT" />
                        <input type="hidden" name="nextStatus" value="READY_TO_PUBLISH" />
                        <Button type="submit" variant="outline" disabled={transitionPending}>
                          Mark ready
                        </Button>
                      </form>
                    ) : null}
                    {selected.offer_status === "READY_TO_PUBLISH" && canPublish ? (
                      <form data-issm-confirm="save" action={transitionAction}>
                        <input type="hidden" name="driveId" value={selected.drive_id} />
                        <input type="hidden" name="id" value={selected.offer_id} />
                        <input type="hidden" name="expectedStatus" value="READY_TO_PUBLISH" />
                        <input type="hidden" name="nextStatus" value="PUBLISHED" />
                        <Button type="submit" disabled={transitionPending}>
                          Publish offer
                        </Button>
                      </form>
                    ) : null}
                    {selected.offer_status === "READY_TO_PUBLISH" ? (
                      <form data-issm-confirm="save" action={transitionAction}>
                        <input type="hidden" name="driveId" value={selected.drive_id} />
                        <input type="hidden" name="id" value={selected.offer_id} />
                        <input type="hidden" name="expectedStatus" value="READY_TO_PUBLISH" />
                        <input type="hidden" name="nextStatus" value="DRAFT" />
                        <Button type="submit" variant="outline" disabled={transitionPending}>
                          Revert to draft
                        </Button>
                      </form>
                    ) : null}
                    {(selected.offer_status === "PUBLISHED" ||
                      selected.offer_status === "ACCEPTED") &&
                    canPublish ? (
                      <form data-issm-confirm="save" action={transitionAction} className="flex flex-wrap items-end gap-2">
                        <input type="hidden" name="driveId" value={selected.drive_id} />
                        <input type="hidden" name="id" value={selected.offer_id} />
                        <input
                          type="hidden"
                          name="expectedStatus"
                          value={selected.offer_status}
                        />
                        <input type="hidden" name="nextStatus" value="WITHDRAWN" />
                        <Input
                          name="reason"
                          placeholder="Withdrawal reason"
                          className="h-9 w-56"
                          required
                        />
                        <Button type="submit" variant="outline" disabled={transitionPending}>
                          Withdraw
                        </Button>
                      </form>
                    ) : null}
                  </div>
                  {selected.offer_status === "PUBLISHED" ||
                  selected.offer_status === "ACCEPTED" ? (
                    <p className="text-xs text-[var(--staff-muted,#627D98)]">
                      Published means the ISSM offer record is issued. It does not prove a
                      company letter file was verified.
                    </p>
                  ) : null}
                </div>
              ) : null}
            </section>

            {/* B. Student decision — admin only */}
            <section className="space-y-3 rounded-lg border border-[var(--staff-border,#D9E2EC)] p-3">
              <h3 className="text-sm font-semibold text-[var(--staff-blue,#173B67)]">
                B. Student decision
              </h3>
              {selected.offer_status === "PUBLISHED" && canRecordDecision ? (
                <form data-issm-confirm="save" action={decisionAction} className="space-y-3">
                  <input type="hidden" name="driveId" value={selected.drive_id} />
                  <input type="hidden" name="offerId" value={selected.offer_id ?? ""} />
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label className="text-xs">
                      Decision
                      <select
                        name="decision"
                        className={cn(PLACEMENT_FILTER_SELECT, "mt-1")}
                        value={decision}
                        onChange={(e) =>
                          setDecision(e.target.value as "ACCEPTED" | "DECLINED")
                        }
                        required
                      >
                        <option value="ACCEPTED">Accepted</option>
                        <option value="DECLINED">Declined</option>
                      </select>
                    </label>
                    <label className="text-xs">
                      Decision date
                      <Input name="decisionDate" type="date" className="mt-1 h-9" />
                    </label>
                    <label className="text-xs">
                      Confirmation source
                      <select
                        name="confirmationSource"
                        className={cn(PLACEMENT_FILTER_SELECT, "mt-1")}
                        required
                        defaultValue="PHONE"
                      >
                        {PLACEMENT_OFFER_DECISION_CONFIRMATION_SOURCES.map((s) => (
                          <option key={s} value={s}>
                            {PLACEMENT_OFFER_DECISION_CONFIRMATION_SOURCE_LABELS[s]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-xs">
                      Confirmation reference
                      <Input name="confirmationReference" className="mt-1 h-9" maxLength={500} />
                    </label>
                    {decision === "DECLINED" ? (
                      <>
                        <label className="text-xs">
                          Decline reason
                          <select
                            name="declineReasonCode"
                            className={cn(PLACEMENT_FILTER_SELECT, "mt-1")}
                            required
                            value={declineCode}
                            onChange={(e) => setDeclineCode(e.target.value)}
                          >
                            <option value="">Select…</option>
                            {PLACEMENT_OFFER_DECLINE_REASON_CODES.map((c) => (
                              <option key={c} value={c}>
                                {PLACEMENT_OFFER_DECLINE_REASON_CODE_LABELS[c]}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="text-xs">
                          Decline details
                          <Input name="declineReasonText" className="mt-1 h-9" maxLength={1000} />
                        </label>
                      </>
                    ) : null}
                    <label className="text-xs sm:col-span-2">
                      Remarks
                      <Input name="decisionNotes" className="mt-1 h-9" maxLength={2000} />
                    </label>
                  </div>
                  <Button type="submit" disabled={decisionPending} loading={decisionPending} loadingLabel="Recording…">
                    Record decision
                  </Button>
                </form>
              ) : selected.offer_status === "ACCEPTED" ||
                selected.offer_status === "DECLINED" ? (
                <div className="space-y-1 text-sm text-[var(--staff-navy,#102A43)]">
                  <p>
                    Status: <strong>{displayAcceptanceStatus(selected)}</strong>
                  </p>
                  {selected.student_decision_at ? (
                    <p className="text-xs text-[var(--staff-muted,#627D98)]">
                      Recorded at {selected.student_decision_at}
                    </p>
                  ) : null}
                  {selected.decision_confirmation_source ? (
                    <p className="text-xs text-[var(--staff-muted,#627D98)]">
                      Source:{" "}
                      {
                        PLACEMENT_OFFER_DECISION_CONFIRMATION_SOURCE_LABELS[
                          selected.decision_confirmation_source
                        ]
                      }
                      {selected.decision_confirmation_reference
                        ? ` · ${selected.decision_confirmation_reference}`
                        : ""}
                    </p>
                  ) : null}
                </div>
              ) : (
                <p className="text-sm text-[var(--staff-muted,#627D98)]">
                  {canRecordDecision
                    ? "Publish the offer before recording an Accepted or Declined decision."
                    : "Only Placement Admin can record accept/decline decisions."}
                </p>
              )}
            </section>

            {/* C. Joining */}
            <section className="space-y-3 rounded-lg border border-[var(--staff-border,#D9E2EC)] p-3">
              <h3 className="text-sm font-semibold text-[var(--staff-blue,#173B67)]">
                C. Joining details
              </h3>
              {selected.offer_status === "ACCEPTED" && !selected.joining_id ? (
                <form data-issm-confirm="save" action={createJoinAction}>
                  <input type="hidden" name="driveId" value={selected.drive_id} />
                  <input type="hidden" name="offerId" value={selected.offer_id ?? ""} />
                  <Button type="submit" disabled={createJoinPending} loading={createJoinPending} loadingLabel="Creating…">
                    Create joining
                  </Button>
                </form>
              ) : null}

              {selected.joining_id && selected.joining_status === "AWAITING_JOINING" ? (
                <div className="space-y-3">
                  <form data-issm-confirm="save" action={updateJoinAction} className="grid gap-2 sm:grid-cols-2">
                    <input type="hidden" name="driveId" value={selected.drive_id} />
                    <input type="hidden" name="joiningId" value={selected.joining_id} />
                    <label className="text-xs">
                      Joining reference
                      <Input
                        name="joiningReference"
                        defaultValue={selected.joining_reference ?? ""}
                        className="mt-1 h-9"
                      />
                    </label>
                    <label className="text-xs sm:col-span-2">
                      Remarks
                      <Input
                        name="remarks"
                        defaultValue={selected.joining_remarks ?? ""}
                        className="mt-1 h-9"
                      />
                    </label>
                    <Button type="submit" variant="outline" disabled={updateJoinPending}>
                      Update joining details
                    </Button>
                  </form>
                  {canFinalizeJoining ? (
                    <div className="flex flex-wrap gap-3">
                      <form data-issm-confirm="save" action={joinJoinedAction} className="flex items-end gap-2">
                        <input type="hidden" name="driveId" value={selected.drive_id} />
                        <input type="hidden" name="joiningId" value={selected.joining_id} />
                        <label className="text-xs">
                          Actual joining date
                          <Input
                            name="actualJoiningDate"
                            type="date"
                            className="mt-1 h-9"
                            required
                          />
                        </label>
                        <Button type="submit" disabled={joinJoinedPending}>
                          Confirm Joined
                        </Button>
                      </form>
                      <form data-issm-confirm="save" action={joinNotAction} className="flex flex-wrap items-end gap-2">
                        <input type="hidden" name="driveId" value={selected.drive_id} />
                        <input type="hidden" name="joiningId" value={selected.joining_id} />
                        <label className="text-xs">
                          Not joined reason
                          <select
                            name="notJoinedReason"
                            className={cn(PLACEMENT_FILTER_SELECT, "mt-1")}
                            required
                          >
                            {PLACEMENT_NOT_JOINED_REASONS.map((r) => (
                              <option key={r} value={r}>
                                {PLACEMENT_NOT_JOINED_REASON_LABELS[r]}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="text-xs">
                          Details
                          <Input name="notJoinedReasonText" className="mt-1 h-9" />
                        </label>
                        <Button type="submit" variant="outline" disabled={joinNotPending}>
                          Confirm Not Joined
                        </Button>
                      </form>
                    </div>
                  ) : (
                    <p className="text-xs text-[var(--staff-muted,#627D98)]">
                      Joining status: {PLACEMENT_JOINING_STATUS_LABELS.AWAITING_JOINING}. Only
                      Placement Admin can finalize.
                    </p>
                  )}
                </div>
              ) : null}

              {selected.joining_status === "JOINED" || selected.joining_status === "NOT_JOINED" ? (
                <div className="text-sm text-[var(--staff-navy,#102A43)]">
                  <p>
                    Status:{" "}
                    <strong>
                      {selected.joining_status
                        ? PLACEMENT_JOINING_STATUS_LABELS[selected.joining_status]
                        : "—"}
                    </strong>
                  </p>
                  {selected.actual_joining_date ? (
                    <p className="text-xs text-[var(--staff-muted,#627D98)]">
                      Actual joining date: {selected.actual_joining_date}
                    </p>
                  ) : null}
                  {selected.not_joined_reason ? (
                    <p className="text-xs text-[var(--staff-muted,#627D98)]">
                      Reason: {PLACEMENT_NOT_JOINED_REASON_LABELS[selected.not_joined_reason]}
                    </p>
                  ) : null}
                </div>
              ) : null}

              {selected.offer_status !== "ACCEPTED" && !selected.joining_id ? (
                <p className="text-sm text-[var(--staff-muted,#627D98)]">
                  Joining becomes available after Placement Admin records Accepted.
                </p>
              ) : null}
            </section>
          </div>
          <PlacementModalFooter>
            <Button type="button" variant="outline" onClick={() => setSelectedId(null)}>
              Close
            </Button>
          </PlacementModalFooter>
        </PlacementModal>
      ) : null}
    </div>
  );
}
