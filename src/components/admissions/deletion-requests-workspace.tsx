"use client";

import { useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Inbox } from "lucide-react";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import {
  DataProtectionEmptyState,
  DataProtectionField,
  DataProtectionSummaryStrip,
  DataProtectionToolbar,
  dataProtectionFieldClass,
} from "@/components/super-admin/data-protection/ui";
import { Button } from "@/components/ui/button";
import { formatAdmissionDateTime } from "@/lib/admissions/display-datetime";
import {
  deletionRequestCodeLabel,
  deletionRequestStatusLabel,
  type DeletionRequestList,
  type DeletionRequestListItem,
  type StaffDeletedLeadForRequest,
  type StaffDeletedLeadList,
} from "@/lib/data-protection/deletion-requests";
import {
  cancelDeletionRequestAction,
  createDeletionRequestAction,
} from "@/server/actions/data-protection-deletion-requests";

export function AdmissionsDeletionRequestsWorkspace({
  deletedLeads,
  myRequests,
  loadError,
  page,
  pageSize,
  requestsPage,
  requestsPageSize,
}: {
  deletedLeads: StaffDeletedLeadList;
  myRequests: DeletionRequestList;
  loadError?: string;
  page: number;
  pageSize: number;
  requestsPage: number;
  requestsPageSize: number;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [selectedLead, setSelectedLead] = useState<StaffDeletedLeadForRequest | null>(null);
  const [reason, setReason] = useState("");
  const [clientRequestId, setClientRequestId] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [acting, setActing] = useState(false);

  const q = searchParams.get("q") ?? "";
  const leadTotalPages = Math.max(1, Math.ceil(deletedLeads.total / pageSize));
  const requestTotalPages = Math.max(1, Math.ceil(myRequests.total / requestsPageSize));
  const unavailable =
    deletedLeads.code === "UNAVAILABLE" || myRequests.code === "UNAVAILABLE";

  function updateParams(patch: Record<string, string>) {
    const next = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (!value || value === "ALL") next.delete(key);
      else next.set(key, value);
    }
    startTransition(() => {
      router.replace(`${pathname}?${next.toString()}`);
    });
  }

  function openRequestForm(lead: StaffDeletedLeadForRequest) {
    setSelectedLead(lead);
    setReason("");
    setMessage(null);
    setError(null);
    setClientRequestId(crypto.randomUUID());
  }

  async function submitRequest() {
    if (!selectedLead) return;
    setActing(true);
    setError(null);
    setMessage(null);
    const result = await createDeletionRequestAction({
      leadId: selectedLead.leadId,
      reason,
      clientRequestId,
    });
    setActing(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setMessage(
      result.result.code === "DUPLICATE_PENDING"
        ? `A pending request already exists: ${result.result.requestReference}`
        : `Request submitted: ${result.result.requestReference}`,
    );
    startTransition(() => router.refresh());
  }

  async function cancelOwn(row: DeletionRequestListItem) {
    if (!row.isOwn || row.status !== "PENDING") return;
    setActing(true);
    setError(null);
    const result = await cancelDeletionRequestAction({
      requestId: row.id,
      clientRequestId: crypto.randomUUID(),
    });
    setActing(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setMessage(`Cancelled ${result.result.requestReference}`);
    startTransition(() => router.refresh());
  }

  return (
    <div className="space-y-6">
      {loadError ? (
        <p className="rounded-[10px] border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {loadError}
        </p>
      ) : null}
      {error ? (
        <p className="rounded-[10px] border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {message ? (
        <p className="rounded-[10px] border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          {message}
        </p>
      ) : null}
      {unavailable ? (
        <p className="rounded-[10px] border border-amber-300/60 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          Deletion request workflow is not available until the Phase 2 database migration is applied.
        </p>
      ) : null}

      <DataProtectionSummaryStrip
        ariaLabel="Your deletion request summary"
        items={[
          { label: "Pending", value: myRequests.summary.pending },
          { label: "Approved", value: myRequests.summary.approved },
          { label: "Rejected", value: myRequests.summary.rejected },
          { label: "Cancelled", value: myRequests.summary.cancelled },
        ]}
      />

      <section className="space-y-3">
        <div>
          <h2 className="m-0 text-base font-semibold text-[var(--issm-ink)]">
            Soft-deleted leads in your institution
          </h2>
          <p className="m-0 mt-1 text-sm text-muted-foreground">
            Submit a deletion review request for Global Super Admin decision. This does not permanently
            delete the lead.
          </p>
        </div>

        <DataProtectionToolbar>
          <DataProtectionField id="adm-dr-search" label="Search" className="sm:min-w-[14rem]">
            <input
              id="adm-dr-search"
              defaultValue={q}
              placeholder="Lead reference or name"
              className={dataProtectionFieldClass}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  updateParams({ q: (event.target as HTMLInputElement).value.trim(), page: "1" });
                }
              }}
              onBlur={(event) =>
                updateParams({ q: event.target.value.trim(), page: "1" })
              }
            />
          </DataProtectionField>
        </DataProtectionToolbar>

        {deletedLeads.items.length === 0 ? (
          <DataProtectionEmptyState
            icon={<Inbox className="h-8 w-8" strokeWidth={1.5} />}
            title="No soft-deleted leads"
            description="When a lead is deleted from Lead Command Desk, authorized staff can request a deletion review here."
          />
        ) : (
          <div className="overflow-hidden rounded-[12px] border border-[var(--issm-line)] bg-white">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--issm-line)] bg-[var(--issm-bg)]/60 text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="px-3 py-2.5 font-semibold">Lead</th>
                    <th className="px-3 py-2.5 font-semibold">Deleted</th>
                    <th className="px-3 py-2.5 font-semibold">Pending request</th>
                    <th className="px-3 py-2.5 font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {deletedLeads.items.map((row) => (
                    <tr key={row.leadId} className="border-b border-[var(--issm-line)]/70 last:border-b-0">
                      <td className="px-3 py-2.5">
                        <div className="font-semibold">{row.displayName}</div>
                        <div className="font-mono text-xs text-muted-foreground">{row.leadNumber}</div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        {formatAdmissionDateTime(row.deletedAt)}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs">
                        {row.pendingRequestReference ?? "—"}
                      </td>
                      <td className="px-3 py-2.5">
                        {row.pendingRequestReference ? (
                          <span className="text-xs text-muted-foreground">Already requested</span>
                        ) : row.eligibility === "ELIGIBLE" ? (
                          <Button
                            type="button"
                            size="compact"
                            variant="outline"
                            onClick={() => openRequestForm(row)}
                          >
                            Request review
                          </Button>
                        ) : (
                          <span className="text-xs text-muted-foreground">{row.eligibility}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-3 text-sm">
          <span className="text-muted-foreground">
            {deletedLeads.total === 0
              ? "0 leads"
              : `${deletedLeads.offset + 1}–${Math.min(deletedLeads.offset + deletedLeads.items.length, deletedLeads.total)} of ${deletedLeads.total}`}
          </span>
          <div className="flex gap-2">
            <Button
              type="button"
              size="compact"
              variant="outline"
              disabled={pending || page <= 1}
              onClick={() => updateParams({ page: String(page - 1) })}
            >
              Previous
            </Button>
            <Button
              type="button"
              size="compact"
              variant="outline"
              disabled={pending || page >= leadTotalPages}
              onClick={() => updateParams({ page: String(page + 1) })}
            >
              Next
            </Button>
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <div>
          <h2 className="m-0 text-base font-semibold text-[var(--issm-ink)]">Request history</h2>
          <p className="m-0 mt-1 text-sm text-muted-foreground">
            Your institution-visible deletion review requests. You can cancel your own pending requests.
          </p>
        </div>

        {myRequests.items.length === 0 ? (
          <DataProtectionEmptyState
            title="No requests yet"
            description="Submitted deletion review requests will appear here with their current status."
          />
        ) : (
          <div className="overflow-hidden rounded-[12px] border border-[var(--issm-line)] bg-white">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--issm-line)] bg-[var(--issm-bg)]/60 text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="px-3 py-2.5 font-semibold">Request</th>
                    <th className="px-3 py-2.5 font-semibold">Lead</th>
                    <th className="px-3 py-2.5 font-semibold">Requested</th>
                    <th className="px-3 py-2.5 font-semibold">Status</th>
                    <th className="px-3 py-2.5 font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {myRequests.items.map((row) => (
                    <tr key={row.id} className="border-b border-[var(--issm-line)]/70 last:border-b-0">
                      <td className="px-3 py-2.5 font-mono text-xs font-semibold">
                        {row.requestReference}
                      </td>
                      <td className="px-3 py-2.5">
                        <div>{row.displayName}</div>
                        <div className="font-mono text-xs text-muted-foreground">{row.leadNumber}</div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        {formatAdmissionDateTime(row.requestedAt)}
                      </td>
                      <td className="px-3 py-2.5 font-medium">
                        {deletionRequestStatusLabel(row.status)}
                      </td>
                      <td className="px-3 py-2.5">
                        {row.isOwn && row.status === "PENDING" ? (
                          <Button
                            type="button"
                            size="compact"
                            variant="outline"
                            disabled={acting}
                            onClick={() => void cancelOwn(row)}
                          >
                            Cancel
                          </Button>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-3 text-sm">
          <span className="text-muted-foreground">
            {myRequests.total === 0
              ? "0 requests"
              : `${myRequests.offset + 1}–${Math.min(myRequests.offset + myRequests.items.length, myRequests.total)} of ${myRequests.total}`}
          </span>
          <div className="flex gap-2">
            <Button
              type="button"
              size="compact"
              variant="outline"
              disabled={pending || requestsPage <= 1}
              onClick={() => updateParams({ rpage: String(requestsPage - 1) })}
            >
              Previous
            </Button>
            <Button
              type="button"
              size="compact"
              variant="outline"
              disabled={pending || requestsPage >= requestTotalPages}
              onClick={() => updateParams({ rpage: String(requestsPage + 1) })}
            >
              Next
            </Button>
          </div>
        </div>
      </section>

      {selectedLead ? (
        <AcademicDialog
          title="Request deletion review"
          description="Global Super Admin will review this request. Approval does not permanently delete the lead."
          size="md"
          onClose={() => setSelectedLead(null)}
          footer={
            <div className="flex w-full flex-wrap justify-end gap-2">
              <Button type="button" size="compact" variant="outline" onClick={() => setSelectedLead(null)}>
                Close
              </Button>
              <Button
                type="button"
                size="compact"
                disabled={acting || reason.trim().length < 10}
                onClick={() => void submitRequest()}
              >
                Submit request
              </Button>
            </div>
          }
        >
          <div className="space-y-3 text-sm">
            <div>
              <div className="font-semibold">{selectedLead.displayName}</div>
              <div className="font-mono text-xs text-muted-foreground">{selectedLead.leadNumber}</div>
            </div>
            <p className="m-0 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
              This request does not permanently delete the record. Permanent deletion is not available.
            </p>
            <DataProtectionField id="adm-dr-reason" label="Review reason">
              <textarea
                id="adm-dr-reason"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                rows={4}
                className={`${dataProtectionFieldClass} h-auto min-h-[5rem] py-2`}
                placeholder="Explain why this soft-deleted lead should be reviewed (min. 10 characters)"
              />
            </DataProtectionField>
            {error ? <p className="text-destructive">{error}</p> : null}
            {message ? <p className="text-emerald-800">{message}</p> : null}
            {message?.startsWith("Request submitted") ? (
              <p className="text-xs text-muted-foreground">
                {deletionRequestCodeLabel("CREATED")}
              </p>
            ) : null}
          </div>
        </AcademicDialog>
      ) : null}
    </div>
  );
}
