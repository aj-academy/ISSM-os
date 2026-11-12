"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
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
  AdmissionsFilterChips,
  AdmissionsFilterPanel,
  AdmissionsFilterSearch,
  AdmissionsFilterSection,
  AdmissionsFilterSelect,
  AdmissionsFilterTrigger,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
  useFilterDraft,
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
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [searchDraft, setSearchDraft] = useState(search ?? "");

  useEffect(() => {
    const id = window.setTimeout(() => setSearchDraft(search ?? ""), 0);
    return () => window.clearTimeout(id);
  }, [search]);

  type OfferFilterDraft = {
    status: string;
    awardingUniversityId: string;
    expiringSoon: boolean;
  };

  const appliedFilters: OfferFilterDraft = {
    status: status ?? "",
    awardingUniversityId,
    expiringSoon,
  };
  const [draft, setDraft] = useFilterDraft(appliedFilters, filtersOpen);

  const pushFilters = useCallback(
    (next: {
      status?: string;
      search?: string;
      expiringSoon?: boolean;
      awardingUniversityId?: string;
    }) => {
      const url = new URL(window.location.href);
      if (next.status) url.searchParams.set("status", next.status);
      else url.searchParams.delete("status");
      if (next.search) url.searchParams.set("search", next.search);
      else url.searchParams.delete("search");
      if (next.expiringSoon) url.searchParams.set("expiringSoon", "true");
      else url.searchParams.delete("expiringSoon");
      if (next.awardingUniversityId) {
        url.searchParams.set("awardingUniversityId", next.awardingUniversityId);
      } else {
        url.searchParams.delete("awardingUniversityId");
      }
      router.push(`${url.pathname}?${url.searchParams.toString()}`);
    },
    [router],
  );

  const universityLabel =
    awardingUniversityId === OFFER_UNIVERSITY_UNSET
      ? "University Not Set"
      : universities.find((row) => row.id === awardingUniversityId)?.name;

  const activeChips = useMemo(() => {
    const chips: Array<{ id: string; label: string; onRemove: () => void }> = [];
    if (status) {
      chips.push({
        id: "status",
        label: ADMISSION_OFFER_STATUS_LABELS[status],
        onRemove: () =>
          pushFilters({
            search,
            expiringSoon,
            awardingUniversityId,
          }),
      });
    }
    if (awardingUniversityId) {
      chips.push({
        id: "university",
        label: universityLabel ?? "University",
        onRemove: () =>
          pushFilters({
            status,
            search,
            expiringSoon,
          }),
      });
    }
    if (expiringSoon) {
      chips.push({
        id: "expiring",
        label: "Expiring soon",
        onRemove: () =>
          pushFilters({
            status,
            search,
            awardingUniversityId,
            expiringSoon: false,
          }),
      });
    }
    return chips;
  }, [status, awardingUniversityId, expiringSoon, search, universityLabel, pushFilters]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[var(--issm-muted)]">{roleLabel}</p>
        <p className="text-sm tabular-nums text-[var(--issm-muted)]">
          {offers.length} offer{offers.length === 1 ? "" : "s"}
        </p>
      </div>

      <div className="space-y-3 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] p-3">
        <form
          className="flex flex-col gap-2 sm:flex-row sm:items-center"
          onSubmit={(event) => {
            event.preventDefault();
            pushFilters({
              status,
              search: searchDraft.trim() || undefined,
              expiringSoon,
              awardingUniversityId: awardingUniversityId || undefined,
            });
          }}
        >
          <AdmissionsFilterSearch
            value={searchDraft}
            onChange={setSearchDraft}
            onClear={() => {
              setSearchDraft("");
              pushFilters({
                status,
                expiringSoon,
                awardingUniversityId: awardingUniversityId || undefined,
              });
            }}
            placeholder="Search offer, applicant, application"
            aria-label="Search offers"
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm">
              Search
            </Button>
            <AdmissionsFilterTrigger
              count={activeChips.length}
              open={filtersOpen}
              onClick={() => setFiltersOpen(true)}
            />
          </div>
        </form>
        <AdmissionsFilterChips
          countLabel={activeChips.length > 0 ? `Filters (${activeChips.length})` : undefined}
          chips={activeChips}
          onReset={
            activeChips.length > 0
              ? () => pushFilters({ search: search || undefined })
              : undefined
          }
        />
      </div>

      <AdmissionsFilterPanel
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Filter offers"
        description="Status, university and expiry window."
        onCancel={() => setFiltersOpen(false)}
        onReset={() => {
          setFiltersOpen(false);
          pushFilters({ search: search || undefined });
        }}
        onApply={() => {
          setFiltersOpen(false);
          pushFilters({
            status: draft.status || undefined,
            search: search || undefined,
            expiringSoon: draft.expiringSoon,
            awardingUniversityId: draft.awardingUniversityId || undefined,
          });
        }}
      >
        <AdmissionsFilterSection title="Offer criteria">
          <AdmissionsFilterSelect
            id="offer-filter-status"
            label="Status"
            value={draft.status}
            onChange={(value) => setDraft({ ...draft, status: value })}
            options={ADMISSION_OFFER_STATUSES.map((value) => ({
              value,
              label: ADMISSION_OFFER_STATUS_LABELS[value],
            }))}
            emptyValue=""
            placeholder="All"
          />
          <AdmissionsFilterSelect
            id="offer-filter-university"
            label="University"
            value={draft.awardingUniversityId}
            onChange={(value) => setDraft({ ...draft, awardingUniversityId: value })}
            options={[
              { value: OFFER_UNIVERSITY_UNSET, label: "University Not Set" },
              ...universities.map((university) => ({
                value: university.id,
                label: university.name,
              })),
            ]}
            emptyValue=""
            placeholder="All Universities"
          />
          <label className="flex min-h-9 cursor-pointer items-center gap-2 text-[13px] text-[var(--issm-ink)]">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[var(--issm-brand)]"
              checked={draft.expiringSoon}
              onChange={(event) =>
                setDraft({ ...draft, expiringSoon: event.target.checked })
              }
            />
            Expiring soon
          </label>
        </AdmissionsFilterSection>
      </AdmissionsFilterPanel>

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
