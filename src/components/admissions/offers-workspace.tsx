"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
} from "@/components/ui/card";
import {
  ADMISSION_OFFER_STATUSES,
  ADMISSION_OFFER_STATUS_LABELS,
  type AdmissionOffer,
  type AdmissionOfferStatus,
} from "@/types/admissions";
import {
  OFFER_UNIVERSITY_UNSET,
  offerAwardingUniversityLabel,
} from "@/lib/admissions/offer-list";
import {
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsField,
  AdmissionsFilterBar,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
  admissionsControlClassName,
  toneForOfferStatus,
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

export function OffersWorkspace({
  offers,
  universities,
  status,
  search,
  expiringSoon,
  awardingUniversityId = "",
  configured,
  loadError,
  roleLabel,
}: {
  offers: AdmissionOffer[];
  universities: Array<{ id: string; name: string; code: string }>;
  status?: AdmissionOfferStatus;
  search?: string;
  expiringSoon: boolean;
  awardingUniversityId?: string;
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

  const setUniversity = (value: string) => {
    const url = new URL(window.location.href);
    if (value) url.searchParams.set("awardingUniversityId", value);
    else url.searchParams.delete("awardingUniversityId");
    router.push(`${url.pathname}?${url.searchParams.toString()}`);
  };

  const universityLabel =
    awardingUniversityId === OFFER_UNIVERSITY_UNSET
      ? "University Not Set"
      : universities.find((row) => row.id === awardingUniversityId)?.name;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[var(--issm-muted)]">{roleLabel}</p>
        <p className="text-sm tabular-nums text-[var(--issm-muted)]">
          {offers.length} offer{offers.length === 1 ? "" : "s"}
        </p>
      </div>

      <AdmissionsFilterBar>
        <AdmissionsField id="awardingUniversityId" label="University" className="min-w-0 w-full basis-full sm:min-w-[12rem] sm:w-auto sm:flex-1">
          <select
            id="awardingUniversityId"
            className={admissionsControlClassName}
            value={awardingUniversityId}
            onChange={(event) => setUniversity(event.target.value)}
          >
            <option value="">All Universities</option>
            <option value={OFFER_UNIVERSITY_UNSET}>University Not Set</option>
            {universities.map((university) => (
              <option key={university.id} value={university.id}>
                {university.name}
              </option>
            ))}
          </select>
        </AdmissionsField>
        <Button
          type="button"
          size="sm"
          variant={!status && !expiringSoon ? "default" : "outline"}
          onClick={() => setFilters({ search })}
        >
          All
        </Button>
        {ADMISSION_OFFER_STATUSES.map((value) => (
          <Button
            key={value}
            type="button"
            size="sm"
            variant={status === value ? "default" : "outline"}
            onClick={() => setFilters({ status: value, search })}
          >
            {ADMISSION_OFFER_STATUS_LABELS[value]}
          </Button>
        ))}
        <Button
          type="button"
          size="sm"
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
      </AdmissionsFilterBar>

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
          className="h-11 min-w-0 w-full flex-1 rounded border border-[var(--issm-line)] bg-white px-3 text-sm sm:h-10 sm:min-w-[16rem]"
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
        title="Offers"
        description={
          [
            expiringSoon
              ? "Issued offers expiring within 7 days."
              : status
                ? `${ADMISSION_OFFER_STATUS_LABELS[status]} offers.`
                : "All admission offers for this institution.",
            universityLabel ? `University: ${universityLabel}.` : "",
          ]
            .filter(Boolean)
            .join(" ")
        }
      >
        {offers.length === 0 ? (
          <AdmissionsEmptyState
            title="No offers match this filter"
            description="Try a different filter or issue an offer from a selected application."
          />
        ) : (
          <AdmissionsDataTable>
            <thead className="border-b border-[var(--issm-line)] text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">
              <tr>
                <th className="px-2 py-2 font-semibold">Offer No.</th>
                <th className="px-2 py-2 font-semibold">Applicant</th>
                <th className="px-2 py-2 font-semibold">Programme</th>
                <th className="px-2 py-2 font-semibold">University</th>
                <th className="px-2 py-2 font-semibold">Issued Date</th>
                <th className="px-2 py-2 font-semibold">Valid Until</th>
                <th className="px-2 py-2 font-semibold">Status</th>
                <th className="px-2 py-2 font-semibold">Accepted/Declined Date</th>
                <th className="px-2 py-2 font-semibold">Action</th>
              </tr>
            </thead>
            <tbody>
              {offers.map((offer) => {
                const decisionDate =
                  offer.status === "ACCEPTED"
                    ? offer.accepted_at
                    : offer.status === "DECLINED"
                      ? offer.declined_at
                      : null;
                return (
                  <tr key={offer.id} className="border-b border-[var(--issm-line)]">
                    <td className="px-2 py-3 font-mono text-xs">{offer.offer_number}</td>
                    <td className="px-2 py-3 font-semibold">
                      {offer.applicant_name || offer.snapshot_applicant_name || "Applicant"}
                    </td>
                    <td className="px-2 py-3">
                      {offer.programme_name || offer.snapshot_programme_name || "—"}
                    </td>
                    <td className="px-2 py-3">
                      {offerAwardingUniversityLabel(offer, universities)}
                    </td>
                    <td className="px-2 py-3">{formatDateTime(offer.issued_at)}</td>
                    <td className="px-2 py-3">{formatDateTime(offer.valid_until)}</td>
                    <td className="px-2 py-3">
                      <AdmissionsStatusBadge
                        domain="offer"
                        value={offer.status}
                        tone={toneForOfferStatus(offer.status)}
                      />
                    </td>
                    <td className="px-2 py-3">{formatDateTime(decisionDate)}</td>
                    <td className="px-2 py-3">
                      <Button asChild size="sm" variant="outline">
                        <Link href={`/admissions/offers/${offer.id}`}>Open</Link>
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
