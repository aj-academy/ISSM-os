"use client";

import { useActionState, useDeferredValue, useMemo, useState, useEffect } from "react";
import {
  BriefcaseBusiness,
  CheckCircle2,
  Clock3,
  FileText,
  UserCheck,
  XCircle,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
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
  PlacementTable,
  PLACEMENT_FILTER_SELECT,
  PLACEMENT_TD,
  PLACEMENT_TH,
  PLACEMENT_TR_BODY,
} from "@/components/placement/placement-table";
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
  rosterJoiningLabel,
  rosterOfferLetterLabel,
  isDraftClearedRosterRow,
  rosterFinalResultLabel,
  rosterRowCategory,
  type PlacementDriveOutcomeRosterRow,
} from "@/types/placement";
import type { PlacementContextOption } from "@/components/placement/placement-drive-context-bar";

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

function FinalResultBadge({ row }: { row: PlacementDriveOutcomeRosterRow }) {
  const label = rosterFinalResultLabel(row);
  const colors = {
    Cleared: "bg-[#E3F9E5] text-[#05603A]",
    "Draft Cleared": "bg-[#FFF3CD] text-[#7D5700]",
    "Not Cleared": "bg-[#FFE3E3] text-[#A61C00]",
    Pending: "bg-[#FFF3CD] text-[#7D5700]",
  };
  return (
    <span
      className={cn(
        "inline-block rounded-full px-2 py-0.5 text-xs font-medium",
        colors[label],
      )}
    >
      {label}
    </span>
  );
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
      title={isReadOnly ? `Student placement — ${row.full_name}` : "Manage Placement"}
      description={`${row.full_name} | ${row.company_name} | ${row.drive_title}`}
      onClose={() => {
        if (anyPending) return;
        onClose();
      }}
      size="xl"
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

      <div className="space-y-5">
        {/* Status summary bar */}
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-[var(--staff-surface,#F0F4F8)] px-3 py-2">
          <span className="text-xs font-medium text-[var(--staff-navy,#102A43)]">
            {row.full_name}
          </span>
          <span className="text-xs text-[var(--staff-muted,#627D98)]">
            {row.register_number}
          </span>
          {row.department ? (
            <span className="text-xs text-[var(--staff-muted,#627D98)]">{row.department}</span>
          ) : null}
          <FinalResultBadge row={row} />
          {isDraftClearedRosterRow(row) ? (
            <span className="rounded-full bg-[#FFF3CD] px-2 py-0.5 text-xs font-medium text-[#7D5700]">
              Draft — view only
            </span>
          ) : null}
        </div>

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

        {/* A. Offer details */}
        <section className="space-y-3 rounded-lg border border-[var(--staff-border,#D9E2EC)] p-3">
          <h3 className="text-sm font-semibold text-[var(--staff-blue,#173B67)]">
            A. Offer details
          </h3>

          {/* Create offer (actionable, no offer yet) */}
          {isActionable && !row.offer_id ? (
            <form action={createOfferAction} className="space-y-3">
              <input type="hidden" name="driveId" value={row.drive_id} />
              <input
                type="hidden"
                name="finalSelectionResultId"
                value={row.final_selection_result_id ?? ""}
              />
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="text-xs">
                  Offered role
                  <Input
                    name="offeredRole"
                    defaultValue={row.hiring_role}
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
              <Button type="submit" disabled={createOfferPending} className="h-9">
                {createOfferPending ? "Creating…" : "Create offer draft"}
              </Button>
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
                <form action={updateDraftAction} className="space-y-3">
                  <input type="hidden" name="driveId" value={row.drive_id} />
                  <input type="hidden" name="offerId" value={row.offer_id} />
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label className="text-xs">
                      Offered role
                      <Input
                        name="offeredRole"
                        defaultValue={row.offered_role ?? ""}
                        className="mt-1 h-9"
                        required
                        disabled={
                          row.offer_status !== "DRAFT" && row.offer_status !== "READY_TO_PUBLISH"
                        }
                      />
                    </label>
                    <label className="text-xs">
                      Employment type
                      <select
                        name="employmentType"
                        defaultValue={row.employment_type ?? "FULL_TIME"}
                        className={cn(PLACEMENT_FILTER_SELECT, "mt-1")}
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
                    <label className="text-xs">
                      Offer date
                      <Input
                        name="offerDate"
                        type="date"
                        defaultValue={row.offer_date?.slice(0, 10) ?? ""}
                        className="mt-1 h-9"
                        disabled={
                          row.offer_status !== "DRAFT" && row.offer_status !== "READY_TO_PUBLISH"
                        }
                      />
                    </label>
                    <label className="text-xs">
                      Annual CTC
                      <Input
                        name="annualCtc"
                        defaultValue={row.annual_ctc ?? ""}
                        className="mt-1 h-9"
                        disabled={
                          row.offer_status !== "DRAFT" && row.offer_status !== "READY_TO_PUBLISH"
                        }
                      />
                    </label>
                    <label className="text-xs">
                      Work location
                      <Input
                        name="offeredLocation"
                        defaultValue={row.offered_location ?? ""}
                        className="mt-1 h-9"
                        disabled={
                          row.offer_status !== "DRAFT" && row.offer_status !== "READY_TO_PUBLISH"
                        }
                      />
                    </label>
                    <label className="text-xs">
                      Expected joining date
                      <Input
                        name="expectedJoiningDate"
                        type="date"
                        defaultValue={row.expected_joining_date?.slice(0, 10) ?? ""}
                        className="mt-1 h-9"
                        disabled={
                          row.offer_status !== "DRAFT" && row.offer_status !== "READY_TO_PUBLISH"
                        }
                      />
                    </label>
                    <label className="text-xs sm:col-span-2">
                      Offer letter reference
                      <Input
                        name="offerLetterReference"
                        defaultValue={row.offer_letter_reference ?? ""}
                        className="mt-1 h-9"
                        disabled={
                          row.offer_status !== "DRAFT" && row.offer_status !== "READY_TO_PUBLISH"
                        }
                      />
                    </label>
                    <label className="text-xs sm:col-span-2">
                      Remarks
                      <Input
                        name="staffRemarks"
                        defaultValue={row.staff_remarks ?? ""}
                        className="mt-1 h-9"
                        disabled={
                          row.offer_status !== "DRAFT" && row.offer_status !== "READY_TO_PUBLISH"
                        }
                      />
                    </label>
                  </div>
                  {(row.offer_status === "DRAFT" || row.offer_status === "READY_TO_PUBLISH") && (
                    <Button type="submit" disabled={updateDraftPending} className="h-9">
                      {updateDraftPending ? "Saving…" : "Save draft"}
                    </Button>
                  )}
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
                  Published means the ISSM offer record is issued. It does not prove a company
                  letter file was verified.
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

        {/* B. Offer Letter Details */}
        {row.offer_id && isActionable ? (
          <section className="space-y-3 rounded-lg border border-[var(--staff-border,#D9E2EC)] p-3">
            <h3 className="text-sm font-semibold text-[var(--staff-blue,#173B67)]">
              B. Offer Letter Details
            </h3>
            <div className="flex flex-wrap items-center gap-3">
              <FileText className="h-4 w-4 text-[var(--staff-muted,#627D98)]" />
              <span className="text-sm text-[var(--staff-navy,#102A43)]">
                Offer Letter Status:{" "}
                <strong>
                  {rosterOfferLetterLabel(row) === "Received" ? "Received" : "Awaiting"}
                </strong>
              </span>
              {row.offer_letter_received_at ? (
                <span className="text-xs text-[var(--staff-muted,#627D98)]">
                  Recorded {new Date(row.offer_letter_received_at).toLocaleDateString()}
                </span>
              ) : null}
            </div>
            {row.offer_letter_file_name || row.offer_letter_storage_path ? (
              <div className="space-y-2 rounded-md border border-[var(--staff-border,#D9E2EC)] bg-white px-3 py-2 text-sm">
                <p className="font-medium text-[var(--staff-navy,#102A43)]">
                  {row.offer_letter_file_name || "Offer letter file"}
                </p>
                <p className="text-xs text-[var(--staff-muted,#627D98)]">
                  Uploaded date:{" "}
                  {row.offer_letter_uploaded_at
                    ? new Date(row.offer_letter_uploaded_at).toLocaleString()
                    : "—"}
                </p>
                <p className="text-xs text-[var(--staff-muted,#627D98)]">
                  Uploaded by: {row.offer_letter_uploaded_by || "—"}
                </p>
                <p className="text-xs text-[var(--staff-muted,#627D98)]">
                  Receipt status:{" "}
                  <strong>
                    {rosterOfferLetterLabel(row) === "Received" ? "Received" : "Awaiting"}
                  </strong>
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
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
                <p className="text-xs text-[var(--staff-muted,#627D98)]">
                  Access uses a short-lived private signed URL. This does not mean the company letter
                  was independently verified.
                </p>
                {letterAccessError ? (
                  <p className="text-xs text-[#DC2626]" role="alert">
                    {letterAccessError}
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="text-sm text-[var(--staff-muted,#627D98)]">
                No offer letter file has been uploaded yet.
              </p>
            )}
            {!isReadOnly && canPublish ? (
              <form action={letterUploadAction} className="space-y-2">
                <input type="hidden" name="offerId" value={row.offer_id} />
                <label className="block text-xs font-medium text-[var(--staff-navy,#102A43)]">
                  {row.offer_letter_file_name || row.offer_letter_storage_path
                    ? "Replace Offer Letter"
                    : "Upload Offer Letter"}
                  <Input
                    name="offerLetterFile"
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                    className="mt-1 h-10 cursor-pointer text-sm"
                    required
                    disabled={letterUploadPending}
                  />
                </label>
                <p className="text-xs text-[var(--staff-muted,#627D98)]">
                  PDF, JPG, JPEG, or PNG. Maximum 10 MB. Replace preserves document history.
                </p>
                <Button
                  type="submit"
                  variant="outline"
                  size="sm"
                  disabled={letterUploadPending || anyPending}
                >
                  {letterUploadPending
                    ? "Uploading…"
                    : row.offer_letter_file_name || row.offer_letter_storage_path
                      ? "Replace"
                      : "Choose File & Upload"}
                </Button>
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
                  {letterReceivedPending ? "Recording…" : "Mark letter as Received"}
                </Button>
                <SectionActionFeedback result={letterReceivedState} />
              </form>
            ) : null}
            {row.offer_letter_reference ? (
              <p className="text-xs text-[var(--staff-muted,#627D98)]">
                Reference: {row.offer_letter_reference}
              </p>
            ) : null}
          </section>
        ) : null}

        {/* C. Offer Acceptance */}
        <section className="space-y-3 rounded-lg border border-[var(--staff-border,#D9E2EC)] p-3">
          <h3 className="text-sm font-semibold text-[var(--staff-blue,#173B67)]">
            C. Offer Acceptance
          </h3>
          {row.offer_status === "PUBLISHED" && canRecordDecision && !isReadOnly ? (
            <form action={decisionAction} className="space-y-3">
              <input type="hidden" name="driveId" value={row.drive_id} />
              <input type="hidden" name="offerId" value={row.offer_id ?? ""} />
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="text-xs">
                  Decision
                  <select
                    name="decision"
                    className={cn(PLACEMENT_FILTER_SELECT, "mt-1")}
                    value={decision}
                    onChange={(e) => setDecision(e.target.value as "ACCEPTED" | "DECLINED")}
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
                  Notes
                  <Input name="decisionNotes" className="mt-1 h-9" maxLength={2000} />
                </label>
              </div>
              <Button type="submit" disabled={decisionPending}>
                {decisionPending ? "Recording…" : "Record decision"}
              </Button>
            </form>
          ) : row.offer_status === "ACCEPTED" || row.offer_status === "DECLINED" ? (
            <div className="space-y-1 text-sm text-[var(--staff-navy,#102A43)]">
              <p>
                Decision:{" "}
                <strong>{rosterAcceptanceLabel(row)}</strong>
              </p>
              {row.student_decision_at ? (
                <p className="text-xs text-[var(--staff-muted,#627D98)]">
                  Recorded at {new Date(row.student_decision_at).toLocaleDateString()}
                </p>
              ) : null}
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

          {/* D. Joining Details */}
          <section className="space-y-3 rounded-lg border border-[var(--staff-border,#D9E2EC)] p-3">
            <h3 className="text-sm font-semibold text-[var(--staff-blue,#173B67)]">
              D. Joining Details
            </h3>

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
                <label className="text-xs">
                  Joining reference
                  <Input
                    name="joiningReference"
                    defaultValue={row.joining_reference ?? ""}
                    className="mt-1 h-9"
                  />
                </label>
                <label className="text-xs sm:col-span-2">
                  Remarks
                  <Input
                    name="remarks"
                    defaultValue={row.joining_remarks ?? ""}
                    className="mt-1 h-9"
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
                  <form action={joinNotAction} className="flex flex-wrap items-end gap-2">
                    <input type="hidden" name="driveId" value={row.drive_id} />
                    <input type="hidden" name="joiningId" value={row.joining_id} />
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

          {row.joining_status === "JOINED" || row.joining_status === "NOT_JOINED" ? (
            <div className="text-sm text-[var(--staff-navy,#102A43)]">
              <p>
                Status:{" "}
                <strong>
                  {row.joining_status
                    ? PLACEMENT_JOINING_STATUS_LABELS[row.joining_status]
                    : "—"}
                </strong>
              </p>
              {row.actual_joining_date ? (
                <p className="text-xs text-[var(--staff-muted,#627D98)]">
                  Actual joining date: {row.actual_joining_date}
                </p>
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

      <PlacementModalFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        {!isReadOnly ? (
          <p className="mr-auto max-w-md text-xs text-[var(--staff-muted,#627D98)] sm:mr-0 sm:text-right">
            Save each section with its action button. Changes are applied through secure
            server operations and only succeed for valid status transitions.
          </p>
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

  const [activeTab, setActiveTab] = useState<Tab>("All Students");
  const [search, setSearch] = useState("");
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const deferredSearch = useDeferredValue(search);

  // Filtered rows by tab + search
  const filtered = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return rows.filter((row) => {
      const cat = rosterRowCategory(row);
      if (activeTab === "Cleared" && cat !== "Cleared") return false;
      if (activeTab === "Not Cleared" && cat !== "Not Cleared") return false;
      if (activeTab === "Pending" && cat !== "Pending") return false;
      if (!q) return true;
      const hay = [row.full_name, row.register_number, row.department ?? ""].join(" ").toLowerCase();
      return hay.includes(q);
    });
  }, [rows, activeTab, deferredSearch]);

  const selectedRow = useMemo(
    () => rows.find((r) => r.registration_id === selectedStudentId) ?? null,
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
      <PlacementEmptyState
        title="Database not configured"
        description="Configure Supabase to manage Offers & Joining."
      />
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div>
        <h1 className="text-xl font-semibold text-[var(--staff-navy,#102A43)]">
          Offers & Joining
        </h1>
        <p className="mt-1 text-sm text-[var(--staff-muted,#627D98)]">
          Manage recruitment outcomes, offer letters, acceptance, and joining details.
        </p>
      </div>

      {loadError ? <PlacementFeedback ok={false} message={loadError} /> : null}
      {feedback ? <PlacementFeedback ok message={feedback} /> : null}

      {/* Company / Drive selectors */}
      <div className="grid gap-3 rounded-xl border border-[var(--staff-border,#D9E2EC)] bg-white p-3 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1">
          <label className="text-xs font-medium text-[var(--staff-muted,#627D98)]">Company</label>
          <select
            className={cn(PLACEMENT_FILTER_SELECT, "w-full min-w-0")}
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
          <label className="text-xs font-medium text-[var(--staff-muted,#627D98)]">Drive</label>
          <select
            className={cn(PLACEMENT_FILTER_SELECT, "w-full min-w-0")}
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
      </div>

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
                onClick={() => setActiveTab(tab)}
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

          {/* Search */}
          <div className="flex w-full items-center gap-2">
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name, register number, department…"
              className="h-9 w-full max-w-md"
            />
          </div>

          {/* Table */}
          {filtered.length === 0 ? (
            <PlacementEmptyState
              title={`No ${activeTab === "All Students" ? "registered students" : activeTab.toLowerCase() + " students"}`}
              description={
                activeTab === "Cleared"
                  ? "Publish Final Results for selected students to see them here."
                  : "No students match the current filter."
              }
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[var(--staff-border,#D9E2EC)] bg-white">
              <PlacementTable>
                <thead>
                  <tr>
                    <th className={PLACEMENT_TH}>Student Name</th>
                    <th className={PLACEMENT_TH}>Register Number</th>
                    <th className={PLACEMENT_TH}>Department</th>
                    <th className={PLACEMENT_TH}>Final Result</th>
                    <th className={PLACEMENT_TH}>Offer Letter</th>
                    <th className={PLACEMENT_TH}>Acceptance</th>
                    <th className={PLACEMENT_TH}>Joining</th>
                    <th className={PLACEMENT_TH}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((row) => {
                    const cat = rosterRowCategory(row);
                    const isManageable = row.is_actionable && cat === "Cleared";
                    return (
                      <tr key={row.registration_id} className={PLACEMENT_TR_BODY}>
                        <td className={PLACEMENT_TD}>
                          <div className="font-medium text-[var(--staff-navy,#102A43)]">
                            {row.full_name}
                          </div>
                        </td>
                        <td className={PLACEMENT_TD}>
                          <span className="text-xs text-[var(--staff-muted,#627D98)]">
                            {row.register_number}
                          </span>
                        </td>
                        <td className={PLACEMENT_TD}>{row.department ?? "—"}</td>
                        <td className={PLACEMENT_TD}>
                          <FinalResultBadge row={row} />
                        </td>
                        <td className={PLACEMENT_TD}>{rosterOfferLetterLabel(row)}</td>
                        <td className={PLACEMENT_TD}>{rosterAcceptanceLabel(row)}</td>
                        <td className={PLACEMENT_TD}>{rosterJoiningLabel(row)}</td>
                        <td className={PLACEMENT_TD}>
                          <Button
                            type="button"
                            size="sm"
                            variant={isManageable ? "default" : "outline"}
                            className="h-8"
                            onClick={() => setSelectedStudentId(row.registration_id)}
                          >
                            {isManageable ? "Manage" : "View"}
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </PlacementTable>
            </div>
          )}
        </>
      ) : (
        <PlacementEmptyState
          title="Select a drive"
          description="Choose a company, then a drive to view the participant roster."
        />
      )}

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
