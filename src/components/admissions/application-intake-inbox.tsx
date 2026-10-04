"use client";

import { useActionState } from "react";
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
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function InboxRow({
  item,
  offerings,
  canManage,
}: {
  item: ApplicationIntakeInboxItem;
  offerings: Array<{ id: string; label: string }>;
  canManage: boolean;
}) {
  const router = useRouter();
  const [result, action, pending] = useActionState(
    async (_prev: AdmissionsIntakeActionResult | null, formData: FormData) => {
      const outcome = await retryApplicationIntakeReceiptAction(formData);
      if (outcome.ok) router.refresh();
      return outcome;
    },
    null,
  );
  const { identity } = item;
  const name = [identity.firstName, identity.lastName].filter(Boolean).join(" ") || "—";
  const hint =
    identity.offeringId || identity.offeringCode || identity.programmeCode || "—";

  return (
    <tr>
      <td className="whitespace-nowrap text-[11px]">{formatDateTime(item.createdAt)}</td>
      <td className="text-[11px]">{item.channel}</td>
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
          <form action={action} className="flex flex-wrap items-center gap-2">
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
            <Button type="submit" size="sm" disabled={pending || offerings.length === 0}>
              {pending ? "Retrying…" : "Retry"}
            </Button>
            {result ? (
              <span className={`text-xs ${result.ok ? "text-emerald-800" : "text-red-700"}`}>
                {result.message}
              </span>
            ) : null}
          </form>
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
          title="Database is not configured"
          description="Connect Supabase before reviewing intake receipts."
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
                  <th>Result</th>
                  <th>Reason</th>
                  <th>Applicant</th>
                  <th>Offering hint</th>
                  <th>Resolve</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <InboxRow key={item.id} item={item} offerings={offerings} canManage={canManage} />
                ))}
              </tbody>
            </AdmissionsDataTable>
          )}
        </AdmissionsSectionCard>
      ) : null}
    </div>
  );
}
