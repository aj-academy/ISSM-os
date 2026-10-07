"use client";

import { useMemo, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import {
  SuperAdminIconAction,
  SuperAdminIconActions,
} from "@/components/super-admin/super-admin-icon-action";
import { Button } from "@/components/ui/button";
import { PLATFORM_AUDIT_ACTIONS } from "@/lib/super-admin/kpi-definitions";
import { platformAuditActionLabel } from "@/lib/super-admin/audit-display";
import { moduleAccessLabel } from "@/lib/super-admin/role-labels";
import { getPlatformAuditDetailAction } from "@/server/actions/super-admin-audit";
import type {
  PlatformAuditDetail,
  PlatformAuditListItem,
  PlatformAuditListResult,
} from "@/server/services/global-admin/audit";
import { isOsModule } from "@/lib/modules/catalog";

function formatWhen(iso: string) {
  try {
    return new Intl.DateTimeFormat("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function readableEntries(record: Record<string, unknown> | null) {
  if (!record) return [] as Array<{ key: string; value: string }>;
  return Object.entries(record).map(([key, value]) => ({
    key,
    value:
      value == null
        ? "—"
        : typeof value === "string" || typeof value === "number" || typeof value === "boolean"
          ? String(value)
          : JSON.stringify(value),
  }));
}

export function SuperAdminAuditWorkspace({
  initial,
  loadError,
}: {
  initial: PlatformAuditListResult;
  loadError?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [detail, setDetail] = useState<PlatformAuditDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const q = searchParams.get("q") ?? "";
  const action = searchParams.get("action") ?? "ALL";
  const area = searchParams.get("area") ?? "ALL";
  const actor = searchParams.get("actor") ?? "ALL";
  const from = searchParams.get("from") ?? "";
  const to = searchParams.get("to") ?? "";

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

  const actorOptions = useMemo(() => initial.actors, [initial.actors]);

  function openDetail(row: PlatformAuditListItem) {
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    void getPlatformAuditDetailAction(row.id).then((result) => {
      setDetailLoading(false);
      if (!result.ok) {
        setDetailError(result.message);
        return;
      }
      setDetail(result.data);
    });
  }

  return (
    <div className="space-y-4">
      {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">Search</span>
          <input
            defaultValue={q}
            placeholder="Summary, actor, target…"
            className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
            onBlur={(event) => updateParams({ q: event.target.value.trim() })}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                updateParams({ q: (event.target as HTMLInputElement).value.trim() });
              }
            }}
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">Action</span>
          <select
            value={action}
            onChange={(event) => updateParams({ action: event.target.value })}
            className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
          >
            <option value="ALL">All actions</option>
            {PLATFORM_AUDIT_ACTIONS.map((code) => (
              <option key={code} value={code}>
                {platformAuditActionLabel(code)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">Area</span>
          <select
            value={area}
            onChange={(event) => updateParams({ area: event.target.value })}
            className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
          >
            <option value="ALL">All areas</option>
            <option value="Platform">Platform</option>
            <option value="Academics">Academics</option>
            <option value="Admissions">Admissions</option>
            <option value="Placements">Placements</option>
          </select>
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">Actor</span>
          <select
            value={actor}
            onChange={(event) => updateParams({ actor: event.target.value })}
            className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
          >
            <option value="ALL">All actors</option>
            {actorOptions.map((row) => (
              <option key={row.id} value={row.id}>
                {row.full_name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">From</span>
          <input
            type="date"
            value={from}
            onChange={(event) => updateParams({ from: event.target.value })}
            className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">To</span>
          <input
            type="date"
            value={to}
            onChange={(event) => updateParams({ to: event.target.value })}
            className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
          />
        </label>
      </div>

      {!loadError && initial.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">No audit activity matches these filters.</p>
      ) : null}

      {initial.items.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--issm-line)] text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Date & time</th>
                <th className="py-2 pr-3 font-medium">Actor</th>
                <th className="py-2 pr-3 font-medium">Action</th>
                <th className="py-2 pr-3 font-medium">Target</th>
                <th className="py-2 pr-3 font-medium">Area</th>
                <th className="py-2 pr-3 font-medium">Summary</th>
                <th className="py-2 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {initial.items.map((row) => (
                <tr key={row.id} className="border-b border-[var(--issm-line)]/70 align-top">
                  <td className="py-2 pr-3 whitespace-nowrap">{formatWhen(row.createdAt)}</td>
                  <td className="py-2 pr-3">{row.actorName ?? "—"}</td>
                  <td className="py-2 pr-3">{row.actionLabel}</td>
                  <td className="py-2 pr-3">{row.targetName ?? "—"}</td>
                  <td className="py-2 pr-3">{row.area}</td>
                  <td className="py-2 pr-3">{row.summary}</td>
                  <td className="py-2">
                    <SuperAdminIconActions>
                      <SuperAdminIconAction
                        label="View audit details"
                        icon="view"
                        data-action="VIEW_AUDIT"
                        onClick={() => openDetail(row)}
                      />
                    </SuperAdminIconActions>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <p className="text-muted-foreground">
          Page {initial.page} of {initial.totalPages} · {initial.total} record(s)
          {pending ? " · Updating…" : ""}
        </p>
        <div className="flex gap-2">
          <Button
            type="button"
            size="compact"
            variant="outline"
            disabled={pending || initial.page <= 1}
            onClick={() => updateParams({ page: String(initial.page - 1) })}
          >
            Previous
          </Button>
          <Button
            type="button"
            size="compact"
            variant="outline"
            disabled={pending || initial.page >= initial.totalPages}
            onClick={() => updateParams({ page: String(initial.page + 1) })}
          >
            Next
          </Button>
        </div>
      </div>

      {detail || detailLoading || detailError ? (
        <AcademicsLargeModal
          title={detail?.actionLabel ?? "Audit details"}
          subtitle={detail ? formatWhen(detail.createdAt) : undefined}
          onClose={() => {
            setDetail(null);
            setDetailError(null);
            setDetailLoading(false);
          }}
          loading={detailLoading}
          error={detailError}
          onRetry={() => {
            if (detail) openDetail(detail);
          }}
        >
          {detail ? (
            <div className="space-y-4 text-sm">
              <div className="grid gap-3 sm:grid-cols-2">
                <p>
                  <span className="text-muted-foreground">Action</span>
                  <br />
                  {detail.actionLabel}
                </p>
                <p>
                  <span className="text-muted-foreground">Performed by</span>
                  <br />
                  {detail.actorName ?? "—"}
                  {detail.actorRole ? ` (${detail.actorRole})` : ""}
                </p>
                <p>
                  <span className="text-muted-foreground">Date & time</span>
                  <br />
                  {formatWhen(detail.createdAt)}
                </p>
                <p>
                  <span className="text-muted-foreground">Target</span>
                  <br />
                  {detail.targetName ?? "—"}
                </p>
                <p>
                  <span className="text-muted-foreground">Area</span>
                  <br />
                  {detail.area}
                </p>
                <p>
                  <span className="text-muted-foreground">Module</span>
                  <br />
                  {detail.module && isOsModule(detail.module)
                    ? moduleAccessLabel(detail.module)
                    : "—"}
                </p>
              </div>
              <p>
                <span className="text-muted-foreground">Business summary</span>
                <br />
                {detail.summary}
              </p>
              {detail.reason ? (
                <p>
                  <span className="text-muted-foreground">Reason</span>
                  <br />
                  {detail.reason}
                </p>
              ) : null}

              {readableEntries(detail.metadata).length > 0 ? (
                <section>
                  <h3 className="mb-2 font-semibold">Details</h3>
                  <dl className="grid gap-2 sm:grid-cols-2">
                    {readableEntries(detail.metadata).map((entry) => (
                      <div key={entry.key} className="rounded-md border border-[var(--issm-line)] px-3 py-2">
                        <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                          {entry.key}
                        </dt>
                        <dd>{entry.value}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ) : null}

              {(readableEntries(detail.before).length > 0 ||
                readableEntries(detail.after).length > 0) ? (
                <section className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <h3 className="mb-2 font-semibold">Before</h3>
                    {readableEntries(detail.before).length === 0 ? (
                      <p className="text-muted-foreground">—</p>
                    ) : (
                      <ul className="space-y-1 text-muted-foreground">
                        {readableEntries(detail.before).map((entry) => (
                          <li key={entry.key}>
                            {entry.key}: {entry.value}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div>
                    <h3 className="mb-2 font-semibold">After</h3>
                    {readableEntries(detail.after).length === 0 ? (
                      <p className="text-muted-foreground">—</p>
                    ) : (
                      <ul className="space-y-1 text-muted-foreground">
                        {readableEntries(detail.after).map((entry) => (
                          <li key={entry.key}>
                            {entry.key}: {entry.value}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </section>
              ) : null}
            </div>
          ) : null}
        </AcademicsLargeModal>
      ) : null}
    </div>
  );
}
