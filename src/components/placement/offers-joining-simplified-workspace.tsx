"use client";

import { useActionState, useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  BriefcaseBusiness,
  Check,
  CheckCircle2,
  Clock3,
  Eye,
  FileText,
  Settings2,
  UserCheck,
  XCircle,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import {
  normalizeIssmDataTablePageSize,
  type IssmDataTableColumn,
  type IssmDataTableSortState,
} from "@/lib/datatable/initialize-datatable";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  PlacementModal,
  PlacementModalFooter,
} from "@/components/placement/placement-modal";
import {
  PlacementFeedback,
  PlacementPageHeader,
  PlacementStaffSurface,
  PlacementSummaryStats,
  PlacementToolbar,
} from "@/components/placement/placement-ui";
import {
  PLACEMENT_FILTER_SELECT,
  PLACEMENT_TD,
  PLACEMENT_TD_LAST,
} from "@/components/placement/placement-table";
import {
  DEFAULT_PAGE,
  toPositiveInt,
} from "@/lib/pagination";
import { cn } from "@/lib/utils";
import {
  createPlacementJoiningAction,
  createPlacementOfferAction,
  finalizePlacementJoiningJoinedAction,
  finalizePlacementJoiningNotJoinedAction,
  attachPlacementOfferLetterAction,
  getPlacementOfferLetterSignedUrlAction,
  markPlacementOfferLetterReceivedAction,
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
  rosterAcceptanceLabel,
  isDraftClearedRosterRow,
  rosterFinalResultLabel,
  rosterRowCategory,
  type PlacementDriveOutcomeRosterRow,
} from "@/types/placement";
import type { PlacementContextOption } from "@/components/placement/placement-drive-context-bar";
import { validatePlacementOfferLetterUpload } from "@/lib/placement/offer-letter";
import {
  displayJoiningDate,
  displayJoiningStatus,
  displayOfferStatus,
  formatOfferedPackage,
  formatOffersJoiningDate,
  OFFERS_JOINING_EMPTY_STATUS,
  offerStatusTone,
} from "@/lib/placement/offers-joining-display";
import {
  buildPlacementWorkflow,
  placementCurrentStage,
  type PlacementWorkflowStepId,
} from "@/lib/placement/offers-joining-workflow";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type RosterSummary = {
  totalRegistered: number;
  cleared: number;
  actionableCleared: number;
  notCleared: number;
  draftCleared?: number;
  pending: number;
  withOffers: number;
  accepted: number;
  declined: number;
  awaitingJoining: number;
  joined: number;
  notJoined: number;
  letterReceived: number;
};

type Tab = "All Students" | "Cleared" | "Not Cleared" | "Pending";
const TABS: Tab[] = ["All Students", "Cleared", "Not Cleared", "Pending"];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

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

function SectionActionFeedback({ result }: { result: PlacementActionResult | null }) {
  if (!result) return null;
  return (
    <p
      className={cn(
        "text-xs",
        result.ok ? "text-[#16A34A]" : "text-[#DC2626]",
      )}
      role={result.ok ? "status" : "alert"}
    >
      {result.message}
    </p>
  );
}

const FIELD_LABEL = "block text-xs font-medium text-[#627D98]";
const FIELD_CONTROL = "mt-1 h-10 w-full";

function ToneBadge({
  children,
  tone = "neutral",
}: {
  children: string;
  tone?: "neutral" | "ok" | "warn" | "danger" | "info";
}) {
  const colors = {
    ok: "bg-[#E3F9E5] text-[#05603A]",
    warn: "bg-[#FFF3CD] text-[#7D5700]",
    danger: "bg-[#FFE3E3] text-[#A61C00]",
    info: "bg-[#DCEEFB] text-[#173B67]",
    neutral: "bg-[#F0F4F8] text-[#334E68]",
  };
  return (
    <span
      className={cn(
        "inline-flex max-w-full truncate rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ring-inset",
        tone === "ok" && "ring-[#8EEDC7]",
        tone === "warn" && "ring-[#F0C674]",
        tone === "danger" && "ring-[#F5A5A5]",
        tone === "info" && "ring-[#9FB3C8]",
        tone === "neutral" && "ring-[#D9E2EC]",
        colors[tone],
      )}
    >
      {children}
    </span>
  );
}

function FinalResultBadge({ row }: { row: PlacementDriveOutcomeRosterRow }) {
  const label = rosterFinalResultLabel(row);
  const tone =
    label === "Cleared" ? "ok" : label === "Not Cleared" ? "danger" : "warn";
  return <ToneBadge tone={tone}>{label}</ToneBadge>;
}

function decisionBadgeTone(label: string): "ok" | "danger" | "warn" | "neutral" {
  if (label === "Accepted") return "ok";
  if (label === "Declined") return "danger";
  if (label === "Awaiting") return "warn";
  return "neutral";
}

function joiningBadgeTone(label: string): "ok" | "danger" | "warn" | "neutral" | "info" {
  return offerStatusTone(label === "Awaiting" ? "Awaiting Joining" : label);
}

function rosterSortText(row: PlacementDriveOutcomeRosterRow, key: string) {
  switch (key) {
    case "company_drive":
      return `${row.company_name} ${row.drive_title}`;
    case "offer_status":
      return displayOfferStatus(row);
    case "package":
      return row.annual_ctc == null ? "" : String(row.annual_ctc);
    case "offer_date":
      return row.offer_date ?? "";
    case "joining_date":
      return displayJoiningDate(row);
    case "joining_status":
      return displayJoiningStatus(row);
    case "stage":
      return placementCurrentStage(row);
    case "register_number":
      return row.register_number;
    default:
      return row.full_name;
  }
}

// ---------------------------------------------------------------------------
// Manage / View modal
// ---------------------------------------------------------------------------

function ManagePlacementModal({
  row,
  canPublish,
  canRecordDecision,
  canFinalizeJoining,
  onClose,
  onSuccess,
}: {
  row: PlacementDriveOutcomeRosterRow;
  canPublish: boolean;
  canRecordDecision: boolean;
  canFinalizeJoining: boolean;
  onClose: () => void;
  onSuccess: (msg: string) => void;
}) {
  const isActionable = row.is_actionable;
  const category = rosterRowCategory(row);
  const isReadOnly = !isActionable;

  const [decision, setDecision] = useState<"ACCEPTED" | "DECLINED">("ACCEPTED");
  const [declineCode, setDeclineCode] = useState("");

  const [createOfferState, createOfferAction, createOfferPending] = useActionState(
    async (_p: PlacementActionResult | null, fd: FormData) => createPlacementOfferAction(fd),
    null,
  );
  const [updateDraftState, updateDraftAction, updateDraftPending] = useActionState(
    async (_p: PlacementActionResult | null, fd: FormData) => updatePlacementOfferDraftAction(fd),
    null,
  );
  const [transitionState, transitionAction, transitionPending] = useActionState(
    async (_p: PlacementActionResult | null, fd: FormData) => transitionPlacementOfferAction(fd),
    null,
  );
  const [decisionState, decisionAction, decisionPending] = useActionState(
    async (_p: PlacementActionResult | null, fd: FormData) => recordPlacementOfferDecisionAction(fd),
    null,
  );
  const [createJoinState, createJoinAction, createJoinPending] = useActionState(
    async (_p: PlacementActionResult | null, fd: FormData) => createPlacementJoiningAction(fd),
    null,
  );
  const [updateJoinState, updateJoinAction, updateJoinPending] = useActionState(
    async (_p: PlacementActionResult | null, fd: FormData) =>
      updatePlacementJoiningAwaitingAction(fd),
    null,
  );
  const [joinJoinedState, joinJoinedAction, joinJoinedPending] = useActionState(
    async (_p: PlacementActionResult | null, fd: FormData) =>
      finalizePlacementJoiningJoinedAction(fd),
    null,
  );
  const [joinNotState, joinNotAction, joinNotPending] = useActionState(
    async (_p: PlacementActionResult | null, fd: FormData) =>
      finalizePlacementJoiningNotJoinedAction(fd),
    null,
  );
  const [letterReceivedState, letterReceivedAction, letterReceivedPending] = useActionState(
    async (_p: PlacementActionResult | null, fd: FormData) =>
      markPlacementOfferLetterReceivedAction(fd),
    null,
  );
  const [letterUploadState, letterUploadAction, letterUploadPending] = useActionState(
    async (_p: PlacementActionResult | null, fd: FormData) =>
      attachPlacementOfferLetterAction(fd),
    null,
  );
  const [letterAccessBusy, setLetterAccessBusy] = useState(false);
  const [letterAccessError, setLetterAccessError] = useState<string | null>(null);
  const [letterFileError, setLetterFileError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [confirmDecision, setConfirmDecision] = useState(false);
  const workflow = buildPlacementWorkflow(row, {
    canPublish,
    canRecordDecision,
    canFinalizeJoining,
  });
  const [step, setStep] = useState<PlacementWorkflowStepId>(workflow.recommendedStep);
  const activeStep = workflow.steps.find((item) => item.id === step) ?? workflow.steps[0];
  const anyPending =
    createOfferPending ||
    updateDraftPending ||
    transitionPending ||
    decisionPending ||
    createJoinPending ||
    updateJoinPending ||
    joinJoinedPending ||
    joinNotPending ||
    letterReceivedPending ||
    letterUploadPending ||
    letterAccessBusy;

  useEffect(() => {
    if (!anyPending) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [anyPending]);

  function unsavedPrompt() {
    return window.confirm(
      "This step has unsaved changes. They stay in the form until you save. Continue?",
    );
  }

  function tryStep(next: PlacementWorkflowStepId) {
    const target = workflow.steps.find((item) => item.id === next);
    if (!target || target.visual === "blocked" || next === step) return;
    if (dirty && !unsavedPrompt()) return;
    setConfirmDecision(false);
    setStep(next);
  }

  function requestLeave() {
    if (anyPending) return false;
    if (dirty && !unsavedPrompt()) return false;
    return true;
  }

  async function openOfferLetter(mode: "view" | "download") {
    if (!row.offer_id) return;
    setLetterAccessBusy(true);
    setLetterAccessError(null);
    try {
      const fd = new FormData();
      fd.set("offerId", row.offer_id);
      const result = await getPlacementOfferLetterSignedUrlAction(fd);
      if (!result.ok || !result.url) {
        setLetterAccessError(result.message || "Offer letter is not available.");
        return;
      }
      if (mode === "view") {
        window.open(result.url, "_blank", "noopener,noreferrer");
        return;
      }
      const anchor = document.createElement("a");
      anchor.href = result.url;
      anchor.download = result.fileName || "offer-letter";
      anchor.rel = "noopener";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } catch {
      setLetterAccessError("Unable to open the offer letter right now.");
    } finally {
      setLetterAccessBusy(false);
    }
  }

  return (
    <PlacementModal
      title="Manage Placement"
      onClose={() => {
        if (!requestLeave()) return;
        onClose();
      }}
      beforeClose={requestLeave}
      contained
      size="workspace"
    >
      <MutationSuccessWatcher result={createOfferState} onSuccess={onSuccess} />
      <MutationSuccessWatcher result={updateDraftState} onSuccess={onSuccess} />
      <MutationSuccessWatcher result={transitionState} onSuccess={onSuccess} />
      <MutationSuccessWatcher result={decisionState} onSuccess={onSuccess} />
      <MutationSuccessWatcher result={createJoinState} onSuccess={onSuccess} />
      <MutationSuccessWatcher result={updateJoinState} onSuccess={onSuccess} />
      <MutationSuccessWatcher result={joinJoinedState} onSuccess={onSuccess} />
      <MutationSuccessWatcher result={joinNotState} onSuccess={onSuccess} />
      <MutationSuccessWatcher result={letterReceivedState} onSuccess={onSuccess} />
      <MutationSuccessWatcher result={letterUploadState} onSuccess={onSuccess} />

      <div className="flex min-h-0 flex-1 flex-col gap-4">
        <div className="shrink-0 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h3 className="text-lg font-semibold leading-snug text-[#102A43]">{row.full_name}</h3>
            <p className="mt-0.5 text-sm text-[#627D98]">
              {[row.company_name, row.drive_title].filter(Boolean).join(" | ")}
            </p>
            <p className="sr-only">
              {row.full_name}. {row.company_name}. {row.drive_title}. Result:{" "}
              {rosterFinalResultLabel(row)}.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <FinalResultBadge row={row} />
            {isDraftClearedRosterRow(row) ? (
              <ToneBadge tone="warn">Draft — view only</ToneBadge>
            ) : null}
          </div>
        </div>
        <ol
          className="flex flex-col gap-2 md:flex-row"
          aria-label="Placement progress"
        >
          {workflow.steps.map((item, index) => {
            const selected = item.id === step;
            return (
              <li key={item.id} className="min-w-0 flex-1">
                <button
                  type="button"
                  disabled={item.visual === "blocked"}
                  aria-label={item.label}
                  aria-current={selected ? "step" : undefined}
                  title={item.blockedReason ?? item.label}
                  onClick={() => tryStep(item.id)}
                  className={cn(
                    "flex h-12 w-full items-center gap-2 rounded-lg border px-3 text-left text-sm font-medium",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--issm-brand)]",
                    item.visual === "completed" && "border-[#BBF7D0] bg-[#F0FDF4] text-[#166534]",
                    item.visual === "current" && "border-[#173B67] bg-[#F0F4F8] text-[#102A43]",
                    item.visual === "upcoming" && "border-[#D9E2EC] bg-white text-[#627D98]",
                    item.visual === "blocked" && "cursor-not-allowed border-[#E5E7EB] bg-[#F8FAFC] text-[#94A3B8]",
                    selected && item.visual !== "blocked" && "ring-2 ring-[#173B67]",
                  )}
                >
                  <span
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-current text-[11px]"
                    aria-hidden
                  >
                    {item.visual === "completed" ? <Check className="h-3 w-3" /> : index + 1}
                  </span>
                  <span className="min-w-0 truncate leading-tight">{item.label}</span>
                </button>
              </li>
            );
          })}
        </ol>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto scrollbar-hidden overscroll-contain">
        {!isActionable && category === "Not Cleared" ? (
          <PlacementFeedback
            ok={false}
            message="Student did not clear final selection. No offer actions available."
          />
        ) : null}

        {!isActionable && category === "Pending" && !isDraftClearedRosterRow(row) ? (
          <PlacementFeedback
            ok={false}
            message="No final result yet. No offer actions available."
          />
        ) : null}

        {isDraftClearedRosterRow(row) ? (
          <PlacementFeedback
            ok={false}
            message="Draft Cleared — view only until Final Selection is published. Offer management stays locked."
          />
        ) : null}

        <section
          hidden={step !== "offer"}
          className="space-y-4 rounded-xl border border-[var(--staff-border,#D9E2EC)] p-4 sm:p-5"
        >
          <h3 className="text-base font-semibold text-[var(--staff-blue,#173B67)]">Offer Details</h3>
          {activeStep?.visual === "blocked" && step === "offer" ? (
            <p className="text-sm text-[var(--staff-muted,#627D98)]">{activeStep.blockedReason}</p>
          ) : null}

          {/* Create offer (actionable, no offer yet) */}
          {isActionable && !row.offer_id ? (
            <form id="offer-create-form" action={createOfferAction} className="space-y-3" onInput={() => setDirty(true)}>
              <input type="hidden" name="driveId" value={row.drive_id} />
              <input
                type="hidden"
                name="finalSelectionResultId"
                value={row.final_selection_result_id ?? ""}
              />
              <div className="grid gap-4 md:grid-cols-2">
                <label className={FIELD_LABEL}>
                  Offered role
                  <Input
                    name="offeredRole"
                    defaultValue={row.hiring_role}
                    className={FIELD_CONTROL}
                    required
                  />
                </label>
                <label className={FIELD_LABEL}>
                  Employment type
                  <select
                    name="employmentType"
                    defaultValue="FULL_TIME"
                    className={cn(PLACEMENT_FILTER_SELECT, FIELD_CONTROL)}
                    required
                  >
                    {PLACEMENT_OFFER_EMPLOYMENT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {PLACEMENT_OFFER_EMPLOYMENT_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={FIELD_LABEL}>
                  Offer date
                  <Input name="offerDate" type="date" className={FIELD_CONTROL} />
                </label>
                <label className={FIELD_LABEL}>
                  Annual CTC
                  <Input name="annualCtc" className={FIELD_CONTROL} />
                </label>
                <label className={FIELD_LABEL}>
                  Work location
                  <Input name="offeredLocation" className={FIELD_CONTROL} />
                </label>
                <label className={FIELD_LABEL}>
                  Expected joining date
                  <Input name="expectedJoiningDate" type="date" className={FIELD_CONTROL} />
                </label>
                <label className={cn(FIELD_LABEL, "sm:col-span-2")}>
                  Offer letter reference
                  <Input name="offerLetterReference" className={FIELD_CONTROL} maxLength={500} />
                </label>
                <label className={cn(FIELD_LABEL, "sm:col-span-2")}>
                  Remarks
                  <Input name="staffRemarks" className={FIELD_CONTROL} maxLength={4000} />
                </label>
              </div>
            </form>
          ) : null}

          {/* Edit/view existing offer */}
          {row.offer_id ? (
            <div className="space-y-3">
              {isReadOnly ? (
                <div className="grid gap-1 text-sm text-[var(--staff-navy,#102A43)]">
                  <p>Role: {row.offered_role ?? row.hiring_role}</p>
                  {row.annual_ctc ? <p>CTC: {row.annual_ctc}</p> : null}
                  {row.offer_date ? <p>Offer date: {row.offer_date}</p> : null}
                  {row.offered_location ? <p>Location: {row.offered_location}</p> : null}
                  <p>Status: {row.offer_status}</p>
                </div>
              ) : (
                <form
                  id="offer-draft-form"
                  action={updateDraftAction}
                  className="space-y-3"
                  onInput={() => setDirty(true)}
                  onSubmit={() => setDirty(false)}
                >
                  <input type="hidden" name="driveId" value={row.drive_id} />
                  <input type="hidden" name="offerId" value={row.offer_id} />
                  <div className="grid gap-4 md:grid-cols-2">
                    <label className={FIELD_LABEL}>
                      Offered role
                      <Input
                        name="offeredRole"
                        defaultValue={row.offered_role ?? ""}
                        className={FIELD_CONTROL}
                        required
                        disabled={
                          row.offer_status !== "DRAFT" && row.offer_status !== "READY_TO_PUBLISH"
                        }
                      />
                    </label>
                    <label className={FIELD_LABEL}>
                      Employment type
                      <select
                        name="employmentType"
                        defaultValue={row.employment_type ?? "FULL_TIME"}
                        className={cn(PLACEMENT_FILTER_SELECT, FIELD_CONTROL)}
                        required
                        disabled={
                          row.offer_status !== "DRAFT" && row.offer_status !== "READY_TO_PUBLISH"
                        }
                      >
                        {PLACEMENT_OFFER_EMPLOYMENT_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {PLACEMENT_OFFER_EMPLOYMENT_TYPE_LABELS[t]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className={FIELD_LABEL}>
                      Offer date
                      <Input
                        name="offerDate"
                        type="date"
                        defaultValue={row.offer_date?.slice(0, 10) ?? ""}
                        className={FIELD_CONTROL}
                        disabled={
                          row.offer_status !== "DRAFT" && row.offer_status !== "READY_TO_PUBLISH"
                        }
                      />
                    </label>
                    <label className={FIELD_LABEL}>
                      Annual CTC
                      <Input
                        name="annualCtc"
                        defaultValue={row.annual_ctc ?? ""}
                        className={FIELD_CONTROL}
                        disabled={
                          row.offer_status !== "DRAFT" && row.offer_status !== "READY_TO_PUBLISH"
                        }
                      />
                    </label>
                    <label className={FIELD_LABEL}>
                      Work location
                      <Input
                        name="offeredLocation"
                        defaultValue={row.offered_location ?? ""}
                        className={FIELD_CONTROL}
                        disabled={
                          row.offer_status !== "DRAFT" && row.offer_status !== "READY_TO_PUBLISH"
                        }
                      />
                    </label>
                    <label className={FIELD_LABEL}>
                      Expected joining date
                      <Input
                        name="expectedJoiningDate"
                        type="date"
                        defaultValue={row.expected_joining_date?.slice(0, 10) ?? ""}
                        className={FIELD_CONTROL}
                        disabled={
                          row.offer_status !== "DRAFT" && row.offer_status !== "READY_TO_PUBLISH"
                        }
                      />
                    </label>
                    <label className={cn(FIELD_LABEL, "sm:col-span-2")}>
                      Offer letter reference
                      <Input
                        name="offerLetterReference"
                        defaultValue={row.offer_letter_reference ?? ""}
                        className={FIELD_CONTROL}
                        disabled={
                          row.offer_status !== "DRAFT" && row.offer_status !== "READY_TO_PUBLISH"
                        }
                      />
                    </label>
                    <label className={cn(FIELD_LABEL, "sm:col-span-2")}>
                      Remarks
                      <Input
                        name="staffRemarks"
                        defaultValue={row.staff_remarks ?? ""}
                        className={FIELD_CONTROL}
                        disabled={
                          row.offer_status !== "DRAFT" && row.offer_status !== "READY_TO_PUBLISH"
                        }
                      />
                    </label>
                  </div>
                </form>
              )}

              {/* Offer transitions (actionable only) */}
              {!isReadOnly ? (
                <div className="flex flex-wrap gap-2">
                  {row.offer_status === "DRAFT" ? (
                    <form action={transitionAction}>
                      <input type="hidden" name="driveId" value={row.drive_id} />
                      <input type="hidden" name="id" value={row.offer_id} />
                      <input type="hidden" name="expectedStatus" value="DRAFT" />
                      <input type="hidden" name="nextStatus" value="READY_TO_PUBLISH" />
                      <Button type="submit" variant="outline" disabled={transitionPending}>
                        Mark ready
                      </Button>
                    </form>
                  ) : null}
                  {row.offer_status === "READY_TO_PUBLISH" && canPublish ? (
                    <form action={transitionAction}>
                      <input type="hidden" name="driveId" value={row.drive_id} />
                      <input type="hidden" name="id" value={row.offer_id} />
                      <input type="hidden" name="expectedStatus" value="READY_TO_PUBLISH" />
                      <input type="hidden" name="nextStatus" value="PUBLISHED" />
                      <Button type="submit" disabled={transitionPending}>
                        Publish offer
                      </Button>
                    </form>
                  ) : null}
                  {row.offer_status === "READY_TO_PUBLISH" ? (
                    <form action={transitionAction}>
                      <input type="hidden" name="driveId" value={row.drive_id} />
                      <input type="hidden" name="id" value={row.offer_id} />
                      <input type="hidden" name="expectedStatus" value="READY_TO_PUBLISH" />
                      <input type="hidden" name="nextStatus" value="DRAFT" />
                      <Button type="submit" variant="outline" disabled={transitionPending}>
                        Revert to draft
                      </Button>
                    </form>
                  ) : null}
                  {(row.offer_status === "PUBLISHED" || row.offer_status === "ACCEPTED") &&
                  canPublish ? (
                    <form action={transitionAction} className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="driveId" value={row.drive_id} />
                      <input type="hidden" name="id" value={row.offer_id} />
                      <input type="hidden" name="expectedStatus" value={row.offer_status} />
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
              ) : null}

              {row.offer_status === "PUBLISHED" || row.offer_status === "ACCEPTED" ? (
                <p className="text-xs text-[var(--staff-muted,#627D98)]">
                  Issued in ISSM. Does not confirm a received company letter.
                </p>
              ) : null}
            </div>
          ) : null}

          {/* No offer and not actionable */}
          {!row.offer_id && !isActionable ? (
            <p className="text-sm text-[var(--staff-muted,#627D98)]">
              {category === "Cleared"
                ? "Publish Final Selection to enable offer creation."
                : "No offer applicable."}
            </p>
          ) : null}
        </section>

        {row.offer_id && isActionable ? (
          <section
            hidden={step !== "letter"}
            className="space-y-4 rounded-xl border border-[var(--staff-border,#D9E2EC)] p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-base font-semibold text-[var(--staff-blue,#173B67)]">Offer Letter</h3>
              <ToneBadge
                tone={
                  row.offer_letter_received_at
                    ? "ok"
                    : row.offer_letter_file_name || row.offer_letter_storage_path
                      ? "warn"
                      : "neutral"
                }
              >
                {row.offer_letter_received_at
                  ? "Received"
                  : row.offer_letter_file_name || row.offer_letter_storage_path
                    ? "Uploaded"
                    : "Awaiting"}
              </ToneBadge>
            </div>
            {row.offer_letter_file_name || row.offer_letter_storage_path ? (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="flex items-center gap-2 text-sm font-medium text-[var(--staff-navy,#102A43)]">
                    <FileText className="h-4 w-4 shrink-0 text-[#627D98]" aria-hidden />
                    <span className="truncate">{row.offer_letter_file_name || "Offer letter file"}</span>
                  </p>
                  {row.offer_letter_uploaded_at ? (
                    <p className="mt-0.5 text-xs text-[#627D98]">
                      Uploaded {new Date(row.offer_letter_uploaded_at).toLocaleDateString()}
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={letterAccessBusy || !row.offer_letter_storage_path}
                    onClick={() => void openOfferLetter("view")}
                  >
                    {letterAccessBusy ? "Opening…" : "View"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={letterAccessBusy || !row.offer_letter_storage_path}
                    onClick={() => void openOfferLetter("download")}
                  >
                    Download
                  </Button>
                </div>
              </div>
            ) : (
              <p className="text-sm text-[#627D98]">No file uploaded.</p>
            )}
            {letterAccessError ? (
              <p className="text-xs text-[#DC2626]" role="alert">
                {letterAccessError}
              </p>
            ) : null}
            {!isReadOnly && canPublish ? (
              <form
                action={letterUploadAction}
                className="space-y-2"
                onSubmit={(event) => {
                  const field = event.currentTarget.elements.namedItem("offerLetterFile");
                  const file = field instanceof HTMLInputElement ? field.files?.[0] : undefined;
                  if (!file) {
                    setLetterFileError("Choose a file to upload.");
                    event.preventDefault();
                    return;
                  }
                  const validation = validatePlacementOfferLetterUpload({
                    fileName: file.name,
                    mimeType: file.type,
                    byteSize: file.size,
                  });
                  if (!validation.ok) {
                    setLetterFileError(validation.message);
                    event.preventDefault();
                    return;
                  }
                  setLetterFileError(null);
                }}
              >
                <input type="hidden" name="offerId" value={row.offer_id} />
                <label className={FIELD_LABEL}>
                  {row.offer_letter_file_name || row.offer_letter_storage_path
                    ? "Replace Offer Letter"
                    : "Upload Offer Letter"}
                  <Input
                    name="offerLetterFile"
                    type="file"
                    accept=".pdf,application/pdf"
                    className="mt-1 h-10 cursor-pointer bg-white text-sm"
                    required
                    disabled={letterUploadPending}
                  />
                </label>
                <p className="text-xs text-[#627D98]">
                  PDF only · Max 10 MB. Replace keeps previous files. Upload does not mark Received.
                </p>
                <Button type="submit" size="sm" disabled={letterUploadPending || anyPending}>
                  {letterUploadPending
                    ? "Uploading…"
                    : row.offer_letter_file_name || row.offer_letter_storage_path
                      ? "Replace Letter"
                      : "Upload Letter"}
                </Button>
                {letterFileError ? (
                  <p className="text-xs text-[#DC2626]" role="alert">
                    {letterFileError}
                  </p>
                ) : null}
                <SectionActionFeedback result={letterUploadState} />
              </form>
            ) : null}
            {!isReadOnly && canPublish && !row.offer_letter_received_at ? (
              <form action={letterReceivedAction} className="space-y-2">
                <input type="hidden" name="offerId" value={row.offer_id} />
                <Button
                  type="submit"
                  variant="outline"
                  size="sm"
                  disabled={letterReceivedPending || anyPending}
                >
                  {letterReceivedPending ? "Recording…" : "Mark as Received"}
                </Button>
                <SectionActionFeedback result={letterReceivedState} />
              </form>
            ) : null}
            {row.offer_letter_reference ? (
              <p className="text-xs text-[#627D98]">Reference: {row.offer_letter_reference}</p>
            ) : null}
          </section>
        ) : null}

        <section
          hidden={step !== "decision"}
          className="space-y-4 rounded-xl border border-[var(--staff-border,#D9E2EC)] p-4 sm:p-5"
        >
          <h3 className="text-base font-semibold text-[var(--staff-blue,#173B67)]">Student Decision</h3>
          {activeStep?.visual === "blocked" && step === "decision" ? (
            <p className="text-sm text-[var(--staff-muted,#627D98)]">{activeStep.blockedReason}</p>
          ) : null}
          {row.offer_status === "PUBLISHED" && canRecordDecision && !isReadOnly ? (
            <form action={decisionAction} className="space-y-3">
              <input type="hidden" name="driveId" value={row.drive_id} />
              <input type="hidden" name="offerId" value={row.offer_id ?? ""} />
              <div className="grid gap-4 sm:grid-cols-2">
                <label className={FIELD_LABEL}>
                  Decision
                  <select
                    name="decision"
                    className={cn(PLACEMENT_FILTER_SELECT, FIELD_CONTROL)}
                    value={decision}
                    onChange={(e) => setDecision(e.target.value as "ACCEPTED" | "DECLINED")}
                    required
                  >
                    <option value="ACCEPTED">Accepted</option>
                    <option value="DECLINED">Declined</option>
                  </select>
                </label>
                <label className={FIELD_LABEL}>
                  Decision date
                  <Input name="decisionDate" type="date" className={FIELD_CONTROL} />
                </label>
                <label className={FIELD_LABEL}>
                  Confirmation source
                  <select
                    name="confirmationSource"
                    className={cn(PLACEMENT_FILTER_SELECT, FIELD_CONTROL)}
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
                <label className={FIELD_LABEL}>
                  Confirmation reference
                  <Input name="confirmationReference" className={FIELD_CONTROL} maxLength={500} />
                </label>
                {decision === "DECLINED" ? (
                  <>
                    <label className={FIELD_LABEL}>
                      Decline reason
                      <select
                        name="declineReasonCode"
                        className={cn(PLACEMENT_FILTER_SELECT, FIELD_CONTROL)}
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
                    <label className={FIELD_LABEL}>
                      Decline details
                      <Input name="declineReasonText" className={FIELD_CONTROL} maxLength={1000} />
                    </label>
                  </>
                ) : null}
                <label className={cn(FIELD_LABEL, "sm:col-span-2")}>
                  Notes
                  <Input name="decisionNotes" className={FIELD_CONTROL} maxLength={2000} />
                </label>
              </div>
              {confirmDecision ? (
                <div className="space-y-2 rounded-md border border-[#D9E2EC] bg-[#F8FAFC] p-3" role="group" aria-label="Confirm student decision">
                  <p className="text-sm text-[#102A43]">
                    Record this decision as {decision === "ACCEPTED" ? "Accepted" : "Declined"}?
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" disabled={decisionPending}>
                      {decisionPending ? "Recording…" : `Confirm ${decision === "ACCEPTED" ? "Accepted" : "Declined"}`}
                    </Button>
                    <Button type="button" variant="outline" onClick={() => setConfirmDecision(false)} disabled={decisionPending}>
                      Back
                    </Button>
                  </div>
                </div>
              ) : (
                <Button type="button" disabled={decisionPending} onClick={() => setConfirmDecision(true)}>
                  Record Decision
                </Button>
              )}
            </form>
          ) : row.offer_status === "ACCEPTED" || row.offer_status === "DECLINED" ? (
            <div className="space-y-2 text-sm text-[var(--staff-navy,#102A43)]">
              <div className="flex flex-wrap items-center gap-2">
                <ToneBadge tone={decisionBadgeTone(rosterAcceptanceLabel(row))}>
                  {rosterAcceptanceLabel(row)}
                </ToneBadge>
                {row.student_decision_at ? (
                  <span className="text-xs text-[#627D98]">
                    {new Date(row.student_decision_at).toLocaleDateString()}
                  </span>
                ) : null}
              </div>
              {row.decision_confirmation_source ? (
                <p className="text-xs text-[var(--staff-muted,#627D98)]">
                  Source:{" "}
                  {PLACEMENT_OFFER_DECISION_CONFIRMATION_SOURCE_LABELS[row.decision_confirmation_source]}
                  {row.decision_confirmation_reference
                    ? ` · ${row.decision_confirmation_reference}`
                    : ""}
                </p>
              ) : null}
            </div>
          ) : (
            <p className="text-sm text-[var(--staff-muted,#627D98)]">
              {!row.offer_id
                ? "Create and publish an offer first."
                : canRecordDecision
                  ? "Publish the offer before recording an Accepted or Declined decision."
                  : "Only Placement Admin can record accept/decline decisions."}
            </p>
          )}
        </section>

          <section
            hidden={step !== "joining"}
            className="space-y-4 rounded-xl border border-[var(--staff-border,#D9E2EC)] p-4 sm:p-5"
          >
            <h3 className="text-base font-semibold text-[var(--staff-blue,#173B67)]">Joining</h3>
            {activeStep?.visual === "blocked" && step === "joining" ? (
              <p className="text-sm text-[var(--staff-muted,#627D98)]">{activeStep.blockedReason}</p>
            ) : null}

          {row.offer_status === "ACCEPTED" && !row.joining_id && !isReadOnly ? (
            <form action={createJoinAction}>
              <input type="hidden" name="driveId" value={row.drive_id} />
              <input type="hidden" name="offerId" value={row.offer_id ?? ""} />
              <Button type="submit" disabled={createJoinPending}>
                {createJoinPending ? "Creating…" : "Create joining"}
              </Button>
            </form>
          ) : null}

          {row.joining_id && row.joining_status === "AWAITING_JOINING" && !isReadOnly ? (
            <div className="space-y-3">
              <form action={updateJoinAction} className="grid gap-2 sm:grid-cols-2">
                <input type="hidden" name="driveId" value={row.drive_id} />
                <input type="hidden" name="joiningId" value={row.joining_id} />
                <label className={FIELD_LABEL}>
                  Joining reference
                  <Input
                    name="joiningReference"
                    defaultValue={row.joining_reference ?? ""}
                    className={FIELD_CONTROL}
                  />
                </label>
                <label className={cn(FIELD_LABEL, "sm:col-span-2")}>
                  Remarks
                  <Input
                    name="remarks"
                    defaultValue={row.joining_remarks ?? ""}
                    className={FIELD_CONTROL}
                  />
                </label>
                <Button type="submit" variant="outline" disabled={updateJoinPending}>
                  Update joining details
                </Button>
              </form>
              {canFinalizeJoining ? (
                <div className="flex flex-wrap gap-3">
                  <form action={joinJoinedAction} className="flex items-end gap-2">
                    <input type="hidden" name="driveId" value={row.drive_id} />
                    <input type="hidden" name="joiningId" value={row.joining_id} />
                    <label className={FIELD_LABEL}>
                      Actual joining date
                      <Input
                        name="actualJoiningDate"
                        type="date"
                        className={FIELD_CONTROL}
                        required
                      />
                    </label>
                    <Button type="submit" disabled={joinJoinedPending}>
                      Confirm Joining
                    </Button>
                  </form>
                  <form action={joinNotAction} className="flex flex-wrap items-end gap-2">
                    <input type="hidden" name="driveId" value={row.drive_id} />
                    <input type="hidden" name="joiningId" value={row.joining_id} />
                    <label className={FIELD_LABEL}>
                      Not joined reason
                      <select
                        name="notJoinedReason"
                        className={cn(PLACEMENT_FILTER_SELECT, FIELD_CONTROL)}
                        required
                      >
                        {PLACEMENT_NOT_JOINED_REASONS.map((r) => (
                          <option key={r} value={r}>
                            {PLACEMENT_NOT_JOINED_REASON_LABELS[r]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className={FIELD_LABEL}>
                      Details
                      <Input name="notJoinedReasonText" className={FIELD_CONTROL} />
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

          {row.joining_status === "JOINED" || row.joining_status === "NOT_JOINED" ? (
            <div className="space-y-2 text-sm text-[var(--staff-navy,#102A43)]">
              <ToneBadge
                tone={joiningBadgeTone(
                  row.joining_status ? PLACEMENT_JOINING_STATUS_LABELS[row.joining_status] : "—",
                )}
              >
                {row.joining_status ? PLACEMENT_JOINING_STATUS_LABELS[row.joining_status] : "—"}
              </ToneBadge>
              {row.actual_joining_date ? (
                <p className="text-xs text-[#627D98]">Joined on {row.actual_joining_date}</p>
              ) : null}
              {row.not_joined_reason ? (
                <p className="text-xs text-[var(--staff-muted,#627D98)]">
                  Reason: {PLACEMENT_NOT_JOINED_REASON_LABELS[row.not_joined_reason]}
                </p>
              ) : null}
            </div>
          ) : null}

          {!row.joining_id && row.offer_status !== "ACCEPTED" ? (
            <p className="text-sm text-[var(--staff-muted,#627D98)]">
              Joining becomes available after Placement Admin records Accepted.
            </p>
          ) : null}
        </section>
        </div>
      </div>

      <PlacementModalFooter sticky className="shrink-0">
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            if (!requestLeave()) return;
            onClose();
          }}
          disabled={anyPending}
        >
          Close
        </Button>
        {step === "offer" && isActionable && !row.offer_id ? (
          <Button type="submit" form="offer-create-form" disabled={createOfferPending || anyPending}>
            {createOfferPending ? "Saving…" : "Save Draft"}
          </Button>
        ) : null}
        {step === "offer" &&
        (row.offer_status === "DRAFT" || row.offer_status === "READY_TO_PUBLISH") &&
        !isReadOnly ? (
          <Button type="submit" form="offer-draft-form" disabled={updateDraftPending || anyPending}>
            {updateDraftPending ? "Saving…" : "Save Draft"}
          </Button>
        ) : null}
        {step === "offer" && workflow.steps.find((item) => item.id === "letter")?.visual !== "blocked" ? (
          <Button type="button" variant="outline" onClick={() => tryStep("letter")}>
            Continue
          </Button>
        ) : null}
        {step === "letter" ? (
          <Button type="button" variant="outline" onClick={() => tryStep("offer")}>
            Offer Details
          </Button>
        ) : null}
        {step === "decision" && workflow.steps.find((item) => item.id === "joining")?.visual !== "blocked" ? (
          <Button type="button" onClick={() => tryStep("joining")}>
            Continue
          </Button>
        ) : null}
      </PlacementModalFooter>
    </PlacementModal>
  );
}

// ---------------------------------------------------------------------------
// Main workspace
// ---------------------------------------------------------------------------

export function OffersJoiningSimplifiedWorkspace({
  companies,
  drives,
  rows,
  summary,
  canRecordDecision,
  canPublish,
  canFinalizeJoining,
  configured,
  loadError,
  selectedCompanyId,
  selectedDriveId,
}: {
  companies: PlacementContextOption[];
  drives: PlacementContextOption[];
  rows: PlacementDriveOutcomeRosterRow[];
  summary: RosterSummary | null;
  canRecordDecision: boolean;
  canPublish: boolean;
  canFinalizeJoining: boolean;
  configured: boolean;
  loadError?: string;
  selectedCompanyId?: string;
  selectedDriveId?: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();

  const page = toPositiveInt(searchParams.get("page"), DEFAULT_PAGE);
  const pageSize = normalizeIssmDataTablePageSize(searchParams.get("pageSize"));
  const search = (searchParams.get("search") ?? "").trim();
  const sortKey = searchParams.get("sortKey");
  const sortDirection = searchParams.get("sortDirection") === "desc" ? "desc" : "asc";
  const sort = useMemo<IssmDataTableSortState>(
    () => (sortKey ? { key: sortKey, direction: sortDirection } : null),
    [sortKey, sortDirection],
  );
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [activeTab, setActiveTab] = useState<Tab>("All Students");
  const [offerFilter, setOfferFilter] = useState("ALL");
  const [joiningFilter, setJoiningFilter] = useState("ALL");
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Filtered rows by tab + offer/joining + search (one row per result/registration)
  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return rows.filter((row) => {
      const cat = rosterRowCategory(row);
      if (activeTab === "Cleared" && cat !== "Cleared") return false;
      if (activeTab === "Not Cleared" && cat !== "Not Cleared") return false;
      if (activeTab === "Pending" && cat !== "Pending") return false;
      if (offerFilter !== "ALL" && displayOfferStatus(row) !== offerFilter) return false;
      if (joiningFilter !== "ALL" && displayJoiningStatus(row) !== joiningFilter) return false;
      if (!q) return true;
      const hay = [
        row.full_name,
        row.register_number,
        row.department ?? "",
        row.company_name,
        row.drive_title,
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [rows, activeTab, offerFilter, joiningFilter, search]);

  const ordered = useMemo(() => {
    const key = sort?.key ?? "full_name";
    const direction = sort?.direction === "desc" ? -1 : 1;
    return filtered.slice().sort((left, right) => {
      const primary = rosterSortText(left, key).localeCompare(rosterSortText(right, key), "en", {
        sensitivity: "base",
        numeric: true,
      });
      if (primary !== 0) return primary * direction;
      if (left.registration_id === right.registration_id) return 0;
      return left.registration_id < right.registration_id ? -1 : 1;
    });
  }, [filtered, sort]);

  const pageCount = Math.max(1, Math.ceil(ordered.length / pageSize));
  const safePage = Math.min(page, pageCount);
  const pagedRows = useMemo(() => {
    const from = (safePage - 1) * pageSize;
    return ordered.slice(from, from + pageSize);
  }, [ordered, safePage, pageSize]);

  const columns = useMemo<IssmDataTableColumn<PlacementDriveOutcomeRosterRow>[]>(
    () => [
      { key: "full_name", label: "Student", getValue: (row) => row.full_name },
      {
        key: "company_drive",
        label: "Company / Drive",
        getValue: (row) => `${row.company_name} ${row.drive_title}`,
      },
      {
        key: "offer_status",
        label: "Offer status",
        getValue: (row) => displayOfferStatus(row),
      },
      {
        key: "package",
        label: "Offered package",
        getValue: (row) => (row.annual_ctc == null ? "" : String(row.annual_ctc)),
      },
      {
        key: "offer_date",
        label: "Offer date",
        getValue: (row) => row.offer_date ?? "",
      },
      {
        key: "joining_date",
        label: "Joining date",
        getValue: (row) => displayJoiningDate(row),
      },
      {
        key: "joining_status",
        label: "Joining status",
        getValue: (row) => displayJoiningStatus(row),
      },
      {
        key: "stage",
        label: "Current stage",
        getValue: (row) => placementCurrentStage(row),
      },
      { key: "actions", label: "Actions", sortable: false, getValue: () => "" },
    ],
    [],
  );

  function rosterHref(next: {
    page?: number;
    pageSize?: number;
    search?: string;
    sort?: IssmDataTableSortState;
  }) {
    const params = new URLSearchParams(searchParams.toString());
    if (selectedCompanyId) params.set("companyId", selectedCompanyId);
    if (selectedDriveId) params.set("driveId", selectedDriveId);
    const nextPage = next.page ?? safePage;
    if (nextPage > 1) params.set("page", String(nextPage));
    else params.delete("page");
    const nextSize = next.pageSize ?? pageSize;
    if (nextSize !== 25) params.set("pageSize", String(nextSize));
    else params.delete("pageSize");
    const nextSearch = next.search ?? search;
    if (nextSearch) params.set("search", nextSearch);
    else params.delete("search");
    const nextSort = "sort" in next ? next.sort : sort;
    if (nextSort) {
      params.set("sortKey", nextSort.key);
      params.set("sortDirection", nextSort.direction);
    } else {
      params.delete("sortKey");
      params.delete("sortDirection");
    }
    return `/placements/offers?${params.toString()}`;
  }

  function navigateRoster(next: {
    page?: number;
    pageSize?: number;
    search?: string;
    sort?: IssmDataTableSortState;
  }) {
    startTransition(() => {
      router.push(rosterHref(next));
    });
  }

  function onServerQueryChange(query: {
    page: number;
    pageSize: number;
    search: string;
    sort: IssmDataTableSortState;
  }) {
    const run = () =>
      navigateRoster({
        page: query.page,
        pageSize: query.pageSize,
        search: query.search,
        sort: query.sort,
      });
    if (query.search !== search) {
      if (searchTimer.current) clearTimeout(searchTimer.current);
      searchTimer.current = setTimeout(run, 250);
      return;
    }
    if (searchTimer.current) clearTimeout(searchTimer.current);
    run();
  }

  useEffect(
    () => () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    },
    [],
  );

  const selectedRow = useMemo(
    () =>
      rows.find(
        (r) =>
          (r.final_selection_result_id ?? r.registration_id) === selectedStudentId ||
          r.registration_id === selectedStudentId,
      ) ?? null,
    [rows, selectedStudentId],
  );

  function onCompanyChange(companyId: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("companyId", companyId);
    params.delete("driveId");
    router.push(`/placements/offers?${params.toString()}`);
  }

  function onDriveChange(driveId: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (driveId) {
      params.set("driveId", driveId);
    } else {
      params.delete("driveId");
    }
    router.push(`/placements/offers?${params.toString()}`);
  }

  function handleSuccess(msg: string) {
    setFeedback(msg);
    router.refresh();
  }

  if (!configured) {
    return (
      <div className="space-y-6">
        <PlacementStaffSurface className="space-y-4">
          <PlacementPageHeader title="Offers & Joining" />
          <p className="text-sm text-[var(--issm-muted)]" role="status">
            Configure Supabase to manage Offers & Joining.
          </p>
        </PlacementStaffSurface>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PlacementStaffSurface className="space-y-4">
      <PlacementPageHeader title="Offers & Joining" />

      {loadError ? <PlacementFeedback ok={false} message={loadError} /> : null}
      {feedback ? <PlacementFeedback ok message={feedback} /> : null}

      <PlacementToolbar className="sm:grid sm:grid-cols-2 sm:items-end">
        <div className="flex min-w-0 flex-col gap-1">
          <label className={FIELD_LABEL}>Company</label>
          <select
            className={cn(PLACEMENT_FILTER_SELECT, "h-10 w-full min-w-0 rounded-[10px] border-[#E5E7EB] bg-white")}
            value={selectedCompanyId ?? ""}
            onChange={(e) => onCompanyChange(e.target.value)}
          >
            <option value="">Select Company</option>
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <label className={FIELD_LABEL}>Drive</label>
          <select
            className={cn(PLACEMENT_FILTER_SELECT, "h-10 w-full min-w-0 rounded-[10px] border-[#E5E7EB] bg-white")}
            value={selectedDriveId ?? ""}
            onChange={(e) => onDriveChange(e.target.value)}
            disabled={!selectedCompanyId || drives.length === 0}
          >
            <option value="">
              {selectedCompanyId ? "Select Drive" : "Select Company first"}
            </option>
            {drives.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
        </div>
      </PlacementToolbar>

      {/* When drive selected, show roster */}
      {selectedDriveId ? (
        <>
          {/* Summary cards */}
          {summary ? (
            <>
              <PlacementSummaryStats
                items={[
                  {
                    label: "Total Participants",
                    value: summary.totalRegistered,
                    icon: UserCheck,
                  },
                  { label: "Cleared", value: summary.cleared, icon: CheckCircle2 },
                  { label: "Not Cleared", value: summary.notCleared, icon: XCircle },
                  { label: "Pending", value: summary.pending, icon: Clock3 },
                  {
                    label: "Offer Letters Received",
                    value: summary.letterReceived,
                    icon: FileText,
                  },
                  { label: "Accepted", value: summary.accepted, icon: CheckCircle2 },
                  { label: "Joined", value: summary.joined, icon: UserCheck },
                  {
                    label: "Offers Issued",
                    value: summary.withOffers,
                    icon: BriefcaseBusiness,
                  },
                ]}
              />
            </>
          ) : null}

          {/* Tabs */}
          <div className="flex flex-wrap gap-1 border-b border-[var(--staff-border,#D9E2EC)]">
            {TABS.map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => {
                  setActiveTab(tab);
                  navigateRoster({ page: 1 });
                }}
                className={cn(
                  "min-h-10 rounded-t px-3 py-2 text-sm font-medium transition-colors",
                  activeTab === tab
                    ? "border-b-2 border-[var(--staff-blue,#173B67)] text-[var(--staff-navy,#102A43)]"
                    : "text-[var(--staff-muted,#627D98)] hover:text-[var(--staff-navy,#102A43)]",
                )}
              >
                {tab}
                {tab !== "All Students" ? (
                  <span className="ml-1.5 rounded-full bg-[var(--staff-surface,#F0F4F8)] px-1.5 py-0.5 text-xs">
                    {tab === "Cleared"
                      ? summary?.cleared ?? 0
                      : tab === "Not Cleared"
                        ? summary?.notCleared ?? 0
                        : summary?.pending ?? 0}
                  </span>
                ) : (
                  <span className="ml-1.5 rounded-full bg-[var(--staff-surface,#F0F4F8)] px-1.5 py-0.5 text-xs">
                    {summary?.totalRegistered ?? 0}
                  </span>
                )}
              </button>
            ))}
          </div>

          <PlacementToolbar className="sm:grid sm:grid-cols-2 sm:items-end">
            <div className="flex min-w-0 flex-col gap-1">
              <label className={FIELD_LABEL}>Offer status</label>
              <select
                className={cn(PLACEMENT_FILTER_SELECT, "h-10 w-full min-w-0 rounded-[10px] border-[#E5E7EB] bg-white")}
                value={offerFilter}
                onChange={(event) => {
                  setOfferFilter(event.target.value);
                  navigateRoster({ page: 1 });
                }}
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
                ].map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <label className={FIELD_LABEL}>Joining status</label>
              <select
                className={cn(PLACEMENT_FILTER_SELECT, "h-10 w-full min-w-0 rounded-[10px] border-[#E5E7EB] bg-white")}
                value={joiningFilter}
                onChange={(event) => {
                  setJoiningFilter(event.target.value);
                  navigateRoster({ page: 1 });
                }}
              >
                <option value="ALL">All joining statuses</option>
                {[
                  "Not started",
                  "Awaiting Joining",
                  "Joined",
                  "Not Joined",
                  OFFERS_JOINING_EMPTY_STATUS,
                ].map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </select>
            </div>
          </PlacementToolbar>

          <div className="issm-placements-directory overflow-x-auto">
            <IssmDataTable
              tableId="placement-offers-joining"
              mode="server"
              rows={pagedRows}
              columns={columns}
              getRowKey={(row) => row.final_selection_result_id ?? row.registration_id}
              serverTotal={ordered.length}
              serverPage={safePage}
              serverPageSize={pageSize}
              serverSearch={search}
              serverSort={sort}
              onServerQueryChange={onServerQueryChange}
              loading={pending}
              emptyMessage={
                offerFilter !== "ALL" || joiningFilter !== "ALL" || search
                  ? "No students match these filters. Clear offer/joining filters or search to broaden results."
                  : activeTab === "Cleared"
                    ? "No cleared students on this drive yet. Publish Final Selection results to populate Offers & Joining."
                    : activeTab === "Pending"
                      ? "No pending students on this drive."
                      : activeTab === "Not Cleared"
                        ? "No not-cleared students on this drive."
                        : "No registered students on this drive."
              }
              searchPlaceholder="Search name, register number, company, or drive"
              tableClassName="min-w-[1280px]"
              renderRow={(row) => {
                    const cat = rosterRowCategory(row);
                    const isManageable = row.is_actionable && cat === "Cleared";
                    const offerLabel = displayOfferStatus(row);
                    const joiningLabel = displayJoiningStatus(row);
                    const stage = placementCurrentStage(row);
                    const guide = buildPlacementWorkflow(row, {
                      canPublish,
                      canRecordDecision,
                      canFinalizeJoining,
                    });
                    const rowKey = row.final_selection_result_id ?? row.registration_id;
                    return (
                      <>
                        <td className={PLACEMENT_TD}>
                          <div className="font-medium text-[#102A43]">{row.full_name}</div>
                          <div className="mt-0.5 text-xs text-[#627D98]">
                            {row.register_number}
                            {row.department ? ` · ${row.department}` : ""}
                          </div>
                          <div className="mt-1">
                            <FinalResultBadge row={row} />
                          </div>
                        </td>
                        <td className={PLACEMENT_TD}>
                          <div className="text-sm font-medium text-[#102A43]">{row.company_name}</div>
                          <div className="mt-0.5 text-xs text-[#627D98]">{row.drive_title}</div>
                          {row.hiring_role ? (
                            <div className="mt-0.5 text-xs text-[#627D98]">{row.hiring_role}</div>
                          ) : null}
                        </td>
                        <td className={cn(PLACEMENT_TD, "whitespace-nowrap")}>
                          <ToneBadge tone={offerStatusTone(offerLabel)}>{offerLabel}</ToneBadge>
                        </td>
                        <td className={cn(PLACEMENT_TD, "whitespace-nowrap text-sm")}>
                          {formatOfferedPackage(row.annual_ctc)}
                        </td>
                        <td className={cn(PLACEMENT_TD, "whitespace-nowrap text-sm")}>
                          {formatOffersJoiningDate(row.offer_date)}
                        </td>
                        <td className={cn(PLACEMENT_TD, "whitespace-nowrap text-sm")}>
                          {displayJoiningDate(row)}
                        </td>
                        <td className={cn(PLACEMENT_TD, "whitespace-nowrap")}>
                          <ToneBadge tone={joiningBadgeTone(joiningLabel)}>{joiningLabel}</ToneBadge>
                        </td>
                        <td className={PLACEMENT_TD}>
                          <div className="max-w-[14rem]" title={guide.nextAction}>
                            <div className="text-sm font-medium text-[#102A43]">{stage}</div>
                            <div className="truncate text-xs text-[#627D98]">{guide.nextAction}</div>
                          </div>
                        </td>
                        <td className={cn(PLACEMENT_TD_LAST, "whitespace-nowrap")}>
                          <div
                            className="flex justify-end"
                            onClick={(event) => event.stopPropagation()}
                            onKeyDown={(event) => event.stopPropagation()}
                          >
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-8 w-8 rounded-md p-0"
                              title={isManageable ? "Manage" : "View"}
                              aria-label={
                                isManageable
                                  ? `Manage placement for ${row.full_name}`
                                  : `View placement for ${row.full_name}`
                              }
                              onClick={(event) => {
                                event.stopPropagation();
                                setSelectedStudentId(rowKey);
                              }}
                            >
                              {isManageable ? (
                                <Settings2 className="h-4 w-4" aria-hidden />
                              ) : (
                                <Eye className="h-4 w-4" aria-hidden />
                              )}
                              <span className="sr-only">{isManageable ? "Manage" : "View"}</span>
                            </Button>
                          </div>
                        </td>
                      </>
                    );
              }}
            />
          </div>
        </>
      ) : (
        <p className="text-sm text-[var(--issm-muted)]" role="status">
          Select a company and drive to view placement offers and joining outcomes.
        </p>
      )}
      </PlacementStaffSurface>

      {/* Modal */}
      {selectedRow ? (
        <ManagePlacementModal
          row={selectedRow}
          canPublish={canPublish}
          canRecordDecision={canRecordDecision}
          canFinalizeJoining={canFinalizeJoining}
          onClose={() => setSelectedStudentId(null)}
          onSuccess={handleSuccess}
        />
      ) : null}
    </div>
  );
}
