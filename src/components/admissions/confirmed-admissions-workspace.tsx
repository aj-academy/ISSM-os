"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  ADMISSION_CONFIRMATION_STATUS_LABELS,
  type AdmissionConfirmationListItem,
  type AdmissionConfirmationStatus,
} from "@/types/admissions";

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

export function ConfirmedAdmissionsWorkspace({
  items,
  status,
  search,
  configured,
  loadError,
  roleLabel,
}: {
  items: AdmissionConfirmationListItem[];
  status?: FilterStatus;
  search?: string;
  configured: boolean;
  loadError?: string;
  roleLabel: string;
}) {
  const router = useRouter();

  const setFilters = (next: { status?: string; search?: string }) => {
    const url = new URL(window.location.href);
    if (next.status) url.searchParams.set("status", next.status);
    else url.searchParams.delete("status");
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[var(--issm-muted)]">{roleLabel}</p>
        <div className="flex flex-wrap gap-2">
          {filters.map((filter) => (
            <Button
              key={filter.label}
              type="button"
              variant={status === filter.value ? "default" : "outline"}
              onClick={() => setFilters({ status: filter.value, search })}
            >
              {filter.label}
            </Button>
          ))}
        </div>
      </div>

      <form
        className="flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          setFilters({
            status,
            search: String(form.get("search") ?? "").trim() || undefined,
          });
        }}
      >
        <input
          name="search"
          defaultValue={search ?? ""}
          placeholder="Search admission number, applicant, application"
          className="h-10 min-w-[16rem] flex-1 rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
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

      <Card>
        <CardHeader>
          <CardTitle>Confirmed admissions</CardTitle>
          <CardDescription>
            {status === "READY"
              ? "Applications with accepted offers ready for confirmation."
              : status
                ? `${ADMISSION_CONFIRMATION_STATUS_LABELS[status]} admission confirmations.`
                : "Admission confirmations for this institution."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="divide-y divide-[var(--issm-border)] border border-[var(--issm-border)]">
            {items.map((item) => {
              const ready = !!item.ready_application;
              const href = ready
                ? `/admissions/applications/${item.application_id}`
                : `/admissions/confirmed/${item.id}`;
              return (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm"
                >
                  <div>
                    <p className="font-semibold">
                      {item.applicant_name || item.snapshot_applicant_name || "Applicant"}{" "}
                      <span className="font-mono text-xs text-[var(--issm-muted)]">
                        {ready
                          ? item.snapshot_offer_number || "Ready"
                          : item.admission_number}
                      </span>
                    </p>
                    <p className="text-xs uppercase tracking-wide text-[var(--issm-muted)]">
                      {ready
                        ? "Ready to confirm"
                        : ADMISSION_CONFIRMATION_STATUS_LABELS[item.status]}{" "}
                      ·{" "}
                      {item.application_number ||
                        item.snapshot_application_number ||
                        "Application"}{" "}
                      · {item.programme_name || item.snapshot_programme_name || "Programme"}
                      {!ready ? ` · ${formatDateTime(item.confirmed_at)}` : ""}
                    </p>
                  </div>
                  <Button asChild variant="outline">
                    <Link href={href}>{ready ? "Open application" : "Open"}</Link>
                  </Button>
                </li>
              );
            })}
            {items.length === 0 ? (
              <li className="p-4 text-sm text-[var(--issm-muted)]">
                No confirmed admissions match this filter.
              </li>
            ) : null}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
