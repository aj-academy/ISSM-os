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
  ADMISSION_OFFER_STATUSES,
  ADMISSION_OFFER_STATUS_LABELS,
  type AdmissionOffer,
  type AdmissionOfferStatus,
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

export function OffersWorkspace({
  offers,
  status,
  search,
  expiringSoon,
  configured,
  loadError,
  roleLabel,
}: {
  offers: AdmissionOffer[];
  status?: AdmissionOfferStatus;
  search?: string;
  expiringSoon: boolean;
  configured: boolean;
  loadError?: string;
  roleLabel: string;
}) {
  const router = useRouter();

  const setFilters = (next: {
    status?: string;
    search?: string;
    expiringSoon?: boolean;
  }) => {
    const url = new URL(window.location.href);
    if (next.status) url.searchParams.set("status", next.status);
    else url.searchParams.delete("status");
    if (next.search) url.searchParams.set("search", next.search);
    else url.searchParams.delete("search");
    if (next.expiringSoon) url.searchParams.set("expiringSoon", "true");
    else url.searchParams.delete("expiringSoon");
    router.push(`${url.pathname}?${url.searchParams.toString()}`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[var(--issm-muted)]">{roleLabel}</p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant={!status && !expiringSoon ? "default" : "outline"}
            onClick={() => setFilters({ search })}
          >
            All
          </Button>
          {ADMISSION_OFFER_STATUSES.map((value) => (
            <Button
              key={value}
              type="button"
              variant={status === value ? "default" : "outline"}
              onClick={() => setFilters({ status: value, search })}
            >
              {ADMISSION_OFFER_STATUS_LABELS[value]}
            </Button>
          ))}
          <Button
            type="button"
            variant={expiringSoon ? "default" : "outline"}
            onClick={() =>
              setFilters({
                status: status,
                search,
                expiringSoon: !expiringSoon,
              })
            }
          >
            Expiring soon
          </Button>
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
            expiringSoon,
          });
        }}
      >
        <input
          name="search"
          defaultValue={search ?? ""}
          placeholder="Search offer, applicant, application"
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
          <CardTitle>Offers</CardTitle>
          <CardDescription>
            {expiringSoon
              ? "Issued offers expiring within 7 days."
              : status
                ? `${ADMISSION_OFFER_STATUS_LABELS[status]} offers.`
                : "All admission offers for this institution."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="divide-y divide-[var(--issm-border)] border border-[var(--issm-border)]">
            {offers.map((offer) => (
              <li
                key={offer.id}
                className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm"
              >
                <div>
                  <p className="font-semibold">
                    {offer.applicant_name || offer.snapshot_applicant_name || "Applicant"}{" "}
                    <span className="font-mono text-xs text-[var(--issm-muted)]">
                      {offer.offer_number}
                    </span>
                  </p>
                  <p className="text-xs uppercase tracking-wide text-[var(--issm-muted)]">
                    {ADMISSION_OFFER_STATUS_LABELS[offer.status]} ·{" "}
                    {offer.application_number ||
                      offer.snapshot_application_number ||
                      "Application"}{" "}
                    · Valid until {formatDateTime(offer.valid_until)}
                  </p>
                </div>
                <Button asChild variant="outline">
                  <Link href={`/admissions/offers/${offer.id}`}>Open</Link>
                </Button>
              </li>
            ))}
            {offers.length === 0 ? (
              <li className="p-4 text-sm text-[var(--issm-muted)]">
                No offers match this filter.
              </li>
            ) : null}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
