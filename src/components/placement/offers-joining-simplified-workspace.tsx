"use client";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import {
  useActionState,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import {
  BriefcaseBusiness,
  Check,
  CheckCircle2,
  Clock3,
  Eye,
  FileText,
  Settings2,
  UserCheck,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useIssmConfirm } from "@/components/feedback/issm-confirm-provider";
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
import { validatePlacementOfferLetterUpload } from "@/lib/placement/offer-letter";
import {
  displayJoiningDate,
  displayJoiningStatus,
  displayOfferStatus,
  formatOffersJoiningDate,
  OFFERS_JOINING_TASK_VIEWS,
  OFFERS_JOINING_TASK_VIEW_LABELS,
  offerStatusTone,
  offersJoiningNextStepLabel,
  offersJoiningTaskViewMatches,
  resolveOffersJoiningDisplayState,
  summarizeOffersJoiningCommandCenter,
  type OffersJoiningTaskView,
} from "@/lib/placement/offers-joining-display";
import { formatDisplayDate } from "@/lib/datetime/display-format";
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
  const { confirm } = useIssmConfirm();
  const leaveLock = useRef(false);
  const isActionable = row.is_actionable;
  const category = rosterRowCategory(row);
  const isReadOnly = !isActionable;

  const [decision, setDecision] = useState<"ACCEPTED" | "DECLINED">("ACCEPTED");
  const [declineCode, setDeclineCode] = useState("");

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
    async (_p: PlacementActionResult | null, fd: FormData) => recordPlacementOfferDecisionAction(fd),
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
  const [letterReceivedState, letterReceivedAction, letterReceivedPending] = useActionState(
    async (_p: PlacementActionResult | null, fd: FormData) =>
      markPlacementOfferLetterReceivedAction(fd),
    null,
  );
  useActionResultToast(letterReceivedState);
  const [letterUploadState, letterUploadAction, letterUploadPending] = useActionState(
    async (_p: PlacementActionResult | null, fd: FormData) =>
      attachPlacementOfferLetterAction(fd),
    null,
  );
  useActionResultToast(letterUploadState);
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
    return confirm({
      action: "CUSTOM",
      title: "Unsaved changes",
      message: "This step has unsaved changes. They stay in the form until you save. Continue?",
      confirmLabel: "Continue",
    });
  }

  async function tryStep(next: PlacementWorkflowStepId) {
    const target = workflow.steps.find((item) => item.id === next);
    if (!target || target.visual === "blocked" || next === step) return;
    if (dirty && !(await unsavedPrompt())) return;
    setConfirmDecision(false);
    setStep(next);
  }

  function requestLeave() {
    if (anyPending) return false;
    if (!dirty) return true;
    if (leaveLock.current) return false;
    leaveLock.current = true;
    void unsavedPrompt().then((ok) => {
      leaveLock.current = false;
      if (ok) onClose();
    });
    return false;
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
            <form data-issm-confirm="save" id="offer-create-form" action={createOfferAction} className="space-y-3" onInput={() => setDirty(true)}>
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
                <form data-issm-confirm="save"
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
                    <form data-issm-confirm="save" action={transitionAction}>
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
                    <form data-issm-confirm="save" action={transitionAction}>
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
                    <form data-issm-confirm="save" action={transitionAction}>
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
                    <form data-issm-confirm="save" action={transitionAction} className="flex flex-wrap items-end gap-2">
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
                      Uploaded {formatDisplayDate(row.offer_letter_uploaded_at)}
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
              <form data-issm-confirm="save"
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
              <form data-issm-confirm="save" action={letterReceivedAction} className="space-y-2">
                <input type="hidden" name="offerId" value={row.offer_id} />
                <Button
                  type="submit"
                  variant="outline"
                  size="sm"
                  disabled={letterReceivedPending || anyPending}
                 loading={letterReceivedPending} loadingLabel="Recording…">
                  Mark as Received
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
            <form data-issm-confirm="save" action={decisionAction} className="space-y-3">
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
                    {formatDisplayDate(row.student_decision_at)}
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
            <form data-issm-confirm="save" action={createJoinAction}>
              <input type="hidden" name="driveId" value={row.drive_id} />
              <input type="hidden" name="offerId" value={row.offer_id ?? ""} />
              <Button type="submit" disabled={createJoinPending} loading={createJoinPending} loadingLabel="Creating…">
                Create joining
              </Button>
            </form>
          ) : null}

          {row.joining_id && row.joining_status === "AWAITING_JOINING" && !isReadOnly ? (
            <div className="space-y-3">
              <form data-issm-confirm="save" action={updateJoinAction} className="grid gap-2 sm:grid-cols-2">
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
                  <form data-issm-confirm="save" action={joinJoinedAction} className="flex items-end gap-2">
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
                  <form data-issm-confirm="save" action={joinNotAction} className="flex flex-wrap items-end gap-2">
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
          <Button type="submit" form="offer-create-form" disabled={createOfferPending || anyPending} loading={createOfferPending} loadingLabel="Saving…">
            Save Draft
          </Button>
        ) : null}
        {step === "offer" &&
        (row.offer_status === "DRAFT" || row.offer_status === "READY_TO_PUBLISH") &&
        !isReadOnly ? (
          <Button type="submit" form="offer-draft-form" disabled={updateDraftPending || anyPending} loading={updateDraftPending} loadingLabel="Saving…">
            Save Draft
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
// Main workspace — Offers & Joining command center
// ---------------------------------------------------------------------------

type CommandSummary = ReturnType<typeof summarizeOffersJoiningCommandCenter>;

function rowKeyOf(row: PlacementDriveOutcomeRosterRow) {
  return row.final_selection_result_id ?? row.registration_id;
}

export function OffersJoiningSimplifiedWorkspace({
  rows,
  summary: _legacySummary,
  canRecordDecision,
  canPublish,
  canFinalizeJoining,
  configured,
  loadError,
  selectedCompanyId,
  selectedDriveId,
}: {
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
  void _legacySummary;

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

  const rawTaskView = searchParams.get("taskView");
  const taskView: OffersJoiningTaskView =
    rawTaskView && (OFFERS_JOINING_TASK_VIEWS as readonly string[]).includes(rawTaskView)
      ? (rawTaskView as OffersJoiningTaskView)
      : "ALL_OFFERS";

  const [offerFilter, setOfferFilter] = useState("ALL");
  const [joiningFilter, setJoiningFilter] = useState("ALL");
  const [selectedRowKey, setSelectedRowKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [mobileSearchDraft, setMobileSearchDraft] = useState<string | null>(null);
  const [mobileSearchSyncedFrom, setMobileSearchSyncedFrom] = useState(search);
  if (search !== mobileSearchSyncedFrom) {
    setMobileSearchSyncedFrom(search);
    setMobileSearchDraft(null);
  }
  const mobileSearch = mobileSearchDraft ?? search;

  const workflowPermissions = useMemo(
    () => ({ canPublish, canRecordDecision, canFinalizeJoining }),
    [canPublish, canRecordDecision, canFinalizeJoining],
  );

  const companyOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of rows) {
      if (row.company_id) map.set(row.company_id, row.company_name);
    }
    return [...map.entries()]
      .map(([id, label]) => ({ id, label }))
      .sort((a, b) => a.label.localeCompare(b.label, "en", { sensitivity: "base" }));
  }, [rows]);

  const driveOptions = useMemo(() => {
    const map = new Map<string, { id: string; label: string; companyId: string }>();
    for (const row of rows) {
      if (!row.drive_id) continue;
      if (selectedCompanyId && row.company_id !== selectedCompanyId) continue;
      if (!map.has(row.drive_id)) {
        map.set(row.drive_id, {
          id: row.drive_id,
          companyId: row.company_id,
          label: selectedCompanyId
            ? row.drive_title
            : `${row.company_name} · ${row.drive_title}`,
        });
      }
    }
    return [...map.values()].sort((a, b) =>
      a.label.localeCompare(b.label, "en", { sensitivity: "base" }),
    );
  }, [rows, selectedCompanyId]);

  /** Optional company/drive scope for cards, task counts, and the table. */
  const scopedRows = useMemo(() => {
    return rows.filter((row) => {
      if (selectedCompanyId && row.company_id !== selectedCompanyId) return false;
      if (selectedDriveId && row.drive_id !== selectedDriveId) return false;
      return true;
    });
  }, [rows, selectedCompanyId, selectedDriveId]);

  const commandSummary = useMemo<CommandSummary>(
    () => summarizeOffersJoiningCommandCenter(scopedRows),
    [scopedRows],
  );

  const taskCounts = useMemo(() => {
    const counts = {} as Record<OffersJoiningTaskView, number>;
    for (const view of OFFERS_JOINING_TASK_VIEWS) {
      counts[view] = scopedRows.filter((row) => offersJoiningTaskViewMatches(row, view)).length;
    }
    return counts;
  }, [scopedRows]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return scopedRows.filter((row) => {
      if (!offersJoiningTaskViewMatches(row, taskView)) return false;
      if (offerFilter !== "ALL" && displayOfferStatus(row) !== offerFilter) return false;
      if (joiningFilter !== "ALL" && displayJoiningStatus(row) !== joiningFilter) return false;
      if (!q) return true;
      const hay = [
        row.full_name,
        row.register_number,
        row.department ?? "",
        row.company_name,
        row.drive_title,
        offersJoiningNextStepLabel(row, workflowPermissions),
        displayOfferStatus(row),
        displayJoiningStatus(row),
        resolveOffersJoiningDisplayState(row),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [scopedRows, taskView, offerFilter, joiningFilter, search, workflowPermissions]);

  const sortTextFor = useCallback(
    (row: PlacementDriveOutcomeRosterRow, key: string) => {
      switch (key) {
        case "next_step":
          return offersJoiningNextStepLabel(row, workflowPermissions);
        case "offer":
          return displayOfferStatus(row);
        case "joining":
          return displayJoiningStatus(row);
        case "company_drive":
          return `${row.company_name} ${row.drive_title}`;
        default:
          return rosterSortText(row, key);
      }
    },
    [workflowPermissions],
  );

  const ordered = useMemo(() => {
    const key = sort?.key ?? "full_name";
    const direction = sort?.direction === "desc" ? -1 : 1;
    return filtered.slice().sort((left, right) => {
      const primary = sortTextFor(left, key).localeCompare(sortTextFor(right, key), "en", {
        sensitivity: "base",
        numeric: true,
      });
      if (primary !== 0) return primary * direction;
      const leftKey = rowKeyOf(left);
      const rightKey = rowKeyOf(right);
      if (leftKey === rightKey) return 0;
      return leftKey < rightKey ? -1 : 1;
    });
  }, [filtered, sort, sortTextFor]);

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
        key: "next_step",
        label: "Next step",
        getValue: (row) => offersJoiningNextStepLabel(row, workflowPermissions),
      },
      {
        key: "offer",
        label: "Offer",
        getValue: (row) => displayOfferStatus(row),
      },
      {
        key: "joining",
        label: "Joining",
        getValue: (row) => displayJoiningStatus(row),
      },
      { key: "actions", label: "Actions", sortable: false, getValue: () => "" },
    ],
    [workflowPermissions],
  );

  function rosterHref(next: {
    page?: number;
    pageSize?: number;
    search?: string;
    sort?: IssmDataTableSortState;
    taskView?: OffersJoiningTaskView;
  }) {
    const params = new URLSearchParams(searchParams.toString());
    if (selectedCompanyId) params.set("companyId", selectedCompanyId);
    if (selectedDriveId) params.set("driveId", selectedDriveId);

    const nextTask = next.taskView ?? taskView;
    if (nextTask && nextTask !== "ALL_OFFERS") params.set("taskView", nextTask);
    else params.delete("taskView");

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
    taskView?: OffersJoiningTaskView;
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
    () => rows.find((row) => rowKeyOf(row) === selectedRowKey) ?? null,
    [rows, selectedRowKey],
  );

  function onCompanyChange(companyId: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (companyId) params.set("companyId", companyId);
    else params.delete("companyId");
    params.delete("driveId");
    params.delete("page");
    router.push(`/placements/offers?${params.toString()}`);
  }

  function onDriveChange(driveId: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (driveId) params.set("driveId", driveId);
    else params.delete("driveId");
    params.delete("page");
    router.push(`/placements/offers?${params.toString()}`);
  }

  const hasScopeFilters = Boolean(selectedCompanyId || selectedDriveId);
  const hasDetailFilters =
    offerFilter !== "ALL" || joiningFilter !== "ALL" || Boolean(search) || taskView !== "ALL_OFFERS";
  const emptyMessage = (() => {
    if (rows.length === 0) {
      return "No authorized offers yet. Publish Final Selection results to populate Offers & Joining.";
    }
    if (scopedRows.length === 0 && hasScopeFilters) {
      return "No offers match the selected company or drive. Clear those filters to see all authorized offers.";
    }
    if (hasDetailFilters) {
      return "No students match these filters. Clear offer/joining filters, search, or task view to broaden results.";
    }
    return "No cleared students in the offer workflow yet.";
  })();

  function handleSuccess(msg: string) {
    setFeedback(msg);
    router.refresh();
  }

  function openRow(row: PlacementDriveOutcomeRosterRow) {
    setSelectedRowKey(rowKeyOf(row));
  }

  function renderActionButton(row: PlacementDriveOutcomeRosterRow) {
    const isManageable = row.is_actionable && rosterRowCategory(row) === "Cleared";
    return (
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="h-8 w-8 rounded-md p-0"
        title={isManageable ? "Manage offer and joining" : "View record"}
        aria-label={
          isManageable
            ? `Manage placement for ${row.full_name}`
            : `View placement for ${row.full_name}`
        }
        onClick={(event) => {
          event.stopPropagation();
          openRow(row);
        }}
      >
        {isManageable ? (
          <Settings2 className="h-4 w-4" aria-hidden />
        ) : (
          <Eye className="h-4 w-4" aria-hidden />
        )}
        <span className="sr-only">{isManageable ? "Manage" : "View"}</span>
      </Button>
    );
  }

  if (!configured) {
    return (
      <div className="space-y-6">
        <PlacementStaffSurface className="space-y-4">
          <PlacementPageHeader
            title="Offers & Joining"
            description="This page cannot be loaded right now. Try again later or contact your administrator."
          />
          <p className="text-sm text-[var(--issm-muted)]" role="status">
            This page cannot be loaded right now. Try again later or contact your administrator.
          </p>
        </PlacementStaffSurface>
      </div>
    );
  }

  const summaryCards: Array<{
    label: string;
    value: number;
    hint?: string;
    icon: typeof BriefcaseBusiness;
  }> = [
    {
      label: "Offers Issued",
      value: commandSummary.offersIssued,
      hint:
        commandSummary.uniqueStudentsIssued !== commandSummary.offersIssued
          ? `${commandSummary.uniqueStudentsIssued} unique students`
          : undefined,
      icon: BriefcaseBusiness,
    },
    {
      label: "Awaiting Response",
      value: commandSummary.awaitingResponse,
      icon: Clock3,
    },
    {
      label: "Awaiting Joining",
      value: commandSummary.awaitingJoining,
      icon: UserCheck,
    },
    {
      label: "Joined",
      value: commandSummary.joined,
      hint:
        commandSummary.uniqueStudentsJoined !== commandSummary.joined
          ? `${commandSummary.uniqueStudentsJoined} unique students`
          : commandSummary.joined > 0
            ? `${commandSummary.uniqueStudentsJoined} unique students`
            : undefined,
      icon: CheckCircle2,
    },
  ];

  return (
    <div className="space-y-6">
      <PlacementStaffSurface className="space-y-4">
        <PlacementPageHeader
          title="Offers & Joining"
          description="Track offer issuance, student responses, and joining outcomes across all authorized companies and drives. Multiple offers for the same student stay as separate rows."
        />

        {loadError ? <PlacementFeedback ok={false} message={loadError} /> : null}
        {feedback ? <PlacementFeedback ok message={feedback} /> : null}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {summaryCards.map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.label}
                className="flex min-h-[4.75rem] items-center gap-3 rounded-[14px] border border-[#E5E7EB] bg-[#F6F8FB] px-3.5 py-3"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-[#173B67] shadow-[0_1px_2px_rgba(16,42,67,0.05)]">
                  <Icon className="h-4 w-4" aria-hidden />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[var(--issm-muted)]">{card.label}</p>
                  <p className="mt-0.5 text-xl font-semibold tabular-nums tracking-tight text-[#102A43]">
                    {card.value}
                  </p>
                  {card.hint ? (
                    <p className="mt-0.5 text-[11px] text-[var(--issm-muted)]">{card.hint}</p>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>

        <div
          className="flex flex-wrap gap-1 border-b border-[var(--staff-border,#D9E2EC)]"
          role="tablist"
          aria-label="Offers and joining task views"
        >
          {OFFERS_JOINING_TASK_VIEWS.map((view) => {
            const label = OFFERS_JOINING_TASK_VIEW_LABELS[view];
            const active = taskView === view;
            return (
              <button
                key={view}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => navigateRoster({ page: 1, taskView: view })}
                className={cn(
                  "min-h-10 rounded-t px-3 py-2 text-sm font-medium transition-colors",
                  active
                    ? "border-b-2 border-[var(--staff-blue,#173B67)] text-[var(--staff-navy,#102A43)]"
                    : "text-[var(--staff-muted,#627D98)] hover:text-[var(--staff-navy,#102A43)]",
                )}
              >
                {label}
                <span className="ml-1.5 rounded-full bg-[var(--staff-surface,#F0F4F8)] px-1.5 py-0.5 text-xs">
                  {taskCounts[view]}
                </span>
              </button>
            );
          })}
        </div>

        <p className="sr-only">
          Task views: All Offers, Awaiting Response, Joining Pending, Joined, Not Joined. Summary
          includes Offers Issued. Company and drive filters are optional.
        </p>

        <PlacementToolbar className="sm:grid sm:grid-cols-2 lg:grid-cols-4 sm:items-end">
          <div className="flex min-w-0 flex-col gap-1 md:hidden sm:col-span-2 lg:col-span-4">
            <label className={FIELD_LABEL} htmlFor="offers-joining-mobile-search">
              Search
            </label>
            <input
              id="offers-joining-mobile-search"
              className={cn(
                PLACEMENT_FILTER_SELECT,
                "h-10 w-full min-w-0 rounded-[10px] border-[#E5E7EB] bg-white",
              )}
              value={mobileSearch}
              placeholder="Search name, register number, company, or drive"
              onChange={(event) => {
                const value = event.target.value;
                setMobileSearchDraft(value);
                if (searchTimer.current) clearTimeout(searchTimer.current);
                searchTimer.current = setTimeout(() => {
                  navigateRoster({ page: 1, search: value.trim() });
                }, 250);
              }}
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label className={FIELD_LABEL}>Company</label>
            <select
              className={cn(
                PLACEMENT_FILTER_SELECT,
                "h-10 w-full min-w-0 rounded-[10px] border-[#E5E7EB] bg-white",
              )}
              value={selectedCompanyId ?? ""}
              onChange={(e) => onCompanyChange(e.target.value)}
            >
              <option value="">All companies</option>
              {companyOptions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label className={FIELD_LABEL}>Drive</label>
            <select
              className={cn(
                PLACEMENT_FILTER_SELECT,
                "h-10 w-full min-w-0 rounded-[10px] border-[#E5E7EB] bg-white",
              )}
              value={selectedDriveId ?? ""}
              onChange={(e) => onDriveChange(e.target.value)}
            >
              <option value="">All drives</option>
              {driveOptions.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label className={FIELD_LABEL}>Offer status</label>
            <select
              className={cn(
                PLACEMENT_FILTER_SELECT,
                "h-10 w-full min-w-0 rounded-[10px] border-[#E5E7EB] bg-white",
              )}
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
              className={cn(
                PLACEMENT_FILTER_SELECT,
                "h-10 w-full min-w-0 rounded-[10px] border-[#E5E7EB] bg-white",
              )}
              value={joiningFilter}
              onChange={(event) => {
                setJoiningFilter(event.target.value);
                navigateRoster({ page: 1 });
              }}
            >
              <option value="ALL">All joining statuses</option>
              {["Not started", "Awaiting Joining", "Joined", "Not Joined", "—"].map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </div>
        </PlacementToolbar>

        <ul className="divide-y divide-[#E5E7EB] rounded-[14px] border border-[#E5E7EB] md:hidden">
          {pagedRows.length === 0 ? (
            <li className="px-3 py-4 text-sm text-[var(--issm-muted)]" role="status">
              {emptyMessage}
            </li>
          ) : (
            pagedRows.map((row) => {
              const offerLabel = displayOfferStatus(row);
              const joiningLabel = displayJoiningStatus(row);
              const nextStep = offersJoiningNextStepLabel(row, workflowPermissions);
              return (
                <li key={rowKeyOf(row)} className="space-y-2 px-3 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#102A43]">{row.full_name}</p>
                      <p className="text-xs text-[var(--issm-muted)]">
                        {row.register_number}
                        {row.department ? ` · ${row.department}` : ""}
                      </p>
                      <p className="mt-1 text-xs text-[#627D98]">
                        {row.company_name} · {row.drive_title}
                      </p>
                    </div>
                    {renderActionButton(row)}
                  </div>
                  <p className="text-sm text-[#102A43]">
                    <span className="text-xs font-medium text-[#627D98]">Next step · </span>
                    {nextStep}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <ToneBadge tone={offerStatusTone(offerLabel)}>{offerLabel}</ToneBadge>
                    <ToneBadge tone={joiningBadgeTone(joiningLabel)}>{joiningLabel}</ToneBadge>
                  </div>
                  {(row.offer_date || displayJoiningDate(row) !== "—") && (
                    <p className="text-xs text-[#627D98]">
                      Offer {formatOffersJoiningDate(row.offer_date)} · Joining{" "}
                      {displayJoiningDate(row)}
                    </p>
                  )}
                </li>
              );
            })
          )}
        </ul>

        {pageCount > 1 ? (
          <div className="flex items-center justify-between gap-2 md:hidden">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={safePage <= 1 || pending}
              onClick={() => navigateRoster({ page: safePage - 1 })}
            >
              Previous
            </Button>
            <span className="text-xs text-[var(--issm-muted)]">
              Page {safePage} of {pageCount}
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={safePage >= pageCount || pending}
              onClick={() => navigateRoster({ page: safePage + 1 })}
            >
              Next
            </Button>
          </div>
        ) : null}

        {/* Outer hidden/md:block — .issm-placements-directory sets display:flex and would override Tailwind `hidden`. */}
        <div className="hidden md:block">
          <div className="issm-placements-directory overflow-x-auto">
            <IssmDataTable
              tableId="placement-offers-joining"
              mode="server"
              rows={pagedRows}
              columns={columns}
              getRowKey={(row) => rowKeyOf(row)}
              serverTotal={ordered.length}
              serverPage={safePage}
              serverPageSize={pageSize}
              serverSearch={search}
              serverSort={sort}
              onServerQueryChange={onServerQueryChange}
              loading={pending}
              emptyMessage={emptyMessage}
              searchPlaceholder="Search name, register number, company, or drive"
              tableClassName="min-w-[1100px]"
              renderRow={(row) => {
                const offerLabel = displayOfferStatus(row);
                const joiningLabel = displayJoiningStatus(row);
                const nextStep = offersJoiningNextStepLabel(row, workflowPermissions);
                return (
                  <>
                    <td className={PLACEMENT_TD}>
                      <div className="font-medium text-[#102A43]">{row.full_name}</div>
                      <div className="mt-0.5 text-xs text-[#627D98]">
                        {row.register_number}
                        {row.department ? ` · ${row.department}` : ""}
                      </div>
                    </td>
                    <td className={PLACEMENT_TD}>
                      <div className="text-sm font-medium text-[#102A43]">{row.company_name}</div>
                      <div className="mt-0.5 text-xs text-[#627D98]">{row.drive_title}</div>
                      {row.hiring_role ? (
                        <div className="mt-0.5 text-xs text-[#627D98]">{row.hiring_role}</div>
                      ) : null}
                    </td>
                    <td className={PLACEMENT_TD}>
                      <div className="max-w-[16rem] text-sm text-[#102A43]" title={nextStep}>
                        {nextStep}
                      </div>
                    </td>
                    <td className={cn(PLACEMENT_TD, "whitespace-nowrap")}>
                      <ToneBadge tone={offerStatusTone(offerLabel)}>{offerLabel}</ToneBadge>
                      {row.offer_date ? (
                        <div className="mt-1 text-xs text-[#627D98]">
                          {formatOffersJoiningDate(row.offer_date)}
                        </div>
                      ) : null}
                    </td>
                    <td className={cn(PLACEMENT_TD, "whitespace-nowrap")}>
                      <ToneBadge tone={joiningBadgeTone(joiningLabel)}>{joiningLabel}</ToneBadge>
                      <div className="mt-1 text-xs text-[#627D98]">{displayJoiningDate(row)}</div>
                    </td>
                    <td className={cn(PLACEMENT_TD_LAST, "whitespace-nowrap")}>
                      <div
                        className="flex justify-end"
                        onClick={(event) => event.stopPropagation()}
                        onKeyDown={(event) => event.stopPropagation()}
                      >
                        {renderActionButton(row)}
                      </div>
                    </td>
                  </>
                );
              }}
            />
          </div>
        </div>
      </PlacementStaffSurface>

      {selectedRow ? (
        <ManagePlacementModal
          row={selectedRow}
          canPublish={canPublish}
          canRecordDecision={canRecordDecision}
          canFinalizeJoining={canFinalizeJoining}
          onClose={() => setSelectedRowKey(null)}
          onSuccess={handleSuccess}
        />
      ) : null}
    </div>
  );
}
