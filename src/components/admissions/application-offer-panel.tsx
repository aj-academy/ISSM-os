"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import { useActionState, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { AdmissionsSectionCard } from "@/components/admissions/ui";
import {
  acceptOfferAction,
  createOfferAction,
  declineOfferAction,
  issueOfferAction,
  reissueOfferAction,
  updateDraftOfferAction,
  withdrawOfferAction,
  type AdmissionsSelectionOfferActionResult,
} from "@/server/actions/admissions-selection-offers";
import {
  ADMISSION_OFFER_STATUS_LABELS,
  type AdmissionApplicationOfferPanel,
  type AdmissionOffer,
} from "@/types/admissions";

function formatDateTime(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return formatDisplayDateTime(date);
}

function toDatetimeLocalValue(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function defaultValidUntil() {
  const date = new Date();
  date.setDate(date.getDate() + 14);
  return toDatetimeLocalValue(date.toISOString());
}

export function ApplicationOfferPanel({
  applicationId,
  institutionId,
  panel,
  canManage,
}: {
  applicationId: string;
  institutionId: string;
  panel: AdmissionApplicationOfferPanel;
  canManage: boolean;
}) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const selected = panel.selectionDecision === "SELECTED";
  const activeOffer =
    panel.offers.find((offer) => offer.status === "DRAFT" || offer.status === "ISSUED") ??
    null;
  const latestOffer = panel.offers[0] ?? null;

  const refreshOnOk = async (
    action: (formData: FormData) => Promise<AdmissionsSelectionOfferActionResult>,
    formData: FormData,
  ) => {
    const result = await action(formData);
    if (result.ok) {
      setError(null);
      setMessage(result.message);
      router.refresh();
    } else {
      setMessage(null);
      setError(result.message);
    }
    return result;
  };

  const [createResult, createAction, createPending] = useActionState(
    async (_prev: AdmissionsSelectionOfferActionResult | null, formData: FormData) =>
      refreshOnOk(createOfferAction, formData),
    null,
  );
  useActionResultToast(createResult);

  return (
    <AdmissionsSectionCard title="Offers" description={panel.confirmation.summary}>
      <div className="space-y-4">
        {message ? <p className="text-sm text-emerald-800">{message}</p> : null}
        {error || (createResult && !createResult.ok) ? (
          <p className="text-sm text-red-700" role="alert">
            {error ?? createResult?.message}
          </p>
        ) : null}

        {!selected ? (
          <p className="text-sm text-[var(--issm-muted)]">
            Offers can be created only after the application is SELECTED.
          </p>
        ) : null}

        {canManage && selected && !activeOffer ? (
          <form data-issm-confirm="save"
            action={createAction}
            className="space-y-3 rounded border border-[var(--issm-border)] p-3"
          >
            <input type="hidden" name="institutionId" value={institutionId} />
            <input type="hidden" name="applicationId" value={applicationId} />
            <p className="text-sm font-semibold">Create offer draft</p>
            <label className="block text-xs font-semibold uppercase">
              Valid until
              <input
                type="datetime-local"
                name="validUntil"
                required
                defaultValue={defaultValidUntil()}
                className="mt-1 h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
              />
            </label>
            <label className="block text-xs font-semibold uppercase">
              Conditions
              <textarea
                name="conditionsText"
                rows={3}
                className="mt-1 w-full rounded border border-[var(--issm-border)] bg-white px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-xs font-semibold uppercase">
              Instructions
              <textarea
                name="instructionsText"
                rows={3}
                className="mt-1 w-full rounded border border-[var(--issm-border)] bg-white px-3 py-2 text-sm"
              />
            </label>
            <Button type="submit" disabled={createPending} loading={createPending} loadingLabel="Creating…">
              Create draft offer
            </Button>
          </form>
        ) : null}

        {activeOffer && canManage ? (
          <OfferLifecycleForms
            offer={activeOffer}
            applicationId={applicationId}
            institutionId={institutionId}
            onAction={refreshOnOk}
          />
        ) : null}

        {latestOffer &&
        canManage &&
        !activeOffer &&
        (latestOffer.status === "EXPIRED" ||
          latestOffer.status === "DECLINED" ||
          latestOffer.status === "WITHDRAWN") ? (
          <ReissueForm
            offer={latestOffer}
            applicationId={applicationId}
            institutionId={institutionId}
            onAction={refreshOnOk}
          />
        ) : null}

        <ul className="divide-y divide-[var(--issm-border)] border border-[var(--issm-border)]">
          {panel.offers.map((offer) => (
            <li
              key={offer.id}
              className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm"
            >
              <div>
                <p className="font-semibold">
                  {offer.offer_number}{" "}
                  <span className="font-normal text-[var(--issm-muted)]">
                    v{offer.version}
                  </span>
                </p>
                <p className="text-xs uppercase tracking-wide text-[var(--issm-muted)]">
                  {ADMISSION_OFFER_STATUS_LABELS[offer.status]} · Valid until{" "}
                  {formatDateTime(offer.valid_until)}
                </p>
              </div>
              <div className="flex gap-2">
                <Button asChild variant="outline">
                  <Link href={`/admissions/offers/${offer.id}`}>Open</Link>
                </Button>
                {(offer.status === "ISSUED" ||
                  offer.status === "ACCEPTED" ||
                  offer.letter_html) && (
                  <Button asChild variant="outline">
                    <Link href={`/admissions/offers/${offer.id}/letter`}>Letter</Link>
                  </Button>
                )}
              </div>
            </li>
          ))}
          {panel.offers.length === 0 ? (
            <li className="p-4 text-sm text-[var(--issm-muted)]">No offers yet.</li>
          ) : null}
        </ul>
      </div>
    </AdmissionsSectionCard>
  );
}

function OfferLifecycleForms({
  offer,
  applicationId,
  institutionId,
  onAction,
}: {
  offer: AdmissionOffer;
  applicationId: string;
  institutionId: string;
  onAction: (
    action: (formData: FormData) => Promise<AdmissionsSelectionOfferActionResult>,
    formData: FormData,
  ) => Promise<AdmissionsSelectionOfferActionResult>;
}) {
  const [updateResult, updateAction, updatePending] = useActionState(
    async (_prev: AdmissionsSelectionOfferActionResult | null, formData: FormData) =>
      onAction(updateDraftOfferAction, formData),
    null,
  );
  useActionResultToast(updateResult);
  const [issueResult, issueAction, issuePending] = useActionState(
    async (_prev: AdmissionsSelectionOfferActionResult | null, formData: FormData) =>
      onAction(issueOfferAction, formData),
    null,
  );
  useActionResultToast(issueResult);
  const [acceptResult, acceptAction, acceptPending] = useActionState(
    async (_prev: AdmissionsSelectionOfferActionResult | null, formData: FormData) =>
      onAction(acceptOfferAction, formData),
    null,
  );
  useActionResultToast(acceptResult);
  const [declineResult, declineAction, declinePending] = useActionState(
    async (_prev: AdmissionsSelectionOfferActionResult | null, formData: FormData) =>
      onAction(declineOfferAction, formData),
    null,
  );
  useActionResultToast(declineResult);
  const [withdrawResult, withdrawAction, withdrawPending] = useActionState(
    async (_prev: AdmissionsSelectionOfferActionResult | null, formData: FormData) =>
      onAction(withdrawOfferAction, formData),
    null,
  );
  useActionResultToast(withdrawResult);

  const actionError =
    (updateResult && !updateResult.ok && updateResult.message) ||
    (issueResult && !issueResult.ok && issueResult.message) ||
    (acceptResult && !acceptResult.ok && acceptResult.message) ||
    (declineResult && !declineResult.ok && declineResult.message) ||
    (withdrawResult && !withdrawResult.ok && withdrawResult.message) ||
    null;

  return (
    <div className="space-y-3 rounded border border-[var(--issm-border)] p-3">
      <p className="text-sm font-semibold">
        Active offer {offer.offer_number} · {ADMISSION_OFFER_STATUS_LABELS[offer.status]}
      </p>
      {actionError ? (
        <p className="text-sm text-red-700" role="alert">
          {actionError}
        </p>
      ) : null}

      {offer.status === "DRAFT" ? (
        <>
          <form data-issm-confirm="save" action={updateAction} className="space-y-3">
            <input type="hidden" name="institutionId" value={institutionId} />
            <input type="hidden" name="applicationId" value={applicationId} />
            <input type="hidden" name="id" value={offer.id} />
            <label className="block text-xs font-semibold uppercase">
              Valid until
              <input
                type="datetime-local"
                name="validUntil"
                required
                defaultValue={toDatetimeLocalValue(offer.valid_until)}
                className="mt-1 h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
              />
            </label>
            <label className="block text-xs font-semibold uppercase">
              Conditions
              <textarea
                name="conditionsText"
                rows={2}
                defaultValue={offer.conditions_text ?? ""}
                className="mt-1 w-full rounded border border-[var(--issm-border)] bg-white px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-xs font-semibold uppercase">
              Instructions
              <textarea
                name="instructionsText"
                rows={2}
                defaultValue={offer.instructions_text ?? ""}
                className="mt-1 w-full rounded border border-[var(--issm-border)] bg-white px-3 py-2 text-sm"
              />
            </label>
            <Button type="submit" variant="outline" disabled={updatePending} loading={updatePending} loadingLabel="Saving…">
              Update draft
            </Button>
          </form>
          <form data-issm-confirm="save" action={issueAction}>
            <input type="hidden" name="institutionId" value={institutionId} />
            <input type="hidden" name="applicationId" value={applicationId} />
            <input type="hidden" name="id" value={offer.id} />
            <Button type="submit" disabled={issuePending} loading={issuePending} loadingLabel="Issuing…">
              Issue offer
            </Button>
          </form>
        </>
      ) : null}

      {offer.status === "ISSUED" ? (
        <div className="flex flex-wrap gap-3">
          <form data-issm-confirm="save" action={acceptAction} className="space-y-2">
            <input type="hidden" name="institutionId" value={institutionId} />
            <input type="hidden" name="applicationId" value={applicationId} />
            <input type="hidden" name="id" value={offer.id} />
            <label className="block text-xs font-semibold uppercase">
              Accept remarks
              <input
                name="remarks"
                className="mt-1 h-10 w-56 rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
              />
            </label>
            <Button type="submit" disabled={acceptPending} loading={acceptPending} loadingLabel="Accepting…">
              Accept offer
            </Button>
          </form>
          <form data-issm-confirm="save" action={declineAction} className="space-y-2">
            <input type="hidden" name="institutionId" value={institutionId} />
            <input type="hidden" name="applicationId" value={applicationId} />
            <input type="hidden" name="id" value={offer.id} />
            <label className="block text-xs font-semibold uppercase">
              Decline reason
              <input
                name="reason"
                required
                className="mt-1 h-10 w-56 rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
              />
            </label>
            <Button type="submit" variant="outline" disabled={declinePending} loading={declinePending} loadingLabel="Declining…">
              Decline offer
            </Button>
          </form>
          <form data-issm-confirm="save" action={withdrawAction} className="space-y-2">
            <input type="hidden" name="institutionId" value={institutionId} />
            <input type="hidden" name="applicationId" value={applicationId} />
            <input type="hidden" name="id" value={offer.id} />
            <label className="block text-xs font-semibold uppercase">
              Withdraw reason
              <input
                name="reason"
                required
                className="mt-1 h-10 w-56 rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
              />
            </label>
            <Button type="submit" variant="outline" disabled={withdrawPending} loading={withdrawPending} loadingLabel="Withdrawing…">
              Withdraw offer
            </Button>
          </form>
        </div>
      ) : null}
    </div>
  );
}

function ReissueForm({
  offer,
  applicationId,
  institutionId,
  onAction,
}: {
  offer: AdmissionOffer;
  applicationId: string;
  institutionId: string;
  onAction: (
    action: (formData: FormData) => Promise<AdmissionsSelectionOfferActionResult>,
    formData: FormData,
  ) => Promise<AdmissionsSelectionOfferActionResult>;
}) {
  const [result, action, pending] = useActionState(
    async (_prev: AdmissionsSelectionOfferActionResult | null, formData: FormData) =>
      onAction(reissueOfferAction, formData),
    null,
  );
  useActionResultToast(result);

  return (
    <form data-issm-confirm="save" action={action} className="space-y-3 rounded border border-[var(--issm-border)] p-3">
      <input type="hidden" name="institutionId" value={institutionId} />
      <input type="hidden" name="applicationId" value={applicationId} />
      <input type="hidden" name="id" value={offer.id} />
      <p className="text-sm font-semibold">Reissue from {offer.offer_number}</p>
      {result && !result.ok ? (
        <p className="text-sm text-red-700" role="alert">
          {result.message}
        </p>
      ) : null}
      <label className="block text-xs font-semibold uppercase">
        Valid until
        <input
          type="datetime-local"
          name="validUntil"
          required
          defaultValue={defaultValidUntil()}
          className="mt-1 h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
        />
      </label>
      <label className="block text-xs font-semibold uppercase">
        Conditions
        <textarea
          name="conditionsText"
          rows={2}
          defaultValue={offer.conditions_text ?? ""}
          className="mt-1 w-full rounded border border-[var(--issm-border)] bg-white px-3 py-2 text-sm"
        />
      </label>
      <label className="block text-xs font-semibold uppercase">
        Instructions
        <textarea
          name="instructionsText"
          rows={2}
          defaultValue={offer.instructions_text ?? ""}
          className="mt-1 w-full rounded border border-[var(--issm-border)] bg-white px-3 py-2 text-sm"
        />
      </label>
      <label className="block text-xs font-semibold uppercase">
        Reason
        <input
          name="reason"
          required
          className="mt-1 h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
        />
      </label>
      <Button type="submit" disabled={pending} loading={pending} loadingLabel="Reissuing…">
        Reissue as new draft
      </Button>
    </form>
  );
}
