"use client";

import { useActionState, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MoreHorizontal, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AdmissionsDrawer,
  AdmissionsEmptyState,
  AdmissionsStatusBadge,
} from "@/components/admissions/ui";
import {
  setStaffCommunicationOverrideAction,
  type StaffCommunicationGrantActionResult,
} from "@/server/actions/admissions-communication-grants";
import {
  capabilityFlag,
  STAFF_COMMUNICATION_CAPABILITY_LABELS,
  type StudentCommunicationCapabilities,
  type StudentCommunicationCapability,
} from "@/lib/admissions/student-communication-permissions";
import { cn } from "@/lib/utils";

type StaffCommunicationPermissionRow = {
  userId: string;
  fullName: string;
  email?: string;
  roleLabel: string;
  campusName: string;
  status: string;
  active: boolean;
  roleDefaults: StudentCommunicationCapabilities;
  overrides: { capability: StudentCommunicationCapability; allowed: boolean }[];
  effective: StudentCommunicationCapabilities;
};

const EMAIL_CAPS: StudentCommunicationCapability[] = [
  "view_history",
  "send_individual",
  "use_templates",
  "write_custom",
  "schedule",
  "cancel_scheduled",
];

const OTHER_CAPS: StudentCommunicationCapability[] = [
  "send_selected_group",
  "run_bulk",
  "manage_templates",
];

function flagState(row: StaffCommunicationPermissionRow, capability: StudentCommunicationCapability) {
  const flag = capabilityFlag(capability);
  const override = row.overrides.find((item) => item.capability === capability);
  return {
    roleDefault: row.roleDefaults[flag] === true,
    override: override ? override.allowed : null,
    effective: row.effective[flag] === true,
  };
}

function summaryChips(row: StaffCommunicationPermissionRow) {
  const send = flagState(row, "send_individual").effective;
  const schedule = flagState(row, "schedule").effective;
  const custom = flagState(row, "write_custom").effective;
  return [
    send ? "Send" : null,
    schedule ? "Schedule" : null,
    custom ? "Custom" : null,
  ].filter(Boolean) as string[];
}

function StaffMoreMenu({
  row,
  search,
  onManage,
}: {
  row: StaffCommunicationPermissionRow;
  search: string;
  onManage: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; right: number } | null>(null);
  const [mobile, setMobile] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    function sync() {
      setMobile(window.matchMedia("(max-width: 639px)").matches);
    }
    sync();
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
  }, []);

  useEffect(() => {
    if (!open) return;

    function place() {
      const rect = buttonRef.current?.getBoundingClientRect();
      if (!rect) return;
      const menuHeight = menuRef.current?.offsetHeight ?? 160;
      const spaceBelow = window.innerHeight - rect.bottom;
      const top =
        spaceBelow < menuHeight + 8 ? Math.max(8, rect.top - menuHeight - 4) : rect.bottom + 4;
      setCoords({ top, right: Math.max(8, window.innerWidth - rect.right) });
    }

    function onPointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (buttonRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    }

    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const teamHref = `/admissions/team?search=${encodeURIComponent(row.email || row.fullName)}`;

  const menuBody = (
    <div
      ref={menuRef}
      id={menuId}
      role="menu"
      className={cn(
        "z-[90] border border-[var(--issm-line)] bg-[var(--issm-surface)] shadow-lg",
        mobile
          ? "fixed inset-x-0 bottom-0 rounded-t-2xl pb-[env(safe-area-inset-bottom)] pt-2"
          : "fixed min-w-[14rem] rounded-lg py-1",
      )}
      style={mobile ? undefined : coords ? { top: coords.top, right: coords.right } : undefined}
    >
      {mobile ? (
        <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-[var(--issm-line)]" aria-hidden />
      ) : null}
      <button
        type="button"
        role="menuitem"
        className="block w-full px-4 py-3 text-left text-sm font-medium text-[var(--issm-ink)] hover:bg-[var(--issm-bg)]"
        onClick={() => {
          setOpen(false);
          onManage();
        }}
      >
        Manage Communication Permissions
      </button>
      <Link
        href={teamHref}
        role="menuitem"
        className="block w-full px-4 py-3 text-left text-sm text-[var(--issm-ink)] no-underline hover:bg-[var(--issm-bg)]"
        onClick={() => setOpen(false)}
      >
        View Application Access
      </Link>
      <a
        href={`?search=${encodeURIComponent(search)}&staff=${encodeURIComponent(row.userId)}`}
        role="menuitem"
        className="block w-full px-4 py-3 text-left text-sm text-[var(--issm-ink)] no-underline hover:bg-[var(--issm-bg)]"
        onClick={() => setOpen(false)}
      >
        Open staff permissions link
      </a>
      {mobile ? (
        <button
          type="button"
          className="block w-full border-t border-[var(--issm-line)] px-4 py-3 text-left text-sm text-[var(--issm-muted)]"
          onClick={() => setOpen(false)}
        >
          Cancel
        </button>
      ) : null}
    </div>
  );

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg border border-[var(--issm-line)] text-[var(--issm-navy)] hover:bg-[var(--issm-bg)]"
        aria-label={`More actions for ${row.fullName}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden />
      </button>
      {open && typeof document !== "undefined"
        ? createPortal(
            <>
              {mobile ? (
                <button
                  type="button"
                  className="fixed inset-0 z-[85] bg-[var(--issm-ink)]/35"
                  aria-label="Close menu"
                  onClick={() => setOpen(false)}
                />
              ) : null}
              {menuBody}
            </>,
            document.body,
          )
        : null}
    </>
  );
}

function PermissionChangeForm({
  row,
  capability,
  onDone,
}: {
  row: StaffCommunicationPermissionRow;
  capability: StudentCommunicationCapability;
  onDone?: () => void;
}) {
  const state = flagState(row, capability);
  const nextAllowed = !state.effective;
  const [result, action, pending] = useActionState(
    async (prev: StaffCommunicationGrantActionResult | null, formData: FormData) => {
      const next = await setStaffCommunicationOverrideAction(prev, formData);
      if (next.ok) onDone?.();
      return next;
    },
    null,
  );

  return (
    <form action={action} className="space-y-2 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)] p-3">
      <input type="hidden" name="staffUserId" value={row.userId} />
      <input type="hidden" name="capability" value={capability} />
      <input type="hidden" name="allowed" value={nextAllowed ? "true" : "false"} />
      <p className="m-0 text-sm font-semibold text-[var(--issm-ink)]">
        Change {STAFF_COMMUNICATION_CAPABILITY_LABELS[capability]} to{" "}
        {nextAllowed ? "Allowed" : "Denied"}
      </p>
      <p className="m-0 text-xs text-[var(--issm-muted)]">
        Current effective: {state.effective ? "Allowed" : "Denied"} · Role default:{" "}
        {state.roleDefault ? "Allowed" : "Denied"}
        {state.override === null
          ? " · No override"
          : ` · Override: ${state.override ? "Allowed" : "Denied"}`}
      </p>
      <label className="flex min-h-[44px] items-center gap-2 text-sm text-[var(--issm-ink)]">
        <input type="checkbox" name="confirm" value="yes" required className="size-4" />
        I confirm this permission change.
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending} className="min-h-11">
          {pending ? "Saving…" : nextAllowed ? "Enable" : "Disable"}
        </Button>
        <Button type="button" variant="outline" className="min-h-11" disabled={pending} onClick={onDone}>
          Cancel
        </Button>
      </div>
      {result ? (
        <p
          className={cn("m-0 text-sm", result.ok ? "text-[var(--issm-green)]" : "text-[var(--issm-danger)]")}
          role={result.ok ? "status" : "alert"}
        >
          {result.message}
        </p>
      ) : null}
    </form>
  );
}

function PermissionRow({
  row,
  capability,
  restricted,
}: {
  row: StaffCommunicationPermissionRow;
  capability: StudentCommunicationCapability;
  restricted?: boolean;
}) {
  const state = flagState(row, capability);
  const [editing, setEditing] = useState(false);
  const router = useRouter();

  return (
    <div className="space-y-2 border-b border-[var(--issm-line)] py-3 last:border-b-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="m-0 text-sm font-semibold text-[var(--issm-ink)]">
            {STAFF_COMMUNICATION_CAPABILITY_LABELS[capability]}
          </p>
          <p className="m-0 text-xs text-[var(--issm-muted)]">
            Effective:{" "}
            <span className={state.effective ? "text-[var(--issm-green)]" : "text-[var(--issm-danger)]"}>
              {state.effective ? "Allowed" : "Denied"}
            </span>
            {" · "}
            Source:{" "}
            {state.override === null
              ? "Role default"
              : `Explicit override (${state.override ? "Allow" : "Deny"})`}
          </p>
          {restricted ? (
            <p className="m-0 text-xs text-[var(--issm-muted)]">
              Restricted capability beyond single approved template to one student.
            </p>
          ) : null}
        </div>
        {!editing ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="shrink-0"
            onClick={() => setEditing(true)}
          >
            Change
          </Button>
        ) : null}
      </div>
      {editing ? (
        <PermissionChangeForm
          row={row}
          capability={capability}
          onDone={() => {
            setEditing(false);
            router.refresh();
          }}
        />
      ) : null}
    </div>
  );
}

export function StaffCommunicationPermissionsPanel({
  rows,
  history,
  search,
  selectedUserId,
}: {
  rows: StaffCommunicationPermissionRow[];
  history: { id: string; createdAt: string; summary: string }[];
  search: string;
  selectedUserId: string;
}) {
  const router = useRouter();
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "INACTIVE">("ALL");
  // URL `staff` param is the source of truth for the open drawer (avoids setState-in-effect).
  const activeUserId = selectedUserId || null;

  const roleOptions = useMemo(() => {
    const labels = Array.from(new Set(rows.map((row) => row.roleLabel))).sort();
    return labels;
  }, [rows]);

  const filtered = useMemo(() => {
    return rows.filter((row) => {
      if (roleFilter !== "ALL" && row.roleLabel !== roleFilter) return false;
      if (statusFilter === "ACTIVE" && !row.active) return false;
      if (statusFilter === "INACTIVE" && row.active) return false;
      return true;
    });
  }, [rows, roleFilter, statusFilter]);

  const selected = filtered.find((row) => row.userId === activeUserId)
    ?? rows.find((row) => row.userId === activeUserId)
    ?? null;

  function hrefFor(next: { search?: string; staff?: string | null }) {
    const params = new URLSearchParams();
    const q = next.search ?? search;
    if (q) params.set("search", q);
    if (next.staff) params.set("staff", next.staff);
    const query = params.toString();
    return query
      ? `/admissions/settings/communication-permissions?${query}`
      : "/admissions/settings/communication-permissions";
  }

  function openManage(userId: string) {
    router.replace(hrefFor({ staff: userId }));
  }

  function closeDrawer() {
    router.replace(hrefFor({ staff: null }));
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5 px-4 pb-24 pt-4 sm:pb-8 sm:pt-6">
      <header className="space-y-1">
        <h1 className="m-0 text-xl font-bold tracking-tight text-[var(--issm-ink)] sm:text-2xl">
          Staff Access
        </h1>
        <p className="m-0 text-sm text-[var(--issm-muted)]">
          {filtered.length} staff · Communication permissions for this institution
        </p>
      </header>

      <form method="get" className="space-y-3" role="search">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--issm-muted)]"
            aria-hidden
          />
          <Input
            id="staff-search"
            name="search"
            defaultValue={search}
            placeholder="Search name or email"
            className="min-h-11 pl-9"
            aria-label="Search staff"
          />
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="space-y-1 text-xs font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
            Role
            <select
              className="flex min-h-11 w-full rounded-md border border-input bg-background px-3 text-sm font-normal normal-case tracking-normal text-[var(--issm-ink)]"
              value={roleFilter}
              onChange={(event) => setRoleFilter(event.target.value)}
            >
              <option value="ALL">All roles</option>
              {roleOptions.map((role) => (
                <option key={role} value={role}>
                  {role}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
            Status
            <select
              className="flex min-h-11 w-full rounded-md border border-input bg-background px-3 text-sm font-normal normal-case tracking-normal text-[var(--issm-ink)]"
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(event.target.value as "ALL" | "ACTIVE" | "INACTIVE")
              }
            >
              <option value="ALL">All statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
            </select>
          </label>
        </div>
        <p className="m-0 text-xs text-[var(--issm-muted)]">Press Enter to search.</p>
      </form>

      {filtered.length === 0 ? (
        <AdmissionsEmptyState
          title="No staff match"
          description="Try another search or clear role/status filters."
        />
      ) : (
        <ul className="m-0 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2">
          {filtered.map((row) => {
            const chips = summaryChips(row);
            return (
              <li
                key={row.userId}
                className="rounded-xl border border-[var(--issm-line)] bg-[var(--issm-surface)] p-3 shadow-[var(--issm-shadow-soft)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    className="min-w-0 flex-1 rounded-md text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--issm-brand)]"
                    onClick={() => openManage(row.userId)}
                  >
                    <p className="m-0 break-words text-sm font-bold text-[var(--issm-ink)]">
                      {row.fullName}
                    </p>
                    <p className="m-0 mt-1 text-xs text-[var(--issm-muted)]">
                      {row.roleLabel}
                      {row.campusName ? ` · ${row.campusName}` : ""}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <AdmissionsStatusBadge label={row.active ? "Active" : row.status || "Inactive"} />
                      {chips.length > 0 ? (
                        chips.map((chip) => (
                          <span
                            key={chip}
                            className="rounded-full bg-[var(--issm-surface-muted)] px-2 py-0.5 text-[11px] font-medium text-[var(--issm-navy)]"
                          >
                            {chip}
                          </span>
                        ))
                      ) : (
                        <span className="text-[11px] text-[var(--issm-muted)]">No send access</span>
                      )}
                    </div>
                  </button>
                  <StaffMoreMenu
                    row={row}
                    search={search}
                    onManage={() => openManage(row.userId)}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <AdmissionsDrawer
        open={selected !== null}
        onClose={closeDrawer}
        onBack={closeDrawer}
        title={selected?.fullName ?? "Permissions"}
        description={
          selected
            ? `${selected.roleLabel} · ${selected.campusName} · ${
                selected.active ? "Active" : selected.status
              }`
            : undefined
        }
        wide
        backLabel="Back to staff list"
      >
        {selected ? (
          <div className="space-y-5 pb-8">
            <p className="m-0 text-xs text-[var(--issm-muted)]">
              Explicit overrides replace the role default for that capability only. Counsellors
              cannot change these grants, including their own.
            </p>

            <section aria-labelledby="email-caps-title">
              <h3
                id="email-caps-title"
                className="m-0 text-xs font-semibold uppercase tracking-wide text-[var(--issm-muted)]"
              >
                Email
              </h3>
              <div>
                {EMAIL_CAPS.map((capability) => (
                  <PermissionRow
                    key={capability}
                    row={selected}
                    capability={capability}
                    restricted={capability === "write_custom"}
                  />
                ))}
              </div>
            </section>

            <section aria-labelledby="other-caps-title">
              <h3
                id="other-caps-title"
                className="m-0 text-xs font-semibold uppercase tracking-wide text-[var(--issm-muted)]"
              >
                Other communications
              </h3>
              <div>
                {OTHER_CAPS.map((capability) => (
                  <PermissionRow
                    key={capability}
                    row={selected}
                    capability={capability}
                    restricted
                  />
                ))}
              </div>
            </section>

            <p className="m-0 text-xs text-[var(--issm-muted)]">
              Manage grants stays on the Admissions Admin / Lead Ops role and cannot be toggled
              per staff.
            </p>
          </div>
        ) : null}
      </AdmissionsDrawer>

      <section aria-labelledby="grant-history-title" className="space-y-2">
        <h2 id="grant-history-title" className="m-0 text-base font-bold text-[var(--issm-ink)]">
          Recent changes
        </h2>
        {history.length === 0 ? (
          <p className="m-0 text-sm text-[var(--issm-muted)]">
            No communication grant changes are recorded yet.
          </p>
        ) : (
          <ul className="m-0 space-y-2 p-0">
            {history.map((item) => (
              <li key={item.id} className="list-none text-sm text-[var(--issm-ink)]">
                <time dateTime={item.createdAt}>
                  {item.createdAt ? new Date(item.createdAt).toLocaleString() : ""}
                </time>
                {" · "}
                {item.summary}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
