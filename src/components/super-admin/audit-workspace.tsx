"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import { DataTablePagination, DataTableSearch } from "@/components/data-table";
import {
  SuperAdminIconAction,
  SuperAdminIconActions,
} from "@/components/super-admin/super-admin-icon-action";
import { TableHeaderFilter } from "@/components/data-table";
import {
  AUDIT_CATEGORY_LABEL,
  type AuditCategory,
} from "@/lib/super-admin/audit-catalogue";
import { moduleAccessLabel } from "@/lib/super-admin/role-labels";
import { formatInstantInTimeZone } from "@/lib/placement/institution-datetime";
import { isOsModule } from "@/lib/modules/catalog";
import { getPlatformAuditDetailAction } from "@/server/actions/super-admin-audit";
import type {
  PlatformAuditDetail,
  PlatformAuditListItem,
  PlatformAuditListResult,
} from "@/server/services/global-admin/audit";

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

const CATEGORY_TABS: Array<{ value: AuditCategory; label: string }> = [
  { value: "ALL", label: "All" },
  { value: "SUPER_ADMIN", label: AUDIT_CATEGORY_LABEL.SUPER_ADMIN },
  { value: "ADMISSIONS", label: AUDIT_CATEGORY_LABEL.ADMISSIONS },
  { value: "ACADEMICS", label: AUDIT_CATEGORY_LABEL.ACADEMICS },
  { value: "PLACEMENT", label: AUDIT_CATEGORY_LABEL.PLACEMENT },
  { value: "CAMPUS", label: AUDIT_CATEGORY_LABEL.CAMPUS },
  { value: "SYSTEM", label: AUDIT_CATEGORY_LABEL.SYSTEM },
];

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
  const category = (searchParams.get("category") ?? searchParams.get("area") ?? "ALL") as string;
  const action = searchParams.get("action") ?? "ALL";
  const actor = searchParams.get("actor") ?? "ALL";
  const role = searchParams.get("role") ?? "ALL";
  const campus = searchParams.get("campus") ?? "ALL";
  const moduleFilter = searchParams.get("module") ?? "ALL";
  const from = searchParams.get("from") ?? "";
  const to = searchParams.get("to") ?? "";
  const timeZone = initial.timeZone;

  function updateParams(patch: Record<string, string>) {
    const next = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(patch)) {
      // Keep category=ALL out of the URL; other ALL sentinels clear the filter.
      if (!value || value === "ALL") next.delete(key);
      else next.set(key, value);
    }
    // Drop legacy area when using category.
    if ("category" in patch) next.delete("area");
    if (!("page" in patch)) next.delete("page");
    const query = next.toString();
    startTransition(() => {
      router.replace(query ? `${pathname}?${query}` : pathname);
    });
  }

  const campusOptions = useMemo(
    () => [
      { value: "INSTITUTION", label: "Institution-wide" },
      ...initial.campuses.map((row) => ({ value: row.id, label: row.name })),
    ],
    [initial.campuses],
  );

  const moduleOptions = useMemo(
    () => [
      { value: "ACADEMICS", label: moduleAccessLabel("ACADEMICS") },
      { value: "ADMISSIONS", label: moduleAccessLabel("ADMISSIONS") },
      { value: "PLACEMENTS", label: moduleAccessLabel("PLACEMENTS") },
    ],
    [],
  );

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

  const activeCategory = CATEGORY_TABS.some((tab) => tab.value === category)
    ? category
    : category === "Platform"
      ? "SUPER_ADMIN"
      : category === "Placements"
        ? "PLACEMENT"
        : "ALL";

  return (
    <div className="space-y-4">
      {loadError ? (
        <p className="rounded-md border border-[var(--issm-danger)]/40 bg-[var(--issm-danger)]/5 px-3 py-2 text-sm text-[var(--issm-danger)]">
          {loadError}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Audit categories">
        {CATEGORY_TABS.map((tab) => {
          const selected = activeCategory === tab.value;
          const next = new URLSearchParams(searchParams.toString());
          if (tab.value === "ALL") next.delete("category");
          else next.set("category", tab.value);
          next.delete("area");
          next.delete("page");
          const query = next.toString();
          const href = query ? `${pathname}?${query}` : pathname;
          return (
            <Link
              key={tab.value}
              href={href}
              role="tab"
              aria-selected={selected}
              scroll={false}
              className={
                selected
                  ? "rounded-md bg-[var(--issm-brand)] px-3 py-1.5 text-sm font-medium text-white"
                  : "rounded-md border border-[var(--issm-line)] bg-white px-3 py-1.5 text-sm text-[var(--issm-ink)] hover:bg-secondary/50"
              }
            >
              {tab.label}
            </Link>
          );
        })}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <DataTableSearch
          key={q}
          value={q}
          loading={pending}
          placeholder="Search actor, action, entity, module…"
          onChange={(value) => updateParams({ q: value })}
          className="w-full max-w-md"
        />
        <div className="flex flex-wrap gap-2 text-sm">
          <label className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
            <span className="text-muted-foreground">From</span>
            <input
              type="date"
              value={from}
              aria-label="From date"
              onChange={(event) => updateParams({ from: event.target.value })}
              className="h-11 w-full min-w-0 max-w-full rounded-md border border-[var(--issm-line)] bg-white px-2 sm:h-9 sm:w-auto"
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
            <span className="text-muted-foreground">To</span>
            <input
              type="date"
              value={to}
              aria-label="To date"
              onChange={(event) => updateParams({ to: event.target.value })}
              className="h-11 w-full min-w-0 max-w-full rounded-md border border-[var(--issm-line)] bg-white px-2 sm:h-9 sm:w-auto"
            />
          </label>
        </div>
      </div>

      {!loadError && initial.items.length === 0 ? (
        <p className="rounded-md border border-dashed border-[var(--issm-line)] px-4 py-8 text-center text-sm text-muted-foreground">
          No audit activity matches these filters.
        </p>
      ) : null}

      {initial.items.length > 0 ? (
        <>
          <div className="hidden min-w-0 max-w-full overflow-x-auto min-[1025px]:block">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--issm-line)]">
                  <th className="py-2 pr-3 font-medium text-muted-foreground">Date &amp; Time</th>
                  <th className="py-2 pr-3">
                    <TableHeaderFilter
                      label="Actor"
                      value={actor}
                      options={initial.actors.map((row) => ({
                        value: row.id,
                        label: row.full_name,
                      }))}
                      onChange={(value) => updateParams({ actor: value })}
                    />
                  </th>
                  <th className="py-2 pr-3">
                    <TableHeaderFilter
                      label="Role"
                      value={role}
                      options={initial.roles}
                      onChange={(value) => updateParams({ role: value })}
                    />
                  </th>
                  <th className="py-2 pr-3">
                    <TableHeaderFilter
                      label="Campus"
                      value={campus}
                      options={campusOptions}
                      onChange={(value) => updateParams({ campus: value })}
                    />
                  </th>
                  <th className="py-2 pr-3">
                    <TableHeaderFilter
                      label="Module"
                      value={moduleFilter}
                      options={moduleOptions}
                      onChange={(value) => updateParams({ module: value })}
                    />
                  </th>
                  <th className="py-2 pr-3">
                    <TableHeaderFilter
                      label="Action"
                      value={action}
                      options={initial.filterActions}
                      onChange={(value) => updateParams({ action: value })}
                    />
                  </th>
                  <th className="py-2 pr-3 font-medium text-muted-foreground">Entity / Record</th>
                  <th className="py-2 pr-3 font-medium text-muted-foreground">Result</th>
                  <th className="py-2 font-medium text-muted-foreground">Details</th>
                </tr>
              </thead>
              <tbody>
                {initial.items.map((row) => (
                  <tr key={row.id} className="border-b border-[var(--issm-line)]/70 align-top">
                    <td className="py-2 pr-3 whitespace-nowrap">
                      {formatInstantInTimeZone(row.createdAt, timeZone)}
                    </td>
                    <td className="py-2 pr-3">
                      <div className="font-medium">{row.actorName ?? "—"}</div>
                      {row.actorEmail ? (
                        <div className="text-xs text-muted-foreground">{row.actorEmail}</div>
                      ) : null}
                    </td>
                    <td className="py-2 pr-3">
                      <span className="sr-only">
                        {row.roleSource === "event" ? "Role at event" : "Role unavailable"}
                      </span>
                      {row.actorRole}
                    </td>
                    <td className="py-2 pr-3">{row.campusLabel}</td>
                    <td className="py-2 pr-3">
                      {row.module && isOsModule(row.module)
                        ? moduleAccessLabel(row.module)
                        : "—"}
                    </td>
                    <td className="py-2 pr-3">
                      <div>{row.actionLabel}</div>
                      <div className="text-xs text-muted-foreground">{row.area}</div>
                    </td>
                    <td className="py-2 pr-3">{row.entityLabel}</td>
                    <td className="py-2 pr-3">
                      <span className="inline-flex items-center rounded border border-[var(--issm-line)] px-2 py-0.5 text-xs">
                        {row.result}
                      </span>
                    </td>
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

          <ul className="min-w-0 space-y-3 min-[1025px]:hidden">
            {initial.items.map((row) => (
              <li
                key={row.id}
                className="rounded-md border border-[var(--issm-line)] bg-white p-3 text-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-medium">{row.actionLabel}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatInstantInTimeZone(row.createdAt, timeZone)}
                    </p>
                  </div>
                  <SuperAdminIconAction
                    label="View audit details"
                    icon="view"
                    data-action="VIEW_AUDIT"
                    onClick={() => openDetail(row)}
                  />
                </div>
                <dl className="mt-2 grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <dt className="text-muted-foreground">Actor</dt>
                    <dd>{row.actorName ?? "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Role</dt>
                    <dd>{row.actorRole}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Campus</dt>
                    <dd>{row.campusLabel}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Entity</dt>
                    <dd>{row.entityLabel}</dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <DataTablePagination
        page={initial.page}
        totalPages={initial.totalPages}
        total={initial.total}
        pending={pending}
        onPageChange={(nextPage) => updateParams({ page: String(nextPage) })}
      />

      {detail || detailLoading || detailError ? (
        <AcademicsLargeModal
          title={detail?.actionLabel ?? "Audit details"}
          subtitle={
            detail ? formatInstantInTimeZone(detail.createdAt, timeZone) : undefined
          }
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
                <section>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Actor
                  </h3>
                  <p className="font-medium">{detail.actorName ?? "—"}</p>
                  {detail.actorEmail ? (
                    <p className="text-xs text-muted-foreground">{detail.actorEmail}</p>
                  ) : null}
                  <p className="text-muted-foreground">
                    {detail.roleSource === "event" ? "Role at event" : "Role unavailable"}:{" "}
                    {detail.actorRole}
                  </p>
                </section>
                <section>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Action
                  </h3>
                  <p className="font-medium">{detail.actionLabel}</p>
                  <p className="text-xs text-muted-foreground">Event code: {detail.action}</p>
                </section>
                <section>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Entity
                  </h3>
                  <p>{detail.entityLabel}</p>
                  <p className="text-xs text-muted-foreground">{detail.entityType}</p>
                </section>
                <section>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Module
                  </h3>
                  <p>
                    {detail.module && isOsModule(detail.module)
                      ? moduleAccessLabel(detail.module)
                      : "—"}
                  </p>
                </section>
                <section>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Campus
                  </h3>
                  <p>{detail.campusLabel}</p>
                </section>
                <section>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Date / Time
                  </h3>
                  <p>{formatInstantInTimeZone(detail.createdAt, timeZone)}</p>
                </section>
                <section>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Result
                  </h3>
                  <p>
                    <span className="inline-flex rounded border border-[var(--issm-line)] px-2 py-0.5 text-xs">
                      {detail.result}
                    </span>
                    <span className="ml-2 text-xs text-muted-foreground">
                      Success/failure is not stored on this record.
                    </span>
                  </p>
                </section>
                <section>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Category
                  </h3>
                  <p>{detail.area}</p>
                </section>
              </div>

              <p>
                <span className="text-muted-foreground">Summary</span>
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
                  <h3 className="mb-2 font-semibold">Metadata</h3>
                  <dl className="grid gap-2 sm:grid-cols-2">
                    {readableEntries(detail.metadata).map((entry) => (
                      <div
                        key={entry.key}
                        className="rounded-md border border-[var(--issm-line)] px-3 py-2"
                      >
                        <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                          {entry.key}
                        </dt>
                        <dd>{entry.value}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ) : null}

              {readableEntries(detail.before).length > 0 ||
              readableEntries(detail.after).length > 0 ? (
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
