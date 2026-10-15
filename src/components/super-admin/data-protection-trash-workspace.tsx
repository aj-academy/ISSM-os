"use client";

import { useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import { Button } from "@/components/ui/button";
import { formatAdmissionDateTime } from "@/lib/admissions/display-datetime";
import {
  leadRestoreCodeLabel,
  type DeletedLeadListItem,
  type DeletedLeadTrashList,
  type LeadRestorePreview,
} from "@/lib/data-protection/lead-restore";
import {
  previewAdmissionLeadRestoreAction,
  restoreAdmissionLeadAction,
} from "@/server/actions/data-protection-leads";

const FIELD_CLASS =
  "h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm";

function statusClass(code: DeletedLeadListItem["code"]) {
  if (code === "ELIGIBLE") return "text-[var(--issm-navy)]";
  if (code === "ALREADY_RESTORED" || code === "RESTORED") return "text-muted-foreground";
  if (code === "DUPLICATE_CONFLICT" || code === "DEPENDENCY_CONFLICT" || code === "RESTORE_FAILED") {
    return "text-destructive";
  }
  return "text-foreground";
}

export function DataProtectionTrashWorkspace({
  initial,
  loadError,
  page,
  pageSize,
}: {
  initial: DeletedLeadTrashList;
  loadError?: string;
  page: number;
  pageSize: number;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState<DeletedLeadListItem | null>(null);
  const [preview, setPreview] = useState<LeadRestorePreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [confirmValue, setConfirmValue] = useState("");
  const [requestId, setRequestId] = useState("");
  const [restoreMessage, setRestoreMessage] = useState<string | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);

  const q = searchParams.get("q") ?? "";
  const institution = searchParams.get("institution") ?? "ALL";
  const deletedBy = searchParams.get("deletedBy") ?? "ALL";
  const from = searchParams.get("from") ?? "";
  const to = searchParams.get("to") ?? "";
  const status = searchParams.get("status") ?? "ALL";
  const sort = searchParams.get("sort") ?? "deleted_desc";
  const totalPages = Math.max(1, Math.ceil(initial.total / pageSize));

  function updateParams(patch: Record<string, string>) {
    const next = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (!value || value === "ALL") next.delete(key);
      else next.set(key, value);
    }
    if (!("page" in patch)) next.delete("page");
    startTransition(() => {
      router.replace(`${pathname}?${next.toString()}`);
    });
  }

  function openLead(row: DeletedLeadListItem) {
    setSelected(row);
    setPreview(null);
    setPreviewError(null);
    setConfirmValue("");
    setRestoreMessage(null);
    setRestoreError(null);
    setRequestId(crypto.randomUUID());
    setPreviewLoading(true);
    void previewAdmissionLeadRestoreAction(row.leadId).then((result) => {
      setPreviewLoading(false);
      if (!result.ok) {
        setPreviewError(result.message);
        return;
      }
      setPreview(result.preview);
    });
  }

  function closeLead() {
    setSelected(null);
    setPreview(null);
    setRestoring(false);
  }

  async function confirmRestore() {
    if (!selected || !preview || preview.code !== "ELIGIBLE") return;
    setRestoring(true);
    setRestoreError(null);
    setRestoreMessage(null);
    const result = await restoreAdmissionLeadAction({
      leadId: selected.leadId,
      confirmLeadNumber: confirmValue,
      requestId,
    });
    setRestoring(false);
    if (!result.ok) {
      setRestoreError(result.message);
      return;
    }
    setPreview(result.preview);
    if (result.preview.code === "RESTORED" || result.preview.code === "ALREADY_RESTORED") {
      setRestoreMessage(
        result.preview.idempotent
          ? "This restore was already completed."
          : "The original lead is active again. No message was sent.",
      );
      startTransition(() => router.refresh());
      return;
    }
    setRestoreError(result.preview.message ?? leadRestoreCodeLabel(result.preview.code));
  }

  const summary = initial.summary;

  return (
    <div className="space-y-5">
      {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <SummaryStat label="Deleted leads" value={summary.totalDeleted} />
        <SummaryStat label="Eligible" value={summary.eligible} />
        <SummaryStat label="Deleted in 7 days" value={summary.recentlyDeleted} />
        <SummaryStat label="Restored" value={summary.restored} />
        <SummaryStat label="Conflicts" value={summary.conflicts} />
      </div>

      <p className="text-sm text-muted-foreground">
        Admissions leads only. Campus is not stored on these records, so this list is not filtered
        by campus. Other modules are not part of this release.
      </p>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">Search</span>
          <input
            defaultValue={q}
            placeholder="Lead reference or name"
            className={FIELD_CLASS}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                updateParams({ q: (event.target as HTMLInputElement).value.trim() });
              }
            }}
            onBlur={(event) => updateParams({ q: event.target.value.trim() })}
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">Institution</span>
          <select
            value={institution}
            onChange={(event) => updateParams({ institution: event.target.value })}
            className={FIELD_CLASS}
          >
            <option value="ALL">All institutions</option>
            {initial.institutions.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">Deleted by</span>
          <select
            value={deletedBy}
            onChange={(event) => updateParams({ deletedBy: event.target.value })}
            className={FIELD_CLASS}
          >
            <option value="ALL">Anyone</option>
            {initial.deletedBy.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">Status</span>
          <select
            value={status}
            onChange={(event) => updateParams({ status: event.target.value })}
            className={FIELD_CLASS}
          >
            <option value="ALL">In trash</option>
            <option value="ELIGIBLE">Eligible</option>
            <option value="ALREADY_RESTORED">Restored</option>
            <option value="CONFLICT">Conflicts</option>
          </select>
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">Deleted from</span>
          <input
            type="date"
            value={from}
            onChange={(event) => updateParams({ from: event.target.value })}
            className={FIELD_CLASS}
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">Deleted to</span>
          <input
            type="date"
            value={to}
            onChange={(event) => updateParams({ to: event.target.value })}
            className={FIELD_CLASS}
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">Sort</span>
          <select
            value={sort}
            onChange={(event) => updateParams({ sort: event.target.value })}
            className={FIELD_CLASS}
          >
            <option value="deleted_desc">Newest deleted</option>
            <option value="deleted_asc">Oldest deleted</option>
            <option value="reference">Lead reference</option>
          </select>
        </label>
      </div>

      {initial.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">No deleted leads match these filters.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Lead</th>
                <th className="py-2 pr-3 font-medium">Institution</th>
                <th className="py-2 pr-3 font-medium">Source</th>
                <th className="py-2 pr-3 font-medium">Deleted by</th>
                <th className="py-2 pr-3 font-medium">Deleted</th>
                <th className="py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {initial.items.map((row) => (
                <tr key={row.leadId} className="border-b border-border/60">
                  <td className="py-2 pr-3">
                    <button
                      type="button"
                      className="text-left font-medium text-[var(--issm-navy)] underline-offset-2 hover:underline"
                      onClick={() => openLead(row)}
                    >
                      {row.displayName}
                    </button>
                    <div className="font-mono text-xs text-muted-foreground">{row.leadNumber}</div>
                  </td>
                  <td className="py-2 pr-3">{row.institutionName}</td>
                  <td className="py-2 pr-3">{row.source || "—"}</td>
                  <td className="py-2 pr-3">{row.deletedByName || "—"}</td>
                  <td className="py-2 pr-3 whitespace-nowrap">{formatAdmissionDateTime(row.deletedAt)}</td>
                  <td className={`py-2 ${statusClass(row.code)}`}>{leadRestoreCodeLabel(row.code)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="text-muted-foreground">
          {initial.total === 0 ? "0 records" : `${initial.offset + 1}–${Math.min(initial.offset + initial.items.length, initial.total)} of ${initial.total}`}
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
            disabled={pending || page >= totalPages}
            onClick={() => updateParams({ page: String(page + 1) })}
          >
            Next
          </Button>
        </div>
      </div>

      {selected ? (
        <AcademicDialog
          title={selected.displayName}
          subtitle={selected.leadNumber}
          description="Restore returns the original lead. It does not send messages or create an application."
          size="md"
          onClose={closeLead}
          loading={previewLoading}
          error={previewError}
          onRetry={() => openLead(selected)}
          footer={
            preview?.code === "ELIGIBLE" ? (
              <>
                <Button type="button" size="compact" variant="outline" onClick={closeLead} disabled={restoring}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="compact"
                  disabled={restoring || confirmValue.trim() !== preview.leadNumber}
                  onClick={() => {
                    void confirmRestore();
                  }}
                >
                  {restoring ? "Restoring…" : "Restore lead"}
                </Button>
              </>
            ) : (
              <Button type="button" size="compact" variant="outline" onClick={closeLead}>
                Close
              </Button>
            )
          }
        >
          {preview ? (
            <div className="space-y-4 text-sm">
              <dl className="grid gap-2 sm:grid-cols-2">
                <Detail label="Institution" value={preview.institutionName || "—"} />
                <Detail label="Campus" value="Not stored on this lead" />
                <Detail label="Source" value={preview.source || "—"} />
                <Detail label="Deleted" value={preview.deletedAt ? formatAdmissionDateTime(preview.deletedAt) : "—"} />
                <Detail label="Deleted by" value={preview.deletedByName || "—"} />
                <Detail label="Deletion reason" value={preview.deletionReason || "Not recorded"} />
                <Detail label="Eligibility" value={leadRestoreCodeLabel(preview.code)} />
              </dl>
              <div>
                <p className="font-medium text-foreground">Related records kept in place</p>
                <p className="text-muted-foreground">
                  {preview.dependencies.followups} follow-ups, {preview.dependencies.calls} calls,{" "}
                  {preview.dependencies.activityEvents} activity events,{" "}
                  {preview.dependencies.communicationJobs} communication jobs,{" "}
                  {preview.dependencies.reminders} reminders.
                </p>
              </div>
              {preview.warnings.map((warning) => (
                <p key={warning} className="text-destructive">
                  {warning}
                </p>
              ))}
              {preview.expectedOutcome ? <p>{preview.expectedOutcome}</p> : null}
              {preview.code === "ELIGIBLE" && preview.leadNumber ? (
                <label className="block">
                  <span className="mb-1 block text-muted-foreground">
                    Type {preview.leadNumber} to confirm
                  </span>
                  <input
                    value={confirmValue}
                    onChange={(event) => setConfirmValue(event.target.value)}
                    className={FIELD_CLASS}
                    autoComplete="off"
                    aria-label="Lead reference confirmation"
                  />
                </label>
              ) : null}
              {restoreMessage ? <p className="text-[var(--issm-navy)]">{restoreMessage}</p> : null}
              {restoreError ? <p className="text-destructive">{restoreError}</p> : null}
              <div>
                <p className="font-medium text-foreground">Audit</p>
                {preview.audit.length === 0 ? (
                  <p className="text-muted-foreground">No delete or restore audit rows for this lead.</p>
                ) : (
                  <ul className="mt-1 space-y-1 text-muted-foreground">
                    {preview.audit.map((row) => (
                      <li key={`${row.at}-${row.action}-${row.requestId ?? ""}`}>
                        {formatAdmissionDateTime(row.at)} · {row.action}
                        {row.result ? ` · ${row.result}` : ""}
                        {row.role ? ` · ${row.role}` : ""}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          ) : null}
        </AcademicDialog>
      ) : null}
    </div>
  );
}

function SummaryStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-[10px] border border-[var(--issm-line)] px-3 py-2">
      <div className="text-lg font-semibold text-[var(--issm-ink)]">{value}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
