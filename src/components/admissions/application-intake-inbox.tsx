"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import { useActionState, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsPageHeader,
  AdmissionsSectionCard,
  admissionsControlClassName,
} from "@/components/admissions/ui";
import {
  retryApplicationIntakeReceiptAction,
  type AdmissionsIntakeActionResult,
} from "@/server/actions/admissions-application-intake";
import type { ApplicationIntakeInboxItem } from "@/server/services/admissions/application-intake-inbox";

function formatDateTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return formatDisplayDateTime(date);
}

type RetrySuccess = {
  receiptId: string;
  applicationId: string;
  applicationNumber?: string;
  message: string;
};

function InboxRow({
  item,
  offerings,
  canManage,
  onRetrySuccess,
}: {
  item: ApplicationIntakeInboxItem;
  offerings: Array<{ id: string; label: string }>;
  canManage: boolean;
  onRetrySuccess: (success: RetrySuccess) => void;
}) {
  const router = useRouter();
  const [result, action, pending] = useActionState(
    async (_prev: AdmissionsIntakeActionResult | null, formData: FormData) => {
      const outcome = await retryApplicationIntakeReceiptAction(formData);
      if (outcome.ok && outcome.applicationId) {
        onRetrySuccess({
          receiptId: String(formData.get("receiptId") ?? item.id),
          applicationId: outcome.applicationId,
          applicationNumber: outcome.applicationNumber,
          message: outcome.message,
        });
        // Defer refresh so the success banner / Open application affordance can render.
        queueMicrotask(() => router.refresh());
      }
      return outcome;
    },
    null,
  );
  useActionResultToast(result);
  const { identity } = item;
  const name = [identity.firstName, identity.lastName].filter(Boolean).join(" ") || "—";
  const hint =
    identity.offeringId || identity.offeringCode || identity.programmeCode || "—";
  const submissionRef = item.externalSubmissionId?.trim() || item.id.slice(0, 8);

  return (
    <tr>
      <td className="whitespace-nowrap text-[11px]">{formatDateTime(item.createdAt)}</td>
      <td className="text-[11px]">{item.channel}</td>
      <td className="font-mono text-[11px]" title={item.id}>
        {submissionRef}
      </td>
      <td className="text-[11px] font-semibold">{item.result}</td>
      <td className="font-mono text-[11px]">{item.reason ?? "—"}</td>
      <td>
        <div className="text-sm font-semibold">{name}</div>
        <div className="text-[11px] text-[var(--issm-muted)]">
          {identity.mobile || "—"} · {identity.email ?? "no email"}
        </div>
      </td>
      <td className="font-mono text-[11px]">{hint}</td>
      <td>
        {canManage ? (
          <div className="space-y-1">
            <form data-issm-confirm="save" action={action} className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="receiptId" value={item.id} />
              <select
                name="offeringId"
                required
                defaultValue=""
                aria-label="Offering for retry"
                className={admissionsControlClassName}
              >
                <option value="" disabled>
                  Select OPEN offering
                </option>
                {offerings.map((offering) => (
                  <option key={offering.id} value={offering.id}>
                    {offering.label}
                  </option>
                ))}
              </select>
              <Button type="submit" size="sm" disabled={pending || offerings.length === 0} loading={pending} loadingLabel="Retrying…">
                Retry
              </Button>
            </form>
            {result && !result.ok ? (
              <span className="text-xs text-red-700">{result.message}</span>
            ) : null}
          </div>
        ) : (
          <span className="text-xs text-[var(--issm-muted)]">Read only</span>
        )}
      </td>
    </tr>
  );
}

export function AdmissionsApplicationIntakeInbox({
  items,
  offerings,
  canManage,
  configured,
  loadError,
}: {
  items: ApplicationIntakeInboxItem[];
  offerings: Array<{ id: string; label: string }>;
  canManage: boolean;
  configured: boolean;
  loadError?: string;
}) {
  const [lastSuccess, setLastSuccess] = useState<RetrySuccess | null>(null);

  return (
    <div className="space-y-4">
      <AdmissionsPageHeader
        title="Application intake inbox"
        description="Website and import submissions that could not be mapped to an OPEN offering. Choose the correct offering and retry through canonical intake."
        actions={
          <Button asChild size="sm" variant="outline">
            <Link href="/admissions/applications">Back to Applications</Link>
          </Button>
        }
      />

      {!configured ? (
        <AdmissionsErrorState
          title="This page is unavailable"
          description="This page cannot be loaded right now. Try again later or contact your administrator."
        />
      ) : null}
      {loadError ? (
        <AdmissionsErrorState title="Unable to load intake inbox" description={loadError} />
      ) : null}
      {!canManage ? (
        <p className="text-sm text-[var(--issm-muted)]">
          You do not have permission to review the application intake inbox.
        </p>
      ) : null}

      {lastSuccess ? (
        <AdmissionsSectionCard
          title="Retry succeeded"
          description="The intake receipt was processed. Open the application to continue review."
        >
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="text-emerald-800">
              {lastSuccess.message}
              {lastSuccess.applicationNumber ? ` · ${lastSuccess.applicationNumber}` : ""}
            </span>
            <Button asChild size="sm">
              <Link href={`/admissions/applications/${lastSuccess.applicationId}`}>
                Open application
              </Link>
            </Button>
          </div>
        </AdmissionsSectionCard>
      ) : null}

      {canManage && !loadError ? (
        <AdmissionsSectionCard
          title="Needs attention"
          description={`${items.length} receipt${items.length === 1 ? "" : "s"} · FAILED_MAPPING, AMBIGUOUS, INVALID`}
        >
          {items.length === 0 ? (
            <AdmissionsEmptyState
              title="Inbox is clear"
              description="No unresolved failed or ambiguous application intake receipts."
            />
          ) : (
            <AdmissionsDataTable stickyHeader>
              <thead>
                <tr>
                  <th>Received</th>
                  <th>Channel</th>
                  <th>Submission ref</th>
                  <th>Result</th>
                  <th>Reason</th>
                  <th>Applicant</th>
                  <th>Offering hint</th>
                  <th>Resolve</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <InboxRow
                    key={item.id}
                    item={item}
                    offerings={offerings}
                    canManage={canManage}
                    onRetrySuccess={setLastSuccess}
                  />
                ))}
              </tbody>
            </AdmissionsDataTable>
          )}
        </AdmissionsSectionCard>
      ) : null}
    </div>
  );
}
