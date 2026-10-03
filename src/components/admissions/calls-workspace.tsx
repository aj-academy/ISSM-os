"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsFilterBar,
  AdmissionsPageHeader,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
} from "@/components/admissions/ui";
import {
  ADMISSION_LEAD_CALL_OUTCOME_LABELS,
  ADMISSION_LEAD_CALL_OUTCOMES,
  admissionLeadDisplayName,
  type AdmissionLeadCall,
  type AdmissionLeadCallOutcome,
} from "@/types/admissions";

const BASE = "/admissions/calls";

function formatDateTime(value: string | null) {
  if (!value) return "—";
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

type StaffOption = { id: string; full_name: string; email: string };

export function AdmissionsCallsWorkspace({
  calls,
  filters,
  staffOptions,
  canManageLeadOps,
  configured,
  loadError,
  roleLabel,
}: {
  calls: AdmissionLeadCall[];
  filters: {
    scope: "MY" | "TEAM";
    counsellorId: string;
    status: string;
  };
  staffOptions: StaffOption[];
  canManageLeadOps: boolean;
  configured: boolean;
  loadError?: string;
  roleLabel: string;
}) {
  const router = useRouter();

  function hrefFor(next: Partial<typeof filters>) {
    const merged = { ...filters, ...next };
    const params = new URLSearchParams();
    if (merged.scope && merged.scope !== "MY") params.set("scope", merged.scope);
    if (merged.counsellorId) params.set("counsellorId", merged.counsellorId);
    if (merged.status && merged.status !== "ALL") params.set("status", merged.status);
    const qs = params.toString();
    return qs ? `${BASE}?${qs}` : BASE;
  }

  if (!configured) {
    return (
      <AdmissionsEmptyState
        title="Database is not configured"
        description="Connect Supabase before reviewing call activity."
      />
    );
  }

  if (loadError) {
    return <AdmissionsEmptyState title="Unable to load calls" description={loadError} />;
  }

  return (
    <div className="space-y-4">
      <AdmissionsPageHeader
        title="Calls / Activities"
        description={`Logged call outcomes · ${roleLabel}`}
        actions={
          <Button asChild size="sm" variant="outline">
            <Link href="/admissions/leads">Lead Command Desk</Link>
          </Button>
        }
      />

      <AdmissionsFilterBar>
        <Button
          asChild
          size="sm"
          variant={filters.scope === "MY" ? "default" : "outline"}
        >
          <Link href={hrefFor({ scope: "MY" })}>My calls</Link>
        </Button>
        {canManageLeadOps ? (
          <Button
            asChild
            size="sm"
            variant={filters.scope === "TEAM" ? "default" : "outline"}
          >
            <Link href={hrefFor({ scope: "TEAM" })}>Team calls</Link>
          </Button>
        ) : null}
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const formData = new FormData(event.currentTarget);
            router.push(
              hrefFor({
                counsellorId: String(formData.get("counsellorId") ?? ""),
                status: String(formData.get("status") ?? "ALL"),
              }),
            );
          }}
        >
          {canManageLeadOps ? (
            <div className="space-y-1">
              <label htmlFor="counsellorId" className="text-[10px] font-semibold uppercase">
                Counsellor
              </label>
              <select
                id="counsellorId"
                name="counsellorId"
                defaultValue={filters.counsellorId}
                className="h-8 rounded border border-[var(--issm-line)] bg-white px-2 text-xs"
              >
                <option value="">All</option>
                {staffOptions.map((staff) => (
                  <option key={staff.id} value={staff.id}>
                    {staff.full_name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <div className="space-y-1">
            <label htmlFor="status" className="text-[10px] font-semibold uppercase">
              Outcome
            </label>
            <select
              id="status"
              name="status"
              defaultValue={filters.status}
              className="h-8 rounded border border-[var(--issm-line)] bg-white px-2 text-xs"
            >
              <option value="ALL">All</option>
              {ADMISSION_LEAD_CALL_OUTCOMES.map((outcome) => (
                <option key={outcome} value={outcome}>
                  {ADMISSION_LEAD_CALL_OUTCOME_LABELS[outcome]}
                </option>
              ))}
            </select>
          </div>
          <Button type="submit" size="sm">
            Apply
          </Button>
        </form>
      </AdmissionsFilterBar>

      <AdmissionsSectionCard
        title="Call log"
        description={`${calls.length} recent call${calls.length === 1 ? "" : "s"}`}
      >
        {calls.length === 0 ? (
          <AdmissionsEmptyState
            title="No calls logged yet"
            description="Calls recorded from Lead Desk will appear here."
            action={
              <Button asChild size="sm" variant="outline">
                <Link href="/admissions/leads">Open Lead Desk</Link>
              </Button>
            }
          />
        ) : (
          <AdmissionsDataTable>
            <thead className="border-b border-[var(--issm-line)] text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">
              <tr>
                <th className="px-2 py-2 font-semibold">Lead</th>
                <th className="px-2 py-2 font-semibold">Counsellor</th>
                <th className="px-2 py-2 font-semibold">When</th>
                <th className="px-2 py-2 font-semibold">Outcome</th>
                <th className="hidden px-2 py-2 font-semibold md:table-cell">Duration</th>
                <th className="hidden px-2 py-2 font-semibold lg:table-cell">Notes</th>
                <th className="px-2 py-2 font-semibold">Action</th>
              </tr>
            </thead>
            <tbody>
              {calls.map((call) => {
                const leadName =
                  call.lead_first_name || call.lead_last_name
                    ? admissionLeadDisplayName({
                        first_name: call.lead_first_name ?? "",
                        middle_name: call.lead_middle_name ?? null,
                        last_name: call.lead_last_name ?? "",
                      })
                    : call.lead_number ?? "Lead";
                return (
                  <tr key={call.id} className="border-b border-[var(--issm-line)]">
                    <td className="px-2 py-2">
                      <Link
                        href={`/admissions/leads/${call.lead_id}`}
                        className="font-semibold text-[var(--issm-ink)] no-underline hover:underline"
                      >
                        {call.lead_number ? `${call.lead_number} · ` : ""}
                        {leadName}
                      </Link>
                    </td>
                    <td className="px-2 py-2 text-[11px]">{call.staff_name ?? "—"}</td>
                    <td className="px-2 py-2 whitespace-nowrap text-[11px]">
                      {formatDateTime(call.called_at)}
                    </td>
                    <td className="px-2 py-2">
                      <AdmissionsStatusBadge
                        label={
                          ADMISSION_LEAD_CALL_OUTCOME_LABELS[
                            call.outcome as AdmissionLeadCallOutcome
                          ]
                        }
                        tone={
                          call.outcome === "CONNECTED"
                            ? "success"
                            : call.outcome === "NO_ANSWER" || call.outcome === "BUSY"
                              ? "warning"
                              : "info"
                        }
                      />
                    </td>
                    <td className="hidden px-2 py-2 text-[11px] md:table-cell">
                      {call.duration_seconds != null ? `${call.duration_seconds}s` : "—"}
                    </td>
                    <td className="hidden max-w-[14rem] truncate px-2 py-2 text-[11px] lg:table-cell">
                      {call.remarks ?? "—"}
                    </td>
                    <td className="px-2 py-2">
                      <Button asChild size="sm" variant="outline">
                        <Link href={`/admissions/leads/${call.lead_id}#lead-calls`}>
                          Log again
                        </Link>
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </AdmissionsDataTable>
        )}
      </AdmissionsSectionCard>
    </div>
  );
}
