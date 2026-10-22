"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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

type StaffCommunicationPermissionRow = {
  userId: string;
  fullName: string;
  roleLabel: string;
  campusName: string;
  status: string;
  active: boolean;
  roleDefaults: StudentCommunicationCapabilities;
  overrides: { capability: StudentCommunicationCapability; allowed: boolean }[];
  effective: StudentCommunicationCapabilities;
};

const PRIMARY: StudentCommunicationCapability[] = [
  "view_history",
  "send_individual",
  "use_templates",
  "schedule",
  "cancel_scheduled",
];

const RESTRICTED: StudentCommunicationCapability[] = [
  "write_custom",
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

function GrantToggle({
  row,
  capability,
  restricted,
}: {
  row: StaffCommunicationPermissionRow;
  capability: StudentCommunicationCapability;
  restricted?: boolean;
}) {
  const state = flagState(row, capability);
  const nextAllowed = !state.effective;
  const [result, action, pending] = useActionState(
    async (prev: StaffCommunicationGrantActionResult | null, formData: FormData) =>
      setStaffCommunicationOverrideAction(prev, formData),
    null,
  );
  return (
    <form action={action} className="space-y-2 rounded-lg border border-border p-3">
      <input type="hidden" name="staffUserId" value={row.userId} />
      <input type="hidden" name="capability" value={capability} />
      <input type="hidden" name="allowed" value={nextAllowed ? "true" : "false"} />
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold">{STAFF_COMMUNICATION_CAPABILITY_LABELS[capability]}</p>
          <p className="text-xs text-muted-foreground">
            Role default: {state.roleDefault ? "Allow" : "Deny"}
            {" · "}
            Override: {state.override === null ? "None" : state.override ? "Allow" : "Deny"}
            {" · "}
            Effective: {state.effective ? "Allow" : "Deny"}
          </p>
          {restricted ? (
            <p className="mt-1 text-xs text-muted-foreground">
              Restricted. This goes beyond a single approved template to one assigned student.
            </p>
          ) : null}
        </div>
        <Button type="submit" variant={nextAllowed ? "default" : "outline"} disabled={pending} className="min-h-11">
          {pending ? "Saving…" : nextAllowed ? "Enable" : "Disable"}
        </Button>
      </div>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" name="confirm" value="yes" required className="size-4" />
        I confirm this permission change.
      </label>
      {result ? (
        <p className={result.ok ? "text-sm" : "text-sm text-destructive"} role={result.ok ? "status" : "alert"}>
          {result.message}
        </p>
      ) : null}
    </form>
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
  const selected = rows.find((row) => row.userId === selectedUserId) ?? null;
  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-6">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold">Staff communication permissions</h1>
        <p className="text-sm text-muted-foreground">
          Institution staff only. An explicit override replaces the role default. Counsellors cannot
          change these grants, including their own.
        </p>
      </header>

      <form method="get" className="flex flex-col gap-3 sm:flex-row sm:items-end" role="search">
        <div className="flex-1 space-y-1">
          <label htmlFor="staff-search" className="text-sm font-medium">
            Search staff
          </label>
          <Input id="staff-search" name="search" defaultValue={search} placeholder="Name or email" />
        </div>
        <Button type="submit" className="min-h-11">
          Search
        </Button>
      </form>

      <ul className="space-y-2">
        {rows.length === 0 ? <li className="text-sm text-muted-foreground">No staff match this search.</li> : null}
        {rows.map((row) => {
          const send = flagState(row, "send_individual").effective;
          const schedule = flagState(row, "schedule").effective;
          return (
            <li key={row.userId} className="rounded-lg border border-border p-3">
              <a
                href={`?search=${encodeURIComponent(search)}&staff=${encodeURIComponent(row.userId)}`}
                className="block min-h-11 rounded-md focus-visible:outline focus-visible:outline-2"
              >
                <span className="font-medium">{row.fullName}</span>
                <span className="mt-1 block text-xs text-muted-foreground">
                  {row.roleLabel} · {row.campusName} · {row.active ? "Active" : row.status}
                  {" · "}
                  Effective send {send ? "on" : "off"}, schedule {schedule ? "on" : "off"}
                </span>
              </a>
            </li>
          );
        })}
      </ul>

      {selected ? (
        <section className="space-y-4" aria-labelledby="grant-editor-title">
          <h2 id="grant-editor-title" className="text-lg font-semibold">
            {selected.fullName}
          </h2>
          <p className="text-sm text-muted-foreground">
            {selected.roleLabel} · {selected.campusName} · {selected.active ? "Active" : selected.status}
          </p>
          <div className="space-y-3">
            {PRIMARY.map((capability) => (
              <GrantToggle key={capability} row={selected} capability={capability} />
            ))}
          </div>
          <h3 className="text-base font-semibold">Restricted capabilities</h3>
          <div className="space-y-3">
            {RESTRICTED.map((capability) => (
              <GrantToggle key={capability} row={selected} capability={capability} restricted />
            ))}
          </div>
          <p className="text-sm text-muted-foreground">
            Manage grants stays on the Admissions Admin role. It is not a per-staff toggle, so a
            counsellor cannot be given permission to edit these settings.
          </p>
        </section>
      ) : (
        <p className="text-sm text-muted-foreground">Select a staff member to review effective permissions.</p>
      )}

      <section aria-labelledby="grant-history-title" className="space-y-2">
        <h2 id="grant-history-title" className="text-lg font-semibold">
          Recent permission changes
        </h2>
        {history.length === 0 ? (
          <p className="text-sm text-muted-foreground">No communication grant changes are recorded yet.</p>
        ) : (
          <ul className="space-y-2">
            {history.map((item) => (
              <li key={item.id} className="text-sm">
                <time dateTime={item.createdAt}>{item.createdAt ? new Date(item.createdAt).toLocaleString() : ""}</time>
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
