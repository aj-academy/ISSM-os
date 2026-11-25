"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { Button } from "@/components/ui/button";
import { moduleAccessLabel } from "@/lib/super-admin/role-labels";
import { formatInstantInTimeZone } from "@/lib/placement/institution-datetime";
import { updateCampusAction } from "@/server/actions/campus-admin";
import type {
  OrganizationCampusDetail,
  OrganizationCampusSummary,
  OrganizationOverview,
} from "@/server/services/global-admin/organization";
import { getOrganizationCampusDetailAction } from "@/server/actions/super-admin-organization";

function StatusBadge({ status }: { status: string }) {
  const active = status === "ACTIVE";
  return (
    <span
      className={
        active
          ? "inline-flex items-center rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs text-emerald-800"
          : "inline-flex items-center rounded border border-[var(--issm-line)] bg-secondary/40 px-2 py-0.5 text-xs text-muted-foreground"
      }
    >
      {active ? "Active" : status === "INACTIVE" ? "Inactive" : status}
    </span>
  );
}

function Metric({ label, value }: { label: string; value: number | string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-lg font-semibold tabular-nums">{value}</p>
    </div>
  );
}

export function SuperAdminOrganizationWorkspace({
  initial,
  loadError,
}: {
  initial: OrganizationOverview;
  loadError?: string;
}) {
  const router = useRouter();
  const { ask, report } = useGuardedMutation();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(loadError ?? null);
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "INACTIVE">("ALL");
  const [detail, setDetail] = useState<OrganizationCampusDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [editing, setEditing] = useState<OrganizationCampusSummary | null>(null);
  const [draft, setDraft] = useState<{
    name: string;
    displayOrder: string;
    status: "ACTIVE" | "INACTIVE";
  } | null>(null);

  const campuses = useMemo(() => {
    if (statusFilter === "ALL") return initial.campuses;
    return initial.campuses.filter((campus) => campus.status === statusFilter);
  }, [initial.campuses, statusFilter]);

  function openDetail(campus: OrganizationCampusSummary) {
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    void getOrganizationCampusDetailAction(campus.id).then((result) => {
      setDetailLoading(false);
      if (!result.ok) {
        setDetailError(result.message);
        return;
      }
      setDetail(result.data);
    });
  }

  function startEdit(campus: OrganizationCampusSummary) {
    setEditing(campus);
    setDraft({
      name: campus.name,
      displayOrder: String(campus.displayOrder),
      status: campus.status === "INACTIVE" ? "INACTIVE" : "ACTIVE",
    });
  }

  async function saveEdit() {
    if (!editing || !draft || pending) return;
    if (draft.name.trim().length < 2 || !Number.isFinite(Number(draft.displayOrder))) {
      setError("Enter a campus name and display order.");
      return;
    }
    const accepted = await ask("UPDATE");
    if (!accepted) return;
    startTransition(async () => {
      setError(null);
      const result = await updateCampusAction({
        campusId: editing.id,
        name: draft.name,
        displayOrder: Number(draft.displayOrder),
        status: draft.status,
      });
      if (!result.ok) {
        setError(result.message);
        report({ ok: false, message: result.message }, { error: "Unable to update this campus. Please try again." });
        return;
      }
      report({ ok: true, message: "Campus updated." });
      setEditing(null);
      setDraft(null);
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      {error ? (
        <p className="rounded-md border border-[var(--issm-danger)]/40 bg-[var(--issm-danger)]/5 px-3 py-2 text-sm text-[var(--issm-danger)]">
          {error}
        </p>
      ) : null}

      <section className="space-y-2">
        <p className="text-sm text-[var(--issm-ink)]">{initial.purpose}</p>
        <div className="grid gap-2 rounded-md border border-[var(--issm-line)] bg-secondary/20 p-3 text-sm sm:grid-cols-2">
          <p>
            <span className="font-medium">Campus</span>
            <br />
            <span className="text-muted-foreground">
              {initial.campusVsUniversity.campus.replace(/^Campus\s*=\s*/, "")}
            </span>
          </p>
          <p>
            <span className="font-medium">Awarding University</span>
            <br />
            <span className="text-muted-foreground">
              {initial.campusVsUniversity.awardingUniversity.replace(
                /^Awarding University\s*=\s*/,
                "",
              )}
            </span>
          </p>
        </div>
        <p className="text-xs text-muted-foreground">
          Operational campus selector (header) shows active campuses only. This catalogue lists every
          campus in the institution
          {initial.timeZone ? ` · institution timezone ${initial.timeZone}` : ""}.
        </p>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">Campuses</h2>
        {initial.campuses.length > 2 ? (
          <label className="text-sm">
            <span className="mr-2 text-muted-foreground">Status</span>
            <select
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(event.target.value as "ALL" | "ACTIVE" | "INACTIVE")
              }
              className="h-8 rounded-md border border-[var(--issm-line)] bg-white px-2"
            >
              <option value="ALL">All</option>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
            </select>
          </label>
        ) : null}
      </div>

      {!loadError && campuses.length === 0 ? (
        <p className="rounded-md border border-dashed border-[var(--issm-line)] px-4 py-8 text-center text-sm text-muted-foreground">
          No campuses are configured for this institution.
        </p>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        {campuses.map((campus) => (
          <article
            key={campus.id}
            className="rounded-lg border border-[var(--issm-line)] bg-white p-4 shadow-sm"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold">{campus.name}</h3>
                <p className="text-sm text-muted-foreground">{campus.code}</p>
              </div>
              <StatusBadge status={campus.status} />
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Metric label="Staff" value={campus.staffCount} />
              <Metric label="Students" value={campus.studentCount} />
              <Metric label="Faculty" value={campus.facultyCount} />
              <Metric label="Module admins" value={campus.moduleAdminCount} />
            </dl>
            <p className="mt-3 text-xs text-muted-foreground">
              Timezone: {campus.timeZone ?? "—"} (institution)
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button type="button" size="compact" onClick={() => openDetail(campus)}>
                View
              </Button>
              <Button
                type="button"
                size="compact"
                variant="outline"
                onClick={() => startEdit(campus)}
              >
                Edit
              </Button>
            </div>
          </article>
        ))}
      </div>

      {editing && draft ? (
        <AcademicsLargeModal
          title={`Edit ${editing.name}`}
          subtitle={editing.code}
          onClose={() => {
            setEditing(null);
            setDraft(null);
          }}
        >
          <div className="space-y-3 text-sm">
            <label className="block">
              <span className="mb-1 block text-muted-foreground">Name</span>
              <input
                value={draft.name}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                className="h-9 w-full rounded-md border border-[var(--issm-line)] px-3"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-muted-foreground">Display order</span>
              <input
                type="number"
                value={draft.displayOrder}
                onChange={(event) => setDraft({ ...draft, displayOrder: event.target.value })}
                className="h-9 w-full rounded-md border border-[var(--issm-line)] px-3"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-muted-foreground">Status</span>
              <select
                value={draft.status}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    status: event.target.value === "INACTIVE" ? "INACTIVE" : "ACTIVE",
                  })
                }
                className="h-9 w-full rounded-md border border-[var(--issm-line)] px-3"
              >
                <option value="ACTIVE">Active</option>
                <option value="INACTIVE">Inactive</option>
              </select>
            </label>
            <p className="text-xs text-muted-foreground">
              Code stays stable. Deactivation is blocked while staff still have an active assignment.
            </p>
            <Button type="button" disabled={pending} onClick={saveEdit}>
              Save
            </Button>
          </div>
        </AcademicsLargeModal>
      ) : null}

      {detail || detailLoading || detailError ? (
        <AcademicsLargeModal
          title={detail?.name ?? "Campus details"}
          subtitle={detail?.code}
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
            <div className="space-y-5 text-sm">
              <section>
                <h3 className="mb-2 font-semibold">Identity</h3>
                <dl className="grid gap-2 sm:grid-cols-2">
                  <div>
                    <dt className="text-muted-foreground">Name</dt>
                    <dd>{detail.name}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Code</dt>
                    <dd>{detail.code}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Status</dt>
                    <dd>
                      <StatusBadge status={detail.status} />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Timezone</dt>
                    <dd>{detail.timeZone ?? "—"} (institution)</dd>
                  </div>
                </dl>
              </section>

              <section>
                <h3 className="mb-2 font-semibold">People</h3>
                <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Metric label="Staff" value={detail.staffCount} />
                  <Metric label="Faculty" value={detail.facultyCount} />
                  <Metric label="Students" value={detail.studentCount} />
                  <Metric label="Module admins" value={detail.moduleAdminCount} />
                </dl>
              </section>

              <section>
                <h3 className="mb-2 font-semibold">Academic context</h3>
                <dl className="grid grid-cols-3 gap-3">
                  <Metric label="Batches" value={detail.batchCount} />
                  <Metric label="Sections" value={detail.sectionCount} />
                  <Metric label="Houses" value={detail.houseCount} />
                </dl>
              </section>

              <section>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold">Module administration</h3>
                  <Link
                    href="/super-admin/users?category=module-admins"
                    className="text-sm text-[var(--issm-brand-dark)] underline-offset-2 hover:underline"
                  >
                    Manage in Users → Module Admins
                  </Link>
                </div>
                {detail.moduleAdmins.length === 0 ? (
                  <p className="text-muted-foreground">No module admins assigned to this campus.</p>
                ) : (
                  <ul className="space-y-2">
                    {detail.moduleAdmins.map((admin) => (
                      <li
                        key={`${admin.userId}-${admin.module}`}
                        className="rounded border border-[var(--issm-line)] px-3 py-2"
                      >
                        <p className="font-medium">{admin.fullName}</p>
                        <p className="text-xs text-muted-foreground">
                          {moduleAccessLabel(admin.module)} · {admin.email}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section>
                <h3 className="mb-2 font-semibold">Recent campus-related audit</h3>
                {detail.recentAudit.length === 0 ? (
                  <p className="text-muted-foreground">No recent campus audit events.</p>
                ) : (
                  <ul className="space-y-2">
                    {detail.recentAudit.map((event) => (
                      <li
                        key={event.id}
                        className="rounded border border-[var(--issm-line)] px-3 py-2"
                      >
                        <p className="font-medium">{event.actionLabel}</p>
                        <p className="text-xs text-muted-foreground">
                          {formatInstantInTimeZone(event.createdAt, detail.timeZone)} ·{" "}
                          {event.actorName ?? "System"}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          ) : null}
        </AcademicsLargeModal>
      ) : null}
    </div>
  );
}
