"use client";
import { IssmPendingLabel } from "@/components/ux/issm-loader";
import { formatDisplayDate } from "@/lib/datetime/display-format";

import { useEffect, useMemo, useState, useTransition } from "react";
import { MoreHorizontal, Plus, RefreshCw } from "lucide-react";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { AdmissionsModal } from "@/components/admissions/ui/modal";
import {
  createVendorAndInviteAction,
  deleteVendorUserAccountAction,
  inviteVendorUserAction,
  resendVendorInviteAction,
  resetVendorUserAccessAction,
  setAdmissionVendorStatusAction,
  setVendorUserStatusAction,
  upsertAdmissionVendorAction,
  type VendorInviteActionResult,
} from "@/server/actions/admissions-vendors";
import type {
  VendorDirectoryRow,
  VendorInviteStatus,
  VendorMasterStatus,
} from "@/types/vendor-portal";

const VENDOR_NOTICE_KEY = "issm-vendor-mutation-notice";

type VendorNotice = { ok: boolean; message?: string | null; partial?: boolean };

type VendorInviteResult = {
  membershipId: string;
  userId: string;
  email: string;
  vendorName: string;
  accountCreated: boolean;
  membershipActive: boolean;
  inviteStatus: VendorInviteStatus;
  delivery: "INVITE_SENT" | "REUSED" | "FAILED";
  reused: boolean;
  message: string;
  safeFailureReason: string | null;
};

type ConfirmKind =
  | null
  | { kind: "delete-account"; membershipId: string; email: string }
  | { kind: "deactivate-vendor"; vendorId: string; name: string }
  | { kind: "suspend-login"; membershipId: string }
  | { kind: "reactivate-login"; membershipId: string };

function StatusBadge({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: "neutral" | "ok" | "warn" | "bad" | "muted";
}) {
  const tones = {
    neutral: "bg-[#eef3f8] text-[var(--issm-ink)]",
    ok: "bg-emerald-50 text-emerald-800",
    warn: "bg-amber-50 text-amber-900",
    bad: "bg-red-50 text-red-800",
    muted: "bg-[#f4f7fa] text-[var(--issm-muted)]",
  };
  return (
    <span
      className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.04em] ${tones[tone]}`}
    >
      {label}
    </span>
  );
}

function portalTone(status: VendorDirectoryRow["portalLoginStatus"]) {
  if (status === "ACTIVE") return "ok" as const;
  if (status === "SUSPENDED") return "warn" as const;
  return "muted" as const;
}

function inviteTone(status: VendorDirectoryRow["inviteStatus"]) {
  if (status === "SENT" || status === "ACCEPTED") return "ok" as const;
  if (status === "FAILED") return "bad" as const;
  if (status === "SENDING") return "warn" as const;
  return "muted" as const;
}

function vendorStatusTone(status: VendorMasterStatus) {
  if (status === "ACTIVE") return "ok" as const;
  if (status === "SUSPENDED") return "warn" as const;
  return "muted" as const;
}

function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  try {
    return formatDisplayDate(value);
  } catch {
    return "—";
  }
}

function ExternalWebsite({ href }: { href: string | null }) {
  if (!href) return <span className="text-[var(--issm-muted)]">—</span>;
  let display = href;
  try {
    display = new URL(href).hostname.replace(/^www\./, "");
  } catch {
    /* keep raw */
  }
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-[var(--issm-brand-dark)] underline-offset-2 hover:underline"
    >
      {display}
    </a>
  );
}

function Field({
  label,
  name,
  required,
  type = "text",
  defaultValue,
  placeholder,
  hint,
}: {
  label: string;
  name: string;
  required?: boolean;
  type?: string;
  defaultValue?: string;
  placeholder?: string;
  hint?: string;
}) {
  return (
    <label className="block text-xs font-semibold text-[var(--issm-ink)]">
      {label}
      {required ? <span className="text-red-600"> *</span> : null}
      <input
        name={name}
        type={type}
        required={required}
        defaultValue={defaultValue}
        placeholder={placeholder}
        className="mt-1 h-9 w-full rounded-md border border-[#d7e0ea] bg-white px-2.5 text-sm font-normal"
      />
      {hint ? <span className="mt-1 block text-[11px] font-normal text-[var(--issm-muted)]">{hint}</span> : null}
    </label>
  );
}

export function VendorsAdminWorkspace({
  initialRows,
  total,
  page,
  pageSize,
}: {
  initialRows: VendorDirectoryRow[];
  total: number;
  page: number;
  pageSize: number;
}) {
  const [rows] = useState(initialRows);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [portalFilter, setPortalFilter] = useState("ALL");
  const [inviteFilter, setInviteFilter] = useState("ALL");
  const [createdFrom, setCreatedFrom] = useState("");
  const [createdTo, setCreatedTo] = useState("");
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [editRow, setEditRow] = useState<VendorDirectoryRow | null>(null);
  const [viewRow, setViewRow] = useState<VendorDirectoryRow | null>(null);
  const [inviteResult, setInviteResult] = useState<VendorInviteResult | null>(null);
  const [inviteFailed, setInviteFailed] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmKind>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const { ask, report } = useGuardedMutation();

  useEffect(() => {
    const raw = sessionStorage.getItem(VENDOR_NOTICE_KEY);
    if (!raw) return;
    sessionStorage.removeItem(VENDOR_NOTICE_KEY);
    try {
      const notice = JSON.parse(raw) as VendorNotice;
      report({ ok: Boolean(notice.ok), message: notice.message }, { partial: notice.partial });
    } catch {
      sessionStorage.removeItem(VENDOR_NOTICE_KEY);
    }
  }, [report]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (statusFilter !== "ALL" && row.status !== statusFilter) return false;
      if (portalFilter !== "ALL" && row.portalLoginStatus !== portalFilter) return false;
      if (inviteFilter !== "ALL" && row.inviteStatus !== inviteFilter) return false;
      if (createdFrom) {
        const from = new Date(createdFrom).getTime();
        if (!Number.isNaN(from) && new Date(row.created_at).getTime() < from) return false;
      }
      if (createdTo) {
        const to = new Date(createdTo).getTime();
        if (!Number.isNaN(to) && new Date(row.created_at).getTime() > to) return false;
      }
      if (!q) return true;
      const hay = [
        row.name,
        row.code,
        row.primary_contact_name,
        row.mobile,
        row.contact_email,
        row.company_name,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [rows, query, statusFilter, portalFilter, inviteFilter, createdFrom, createdTo]);

  const totalPages = Math.max(1, Math.ceil(Math.max(filtered.length, total) / pageSize));

  function refreshFromServer(notice?: VendorNotice) {
    if (notice) {
      sessionStorage.setItem(
        VENDOR_NOTICE_KEY,
        JSON.stringify({
          ok: notice.ok,
          message: notice.message ?? "",
          partial: Boolean(notice.partial),
        }),
      );
    }
    window.location.reload();
  }

  function finishVendorMutation(result: VendorNotice) {
    if (!result.ok && !result.partial) {
      report({ ok: false, message: result.message });
      return;
    }
    refreshFromServer(result);
  }

  function handleInviteResult(result: VendorInviteActionResult) {
    if (result.invite) {
      setInviteResult(result.invite);
      setInviteFailed(result.invite.inviteStatus === "FAILED");
      return;
    }
    if (!result.ok) {
      setFormError(result.message);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => {
            setFormError(null);
            setCreateOpen(true);
          }}
          className="inline-flex h-10 items-center gap-1.5 rounded-md bg-[var(--issm-navy)] px-3.5 text-sm font-semibold text-white"
        >
          <Plus className="h-4 w-4" aria-hidden />
          Create Vendor
        </button>
      </div>

      <div className="rounded-xl border border-[#d7e0ea] bg-white p-3 sm:p-4">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
          <label className="sm:col-span-2 text-[11px] font-semibold text-[var(--issm-muted)]">
            Search
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Vendor / Contact / Mobile / Email / Company"
              className="mt-1 h-9 w-full rounded-md border border-[#d7e0ea] px-2.5 text-sm font-normal text-[var(--issm-ink)]"
            />
          </label>
          <label className="text-[11px] font-semibold text-[var(--issm-muted)]">
            Status
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="mt-1 h-9 w-full rounded-md border border-[#d7e0ea] px-2 text-sm font-normal"
            >
              <option value="ALL">All</option>
              <option value="ACTIVE">ACTIVE</option>
              <option value="SUSPENDED">SUSPENDED</option>
              <option value="INACTIVE">INACTIVE</option>
            </select>
          </label>
          <label className="text-[11px] font-semibold text-[var(--issm-muted)]">
            Portal Login
            <select
              value={portalFilter}
              onChange={(e) => setPortalFilter(e.target.value)}
              className="mt-1 h-9 w-full rounded-md border border-[#d7e0ea] px-2 text-sm font-normal"
            >
              <option value="ALL">All</option>
              <option value="ACTIVE">ACTIVE</option>
              <option value="NOT_CREATED">NOT CREATED</option>
              <option value="SUSPENDED">SUSPENDED</option>
            </select>
          </label>
          <label className="text-[11px] font-semibold text-[var(--issm-muted)]">
            Invite Status
            <select
              value={inviteFilter}
              onChange={(e) => setInviteFilter(e.target.value)}
              className="mt-1 h-9 w-full rounded-md border border-[#d7e0ea] px-2 text-sm font-normal"
            >
              <option value="ALL">All</option>
              <option value="NOT_SENT">NOT SENT</option>
              <option value="SENT">SENT</option>
              <option value="FAILED">FAILED</option>
              <option value="ACCEPTED">ACCEPTED</option>
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2 lg:col-span-2">
            <label className="text-[11px] font-semibold text-[var(--issm-muted)]">
              Created from
              <input
                type="date"
                value={createdFrom}
                onChange={(e) => setCreatedFrom(e.target.value)}
                className="mt-1 h-9 w-full rounded-md border border-[#d7e0ea] px-2 text-sm font-normal"
              />
            </label>
            <label className="text-[11px] font-semibold text-[var(--issm-muted)]">
              Created to
              <input
                type="date"
                value={createdTo}
                onChange={(e) => setCreatedTo(e.target.value)}
                className="mt-1 h-9 w-full rounded-md border border-[#d7e0ea] px-2 text-sm font-normal"
              />
            </label>
          </div>
        </div>
      </div>

      {/* Desktop table */}
      <div className="hidden overflow-x-auto rounded-xl border border-[#d7e0ea] bg-white lg:block">
        <table className="min-w-full border-collapse text-left text-xs">
          <thead className="bg-[#f7fafc] text-[11px] uppercase tracking-[0.04em] text-[var(--issm-muted)]">
            <tr>
              {[
                "Vendor",
                "Contact Person",
                "Mobile",
                "Email",
                "Company",
                "Website",
                "Portal Login",
                "Invite Status",
                "Vendor Status",
                "Leads",
                "Duplicates",
                "Admission Confirmed",
                "Created",
                "Actions",
              ].map((h) => (
                <th key={h} className="whitespace-nowrap px-3 py-2.5 font-semibold">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={14} className="px-3 py-10 text-center text-sm text-[var(--issm-muted)]">
                  No vendors match these filters.
                </td>
              </tr>
            ) : (
              filtered.map((row) => (
                <tr key={row.id} className="border-t border-[#eef3f8] align-top hover:bg-[#fafcfe]">
                  <td className="px-3 py-2.5">
                    <button
                      type="button"
                      className="text-left font-semibold text-[var(--issm-ink)] hover:underline"
                      onClick={() => setViewRow(row)}
                    >
                      {row.name}
                    </button>
                    <div className="text-[11px] text-[var(--issm-muted)]">{row.code}</div>
                  </td>
                  <td className="px-3 py-2.5">{row.primary_contact_name || "—"}</td>
                  <td className="px-3 py-2.5 whitespace-nowrap">{row.mobile || "—"}</td>
                  <td className="px-3 py-2.5">{row.contact_email || "—"}</td>
                  <td className="px-3 py-2.5">{row.company_name || "—"}</td>
                  <td className="px-3 py-2.5">
                    <ExternalWebsite href={row.website} />
                  </td>
                  <td className="px-3 py-2.5">
                    <StatusBadge
                      label={row.portalLoginStatus.replace("_", " ")}
                      tone={portalTone(row.portalLoginStatus)}
                    />
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="space-y-1">
                      <StatusBadge
                        label={row.inviteStatus.replace("_", " ")}
                        tone={inviteTone(row.inviteStatus)}
                      />
                      {row.lastInviteAttemptAt ? (
                        <div className="text-[10px] text-[var(--issm-muted)]">
                          {formatDate(row.lastInviteAttemptAt)}
                        </div>
                      ) : null}
                      {row.inviteStatus === "FAILED" && row.membershipId ? (
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 text-[10px] font-bold text-[var(--issm-brand-dark)]"
                          disabled={pending}
                          onClick={() => {
                            const membershipId = row.membershipId;
                            if (!membershipId) return;
                            void (async () => {
                              const accepted = await ask("SAVE", {
                                title: "Retry this vendor invite?",
                                message: "Are you sure you want to save these changes?",
                                confirmLabel: "Save",
                              });
                              if (!accepted) return;
                              startTransition(async () => {
                                const result = await resendVendorInviteAction(membershipId);
                                handleInviteResult(result);
                                finishVendorMutation({
                                  ok: result.ok,
                                  message: result.message,
                                  partial: result.invite?.inviteStatus === "FAILED",
                                });
                              });
                            })();
                          }}
                        >
                          <RefreshCw className="h-3 w-3" /> Retry
                        </button>
                      ) : null}
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <StatusBadge label={row.status} tone={vendorStatusTone(row.status)} />
                  </td>
                  <td className="px-3 py-2.5 tabular-nums">{row.volumes.total}</td>
                  <td className="px-3 py-2.5 tabular-nums">{row.volumes.duplicates}</td>
                  <td className="px-3 py-2.5 tabular-nums">{row.volumes.confirmed}</td>
                  <td className="px-3 py-2.5 whitespace-nowrap">{formatDate(row.created_at)}</td>
                  <td className="relative px-3 py-2.5">
                    <button
                      type="button"
                      aria-label="Actions"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#d7e0ea]"
                      onClick={() => setMenuOpenId(menuOpenId === row.id ? null : row.id)}
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </button>
                    {menuOpenId === row.id ? (
                      <ActionMenu
                        row={row}
                        onClose={() => setMenuOpenId(null)}
                        onView={() => {
                          setViewRow(row);
                          setMenuOpenId(null);
                        }}
                        onEdit={() => {
                          setEditRow(row);
                          setMenuOpenId(null);
                        }}
                        pending={pending}
                        startTransition={startTransition}
                        onInviteResult={handleInviteResult}
                        onConfirm={setConfirm}
                        onDone={(notice) => {
                          if (notice && !notice.ok && !notice.partial) {
                            report(notice);
                            return;
                          }
                          refreshFromServer(notice);
                        }}
                      />
                    ) : null}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Mobile cards */}
      <div className="space-y-3 lg:hidden">
        {filtered.length === 0 ? (
          <div className="rounded-xl border border-[#d7e0ea] bg-white px-4 py-8 text-center text-sm text-[var(--issm-muted)]">
            No vendors match these filters.
          </div>
        ) : (
          filtered.map((row) => (
            <article key={row.id} className="rounded-xl border border-[#d7e0ea] bg-white p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <button
                    type="button"
                    className="text-left text-sm font-bold"
                    onClick={() => setViewRow(row)}
                  >
                    {row.name}
                  </button>
                  <div className="text-[11px] text-[var(--issm-muted)]">{row.code}</div>
                </div>
                <StatusBadge label={row.status} tone={vendorStatusTone(row.status)} />
              </div>
              <dl className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <dt className="text-[var(--issm-muted)]">Contact</dt>
                  <dd className="m-0 font-medium">{row.primary_contact_name || "—"}</dd>
                </div>
                <div>
                  <dt className="text-[var(--issm-muted)]">Mobile</dt>
                  <dd className="m-0 font-medium">{row.mobile || "—"}</dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-[var(--issm-muted)]">Email</dt>
                  <dd className="m-0 font-medium">{row.contact_email || "—"}</dd>
                </div>
                <div>
                  <dt className="text-[var(--issm-muted)]">Portal</dt>
                  <dd className="m-0">
                    <StatusBadge
                      label={row.portalLoginStatus.replace("_", " ")}
                      tone={portalTone(row.portalLoginStatus)}
                    />
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--issm-muted)]">Invite</dt>
                  <dd className="m-0">
                    <StatusBadge
                      label={row.inviteStatus.replace("_", " ")}
                      tone={inviteTone(row.inviteStatus)}
                    />
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--issm-muted)]">Leads</dt>
                  <dd className="m-0 font-medium">{row.volumes.total}</dd>
                </div>
                <div>
                  <dt className="text-[var(--issm-muted)]">Confirmed</dt>
                  <dd className="m-0 font-medium">{row.volumes.confirmed}</dd>
                </div>
              </dl>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="rounded-md border border-[#d7e0ea] px-3 py-1.5 text-xs font-semibold"
                  onClick={() => setViewRow(row)}
                >
                  View
                </button>
                <button
                  type="button"
                  className="rounded-md border border-[#d7e0ea] px-3 py-1.5 text-xs font-semibold"
                  onClick={() => setEditRow(row)}
                >
                  Edit
                </button>
                {row.portalLoginStatus === "NOT_CREATED" ? (
                  <button
                    type="button"
                    className="rounded-md bg-[var(--issm-navy)] px-3 py-1.5 text-xs font-semibold text-white"
                    disabled={pending || !row.contact_email || !row.primary_contact_name}
                    onClick={() => {
                      if (!row.contact_email || !row.primary_contact_name) return;
                      const vendorId = row.id;
                      const fullName = row.primary_contact_name;
                      const email = row.contact_email;
                      void (async () => {
                        const accepted = await ask("SAVE", {
                          title: "Create this vendor login?",
                          message: "Are you sure you want to save these changes?",
                          confirmLabel: "Save",
                        });
                        if (!accepted) return;
                        startTransition(async () => {
                          const fd = new FormData();
                          fd.set("vendorId", vendorId);
                          fd.set("fullName", fullName);
                          fd.set("email", email);
                          const result = await inviteVendorUserAction(fd);
                          handleInviteResult(result);
                          finishVendorMutation({
                            ok: result.ok,
                            message: result.message,
                            partial: result.invite?.inviteStatus === "FAILED",
                          });
                        });
                      })();
                    }}
                  >
                    Create Login
                  </button>
                ) : null}
              </div>
            </article>
          ))
        )}
      </div>

      <div className="flex items-center justify-between text-xs text-[var(--issm-muted)]">
        <span>
          Showing {filtered.length} of {total} vendors · page {page} / {totalPages}
        </span>
      </div>

      {/* Create / Edit modal */}
      <VendorFormModal
        open={createOpen || Boolean(editRow)}
        mode={editRow ? "edit" : "create"}
        row={editRow}
        pending={pending}
        error={formError}
        onClose={() => {
          setCreateOpen(false);
          setEditRow(null);
          setFormError(null);
        }}
        onSave={(fd, withLogin) => {
          startTransition(async () => {
            setFormError(null);
            if (withLogin) {
              const result = await createVendorAndInviteAction(fd);
              if (!result.ok && !result.invite) {
                setFormError(result.message);
                report(result);
                return;
              }
              setCreateOpen(false);
              setEditRow(null);
              handleInviteResult(result);
              finishVendorMutation({
                ok: result.ok,
                message: result.message,
                partial: result.invite?.inviteStatus === "FAILED",
              });
              return;
            }
            const result = await upsertAdmissionVendorAction(fd);
            if (!result.ok) {
              setFormError(result.message);
              report(result);
              return;
            }
            setCreateOpen(false);
            setEditRow(null);
            finishVendorMutation(result);
          });
        }}
      />

      {/* View modal */}
      <AdmissionsModal
        open={Boolean(viewRow)}
        onClose={() => setViewRow(null)}
        title="View Vendor"
        size="lg"
        footer={
          <>
            <button
              type="button"
              className="rounded-md border border-[#d7e0ea] px-3 py-2 text-xs font-semibold"
              onClick={() => setViewRow(null)}
            >
              Close
            </button>
            {viewRow ? (
              <button
                type="button"
                className="rounded-md bg-[var(--issm-navy)] px-3 py-2 text-xs font-semibold text-white"
                onClick={() => {
                  setEditRow(viewRow);
                  setViewRow(null);
                }}
              >
                Edit
              </button>
            ) : null}
          </>
        }
      >
        {viewRow ? <VendorDetail row={viewRow} /> : null}
      </AdmissionsModal>

      {/* Invite result */}
      <AdmissionsModal
        open={Boolean(inviteResult)}
        onClose={() => {
          setInviteResult(null);
          setInviteFailed(false);
        }}
        title={
          inviteFailed
            ? "Invite email failed — Vendor Portal access not activated"
            : "Vendor account created"
        }
        size="md"
        footer={
          inviteFailed ? (
            <>
              <button
                type="button"
                className="rounded-md border border-[#d7e0ea] px-3 py-2 text-xs font-semibold"
                onClick={() => {
                  const email = inviteResult?.email ?? "";
                  void navigator.clipboard?.writeText(email);
                }}
              >
                Copy Login Email
              </button>
              <button
                type="button"
                className="rounded-md border border-[#d7e0ea] px-3 py-2 text-xs font-semibold"
                onClick={() => {
                  setInviteResult(null);
                  setInviteFailed(false);
                }}
              >
                Close
              </button>
              {inviteResult?.membershipId ? (
                <button
                  type="button"
                  disabled={pending}
                  className="rounded-md bg-[var(--issm-navy)] px-3 py-2 text-xs font-semibold text-white"
                  onClick={() => {
                    const membershipId = inviteResult.membershipId;
                    if (!membershipId) return;
                    void (async () => {
                      const accepted = await ask("SAVE", {
                        title: "Retry this vendor invite?",
                        message: "Are you sure you want to save these changes?",
                        confirmLabel: "Save",
                      });
                      if (!accepted) return;
                      startTransition(async () => {
                        const result = await resendVendorInviteAction(membershipId);
                        handleInviteResult(result);
                        finishVendorMutation({
                          ok: result.ok,
                          message: result.message,
                          partial: result.invite?.inviteStatus === "FAILED",
                        });
                      });
                    })();
                  }}
                >
                  Retry Invite
                </button>
              ) : null}
            </>
          ) : (
            <>
              <button
                type="button"
                className="rounded-md border border-[#d7e0ea] px-3 py-2 text-xs font-semibold"
                onClick={() => {
                  setInviteResult(null);
                }}
              >
                Done
              </button>
              <button
                type="button"
                className="rounded-md bg-[var(--issm-navy)] px-3 py-2 text-xs font-semibold text-white"
                onClick={() => {
                  const match = rows.find((r) => r.id === inviteResult?.membershipId) ??
                    rows.find((r) => r.loginEmail === inviteResult?.email);
                  setInviteResult(null);
                  if (match) setViewRow(match);
                  else refreshFromServer();
                }}
              >
                View Vendor
              </button>
            </>
          )
        }
      >
        {inviteResult ? (
          <dl className="space-y-3 text-sm">
            {inviteFailed ? (
              <>
                <ResultRow label="Login Account" value="CREATED" />
                <ResultRow label="Vendor Membership" value="ACTIVE" />
                <ResultRow label="Invite Email" value="FAILED" />
                <ResultRow
                  label="Safe failure reason"
                  value={inviteResult.safeFailureReason ?? "Invite email could not be sent."}
                />
              </>
            ) : (
              <>
                <ResultRow label="Vendor" value={inviteResult.vendorName} />
                <ResultRow label="Login email" value={inviteResult.email} />
                <ResultRow
                  label="Invite"
                  value={
                    inviteResult.inviteStatus === "SENT"
                      ? "Sent successfully"
                      : inviteResult.inviteStatus === "ACCEPTED"
                        ? "Already activated"
                        : inviteResult.inviteStatus
                  }
                />
                <ResultRow
                  label="Status"
                  value={
                    inviteResult.inviteStatus === "ACCEPTED"
                      ? "Vendor activated"
                      : "Awaiting vendor activation"
                  }
                />
              </>
            )}
          </dl>
        ) : null}
      </AdmissionsModal>

      {/* Confirmations */}
      <AdmissionsModal
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        title={
          confirm?.kind === "delete-account"
            ? "Delete Vendor Login?"
            : confirm?.kind === "deactivate-vendor"
              ? "Deactivate Vendor?"
              : confirm?.kind === "suspend-login"
                ? "Suspend Login?"
                : "Reactivate Login?"
        }
        size="sm"
        footer={
          <>
            <button
              type="button"
              className="rounded-md border border-[#d7e0ea] px-3 py-2 text-xs font-semibold"
              onClick={() => setConfirm(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={pending}
              className="rounded-md bg-red-700 px-3 py-2 text-xs font-semibold text-white"
              onClick={() => {
                if (!confirm) return;
                const current = confirm;
                startTransition(async () => {
                  const result =
                    current.kind === "delete-account"
                      ? await deleteVendorUserAccountAction(current.membershipId)
                      : current.kind === "deactivate-vendor"
                        ? await setAdmissionVendorStatusAction(current.vendorId, "INACTIVE")
                        : current.kind === "suspend-login"
                          ? await setVendorUserStatusAction(current.membershipId, "SUSPENDED")
                          : await setVendorUserStatusAction(current.membershipId, "ACTIVE");
                  if (!result.ok) {
                    report(result);
                    return;
                  }
                  setConfirm(null);
                  finishVendorMutation(result);
                });
              }}
            >
              {confirm?.kind === "delete-account"
                ? "Delete Account"
                : confirm?.kind === "deactivate-vendor"
                  ? "Deactivate Vendor"
                  : "Confirm"}
            </button>
          </>
        }
      >
        {confirm?.kind === "delete-account" ? (
          <p className="m-0 text-sm text-[var(--issm-ink)]">
            This will remove/revoke portal access for <strong>{confirm.email}</strong>. The vendor
            record and historical lead/audit records will be preserved.
          </p>
        ) : confirm?.kind === "deactivate-vendor" ? (
          <p className="m-0 text-sm">
            <strong>{confirm.name}</strong> will become inactive. Lead history stays intact.
          </p>
        ) : (
          <p className="m-0 text-sm">Confirm this account access change.</p>
        )}
      </AdmissionsModal>
    </div>
  );
}

function ResultRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--issm-muted)]">
        {label}
      </dt>
      <dd className="m-0 mt-1 font-medium">{value}</dd>
    </div>
  );
}

function VendorDetail({ row }: { row: VendorDirectoryRow }) {
  return (
    <div className="space-y-5">
      <section className="grid gap-3 sm:grid-cols-2 text-sm">
        <Detail label="Vendor Name" value={row.name} />
        <Detail label="Vendor Code" value={row.code} />
        <Detail label="Company Name" value={row.company_name} />
        <div>
          <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--issm-muted)]">
            Website
          </p>
          <div className="mt-1">
            <ExternalWebsite href={row.website} />
          </div>
        </div>
        <Detail label="Primary Contact" value={row.primary_contact_name} />
        <Detail label="Mobile" value={row.mobile} />
        <Detail label="Email" value={row.contact_email} />
        <Detail label="Vendor Status" value={row.status} />
        <Detail label="Portal Login Status" value={row.portalLoginStatus.replace("_", " ")} />
        <Detail label="Invite Status" value={row.inviteStatus.replace("_", " ")} />
        <Detail label="Last Invite Attempt" value={formatDate(row.lastInviteAttemptAt)} />
        <Detail label="Created Date" value={formatDate(row.created_at)} />
      </section>
      <section className="grid grid-cols-3 gap-3 rounded-lg border border-[#eef3f8] bg-[#f7fafc] p-3 text-center">
        <Metric label="Leads Submitted" value={row.volumes.total} />
        <Metric label="Duplicates" value={row.volumes.duplicates} />
        <Metric label="Admission Confirmed" value={row.volumes.confirmed} />
      </section>
      {row.notes ? (
        <Detail label="Notes" value={row.notes} />
      ) : null}
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div>
      <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--issm-muted)]">
        {label}
      </p>
      <p className="m-0 mt-1 text-sm font-medium">{value?.trim() ? value : "—"}</p>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <p className="m-0 text-lg font-bold tabular-nums">{value}</p>
      <p className="m-0 text-[11px] text-[var(--issm-muted)]">{label}</p>
    </div>
  );
}

function VendorFormModal({
  open,
  mode,
  row,
  pending,
  error,
  onClose,
  onSave,
}: {
  open: boolean;
  mode: "create" | "edit";
  row: VendorDirectoryRow | null;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (fd: FormData, withLogin: boolean) => void;
}) {
  const { ask } = useGuardedMutation();
  return (
    <AdmissionsModal
      open={open}
      onClose={onClose}
      title={mode === "create" ? "Create Vendor" : "Edit Vendor"}
      size="lg"
    >
      <form data-issm-confirm="update"
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          onSave(fd, false);
        }}
      >
        {row ? <input type="hidden" name="id" value={row.id} /> : null}

        <section className="space-y-3">
          <h3 className="m-0 text-sm font-bold">Vendor Information</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Vendor Name" name="name" required defaultValue={row?.name} />
            {mode === "edit" ? (
              <label className="block text-xs font-semibold">
                Vendor Code
                <input
                  name="code"
                  readOnly
                  value={row?.code ?? ""}
                  className="mt-1 h-9 w-full rounded-md border border-[#d7e0ea] bg-[#f7fafc] px-2.5 text-sm text-[var(--issm-muted)]"
                />
              </label>
            ) : (
              <p className="m-0 self-end text-xs text-[var(--issm-muted)] sm:pb-2">
                Vendor code is assigned automatically (for example <strong>VP-000001</strong>).
                Lead source becomes <strong>VENDOR_&#123;CODE&#125;</strong> on first lead.
              </p>
            )}
            <Field
              label="Company / Organization Name"
              name="companyName"
              defaultValue={row?.company_name ?? undefined}
            />
            <Field
              label="Website"
              name="website"
              type="url"
              placeholder="https://"
              defaultValue={row?.website ?? undefined}
            />
            <label className="block text-xs font-semibold sm:col-span-2">
              Vendor Status
              <select
                name="status"
                defaultValue={row?.status ?? "ACTIVE"}
                className="mt-1 h-9 w-full rounded-md border border-[#d7e0ea] px-2 text-sm font-normal"
              >
                <option value="ACTIVE">ACTIVE</option>
                <option value="SUSPENDED">SUSPENDED</option>
                <option value="INACTIVE">INACTIVE</option>
              </select>
            </label>
            <label className="block text-xs font-semibold sm:col-span-2">
              Notes
              <textarea
                name="notes"
                rows={2}
                defaultValue={row?.notes ?? ""}
                className="mt-1 w-full rounded-md border border-[#d7e0ea] px-2.5 py-2 text-sm font-normal"
              />
            </label>
          </div>
        </section>

        <section className="space-y-3">
          <h3 className="m-0 text-sm font-bold">Contact Information</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Primary Contact Name"
              name="primaryContactName"
              required
              defaultValue={row?.primary_contact_name ?? undefined}
            />
            <Field
              label="Mobile Number"
              name="mobile"
              required
              defaultValue={row?.mobile ?? undefined}
              placeholder="+91…"
            />
            <Field
              label="Email Address"
              name="contactEmail"
              type="email"
              required
              defaultValue={row?.contact_email ?? undefined}
              hint="Required to create Vendor Portal login."
            />
          </div>
        </section>

        {mode === "create" ? (
          <section className="space-y-1 rounded-lg border border-[#eef3f8] bg-[#f7fafc] px-3 py-2">
            <h3 className="m-0 text-sm font-bold">Portal Access</h3>
            <p className="m-0 text-xs text-[var(--issm-muted)]">
              Use <strong>Save &amp; Create Login</strong> to provision Auth access and send an
              invite. Invite status will show as SENT when the Auth invite API accepts the request
              (not mailbox delivery).
            </p>
          </section>
        ) : null}

        {error ? <p className="m-0 text-sm text-red-700">{error}</p> : null}

        <div className="flex flex-wrap justify-end gap-2 border-t border-[#eef3f8] pt-4">
          <button
            type="button"
            className="rounded-md border border-[#d7e0ea] px-3 py-2 text-xs font-semibold"
            onClick={onClose}
            disabled={pending}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={pending}
            className="rounded-md border border-[#d7e0ea] px-3 py-2 text-xs font-semibold"
          >
            <IssmPendingLabel pending={pending} label="Saving…">Save Vendor</IssmPendingLabel>
          </button>
          {mode === "create" ? (
            <button
              type="button"
              disabled={pending}
              className="rounded-md bg-[var(--issm-navy)] px-3 py-2 text-xs font-semibold text-white"
              onClick={(e) => {
                const form = (e.currentTarget as HTMLButtonElement).closest("form");
                if (!(form instanceof HTMLFormElement) || !form.reportValidity()) return;
                void (async () => {
                  const accepted = await ask("SAVE", {
                    title: "Save this vendor and create a login?",
                    message: "Are you sure you want to save these changes?",
                    confirmLabel: "Save",
                  });
                  if (!accepted) return;
                  onSave(new FormData(form), true);
                })();
              }}
            >
              <IssmPendingLabel pending={pending} label="Working…">{"Save & Create Login"}</IssmPendingLabel>
            </button>
          ) : null}
        </div>
      </form>
    </AdmissionsModal>
  );
}

function ActionMenu({
  row,
  onClose,
  onView,
  onEdit,
  pending,
  startTransition,
  onInviteResult,
  onConfirm,
  onDone,
}: {
  row: VendorDirectoryRow;
  onClose: () => void;
  onView: () => void;
  onEdit: () => void;
  pending: boolean;
  startTransition: (cb: () => void) => void;
  onInviteResult: (result: VendorInviteActionResult) => void;
  onConfirm: (c: ConfirmKind) => void;
  onDone: (notice?: VendorNotice) => void;
}) {
  const { ask } = useGuardedMutation();
  const item = (label: string, onClick: () => void, danger = false) => (
    <button
      type="button"
      disabled={pending}
      className={`block w-full px-3 py-2 text-left text-xs font-semibold hover:bg-[#f7fafc] ${
        danger ? "text-red-700" : "text-[var(--issm-ink)]"
      }`}
      onClick={() => {
        onClose();
        onClick();
      }}
    >
      {label}
    </button>
  );

  return (
    <div className="absolute right-3 z-20 mt-1 w-48 rounded-md border border-[#d7e0ea] bg-white py-1 shadow-lg">
      {item("View", onView)}
      {item("Edit", onEdit)}
      {row.portalLoginStatus === "NOT_CREATED"
        ? item("Create Login", () => {
            if (!row.contact_email || !row.primary_contact_name) {
              onDone({ ok: false, message: "Vendor contact name and email are required." });
              return;
            }
            const vendorId = row.id;
            const fullName = row.primary_contact_name;
            const email = row.contact_email;
            void (async () => {
              const accepted = await ask("SAVE", {
                title: "Create this vendor login?",
                message: "Are you sure you want to save these changes?",
                confirmLabel: "Save",
              });
              if (!accepted) return;
              startTransition(async () => {
                const fd = new FormData();
                fd.set("vendorId", vendorId);
                fd.set("fullName", fullName);
                fd.set("email", email);
                const result = await inviteVendorUserAction(fd);
                onInviteResult(result);
                onDone({
                  ok: result.ok,
                  message: result.message,
                  partial: result.invite?.inviteStatus === "FAILED",
                });
              });
            })();
          })
        : null}
      {row.membershipId &&
      row.portalLoginStatus !== "NOT_CREATED" &&
      row.inviteStatus !== "ACCEPTED"
        ? item("Resend Invite", () => {
            const membershipId = row.membershipId;
            if (!membershipId) return;
            void (async () => {
              const accepted = await ask("SAVE", {
                title: "Resend this vendor invite?",
                message: "Are you sure you want to save these changes?",
                confirmLabel: "Save",
              });
              if (!accepted) return;
              startTransition(async () => {
                const result = await resendVendorInviteAction(membershipId);
                onInviteResult(result);
                onDone({
                  ok: result.ok,
                  message: result.message,
                  partial: result.invite?.inviteStatus === "FAILED",
                });
              });
            })();
          })
        : null}
      {row.membershipId && row.portalLoginStatus === "ACTIVE"
        ? item("Send Password Reset", () => {
            const membershipId = row.membershipId;
            if (!membershipId) return;
            void (async () => {
              const accepted = await ask("UPDATE", {
                title: "Send a password reset?",
                message: "Are you sure you want to update this information?",
                confirmLabel: "Update",
              });
              if (!accepted) return;
              startTransition(async () => {
                const result = await resetVendorUserAccessAction(membershipId);
                onDone(result);
              });
            })();
          })
        : null}
      {row.membershipId && row.portalLoginStatus === "ACTIVE"
        ? item("Suspend Login", () =>
            onConfirm({ kind: "suspend-login", membershipId: row.membershipId! }),
          )
        : null}
      {row.membershipId && row.portalLoginStatus === "SUSPENDED"
        ? item("Reactivate Login", () =>
            onConfirm({ kind: "reactivate-login", membershipId: row.membershipId! }),
          )
        : null}
      {row.membershipId
        ? item(
            "Delete Account",
            () =>
              onConfirm({
                kind: "delete-account",
                membershipId: row.membershipId!,
                email: row.loginEmail ?? row.contact_email ?? "",
              }),
            true,
          )
        : null}
      {row.status !== "INACTIVE"
        ? item(
            "Deactivate Vendor",
            () => onConfirm({ kind: "deactivate-vendor", vendorId: row.id, name: row.name }),
            true,
          )
        : null}
    </div>
  );
}
