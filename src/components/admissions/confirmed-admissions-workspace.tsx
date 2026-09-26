"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
} from "@/components/ui/card";
import {
  ADMISSION_CONFIRMATION_STATUS_LABELS,
  ADMISSION_STUDENT_HANDOVER_STATUS_LABELS,
  type AdmissionConfirmationListItem,
  type AdmissionConfirmationStatus,
  type AdmissionStudentHandoverStatus,
} from "@/types/admissions";
import {
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsFilterBar,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
  toneForConfirmationStatus,
  toneForHandoverStatus,
} from "@/components/admissions/ui";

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

type FilterStatus = AdmissionConfirmationStatus | "READY" | undefined;
type HandoverFilter = AdmissionStudentHandoverStatus | "NONE" | undefined;

export function ConfirmedAdmissionsWorkspace({
  items,
  status,
  handoverStatus,
  search,
  configured,
  loadError,
  roleLabel,
}: {
  items: AdmissionConfirmationListItem[];
  status?: FilterStatus;
  handoverStatus?: HandoverFilter;
  search?: string;
  configured: boolean;
  loadError?: string;
  roleLabel: string;
}) {
  const router = useRouter();

  const setFilters = (next: {
    status?: string;
    handoverStatus?: string;
    search?: string;
  }) => {
    const url = new URL(window.location.href);
    if (next.status) url.searchParams.set("status", next.status);
    else url.searchParams.delete("status");
    if (next.handoverStatus) url.searchParams.set("handoverStatus", next.handoverStatus);
    else url.searchParams.delete("handoverStatus");
    if (next.search) url.searchParams.set("search", next.search);
    else url.searchParams.delete("search");
    router.push(`${url.pathname}?${url.searchParams.toString()}`);
  };

  const filters: { value?: FilterStatus; label: string }[] = [
    { value: undefined, label: "All confirmed" },
    { value: "CONFIRMED", label: "Confirmed" },
    { value: "CANCELLED", label: "Cancelled" },
    { value: "READY", label: "Ready to confirm" },
  ];

  const handoverFilters: { value?: HandoverFilter; label: string }[] = [
    { value: undefined, label: "All handovers" },
    { value: "NONE", label: "Not handed over" },
    { value: "PENDING", label: "Handover pending" },
    { value: "COMPLETED", label: "Handover completed" },
    { value: "FAILED", label: "Handover failed" },
    { value: "NEEDS_RETRY", label: "Needs retry" },
    { value: "NEEDS_REVIEW", label: "Needs review" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[var(--issm-muted)]">{roleLabel}</p>
      </div>

      <AdmissionsFilterBar>
        {filters.map((filter) => (
          <Button
            key={filter.label}
            type="button"
            size="sm"
            variant={status === filter.value ? "default" : "outline"}
            onClick={() =>
              setFilters({
                status: filter.value,
                handoverStatus,
                search,
              })
            }
          >
            {filter.label}
          </Button>
        ))}
      </AdmissionsFilterBar>

      <AdmissionsFilterBar>
        {handoverFilters.map((filter) => (
          <Button
            key={filter.label}
            type="button"
            size="sm"
            variant={handoverStatus === filter.value ? "default" : "outline"}
            onClick={() =>
              setFilters({
                status,
                handoverStatus: filter.value,
                search,
              })
            }
          >
            {filter.label}
          </Button>
        ))}
      </AdmissionsFilterBar>

      <form
        className="flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          setFilters({
            status,
            handoverStatus,
            search: String(form.get("search") ?? "").trim() || undefined,
          });
        }}
      >
        <input
          name="search"
          defaultValue={search ?? ""}
          placeholder="Search admission number, applicant, application"
          className="h-10 min-w-[16rem] flex-1 rounded border border-[var(--issm-line)] bg-white px-3 text-sm"
        />
        <Button type="submit" variant="outline">
          Search
        </Button>
      </form>

      {!configured ? (
        <Card>
          <CardContent className="py-6 text-sm text-[var(--issm-muted)]">
            Database is not configured.
          </CardContent>
        </Card>
      ) : null}

      {loadError ? (
        <p className="text-sm text-red-700" role="alert">
          {loadError}
        </p>
      ) : null}

      <AdmissionsSectionCard
        title="Confirmed admissions"
        description={
          (status === "READY"
            ? "Applications with accepted offers ready for confirmation."
            : status
              ? `${ADMISSION_CONFIRMATION_STATUS_LABELS[status]} admission confirmations.`
              : "Admission confirmations for this institution.") +
          (handoverStatus
            ? ` · Handover filter: ${
                handoverStatus === "NONE"
                  ? "Not handed over"
                  : ADMISSION_STUDENT_HANDOVER_STATUS_LABELS[handoverStatus]
              }`
            : "")
        }
      >
        {items.length === 0 ? (
          <AdmissionsEmptyState
            title="No confirmed admissions match this filter"
            description="Try a different filter or confirm a ready application."
          />
        ) : (
          <AdmissionsDataTable>
            <thead className="border-b border-[var(--issm-line)] text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">
              <tr>
                <th className="px-2 py-2 font-semibold">Admission No.</th>
                <th className="px-2 py-2 font-semibold">Student</th>
                <th className="px-2 py-2 font-semibold">Programme</th>
                <th className="px-2 py-2 font-semibold">Confirmed Date</th>
                <th className="px-2 py-2 font-semibold">Handover Status</th>
                <th className="px-2 py-2 font-semibold">Academic Enrollment</th>
                <th className="px-2 py-2 font-semibold">Status</th>
                <th className="px-2 py-2 font-semibold">Action</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const ready = !!item.ready_application;
                const href = ready
                  ? `/admissions/applications/${item.application_id}`
                  : `/admissions/confirmed/${item.id}`;
                return (
                  <tr key={item.id} className="border-b border-[var(--issm-line)]">
                    <td className="px-2 py-3 font-mono text-xs">
                      {ready ? "—" : item.admission_number}
                    </td>
                    <td className="px-2 py-3 font-semibold">
                      {item.applicant_name || item.snapshot_applicant_name || "Applicant"}
                    </td>
                    <td className="px-2 py-3">
                      {item.programme_name || item.snapshot_programme_name || "—"}
                    </td>
                    <td className="px-2 py-3">{ready ? "—" : formatDateTime(item.confirmed_at)}</td>
                    <td className="px-2 py-3">
                      {ready ? (
                        "—"
                      ) : (
                        <AdmissionsStatusBadge
                          label={
                            item.handover_status
                              ? ADMISSION_STUDENT_HANDOVER_STATUS_LABELS[item.handover_status]
                              : "Not started"
                          }
                          tone={toneForHandoverStatus(item.handover_status)}
                        />
                      )}
                    </td>
                    <td className="px-2 py-3">
                      {item.student_profile_id ? (
                        <Link
                          href={`/academics/admin/students/${item.student_profile_id}`}
                          className="font-semibold text-[var(--issm-brand-dark)] hover:underline"
                        >
                          View student
                        </Link>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-2 py-3">
                      {ready ? (
                        <AdmissionsStatusBadge label="Ready to confirm" tone="info" />
                      ) : (
                        <AdmissionsStatusBadge
                          label={ADMISSION_CONFIRMATION_STATUS_LABELS[item.status]}
                          tone={toneForConfirmationStatus(item.status)}
                        />
                      )}
                    </td>
                    <td className="px-2 py-3">
                      <Button asChild size="sm" variant="outline">
                        <Link href={href}>{ready ? "Open application" : "Open"}</Link>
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
