"use client";

import { useMemo, type ReactNode } from "react";
import {
  PlacementJoiningStatusBadge,
  PlacementOfferStatusBadge,
} from "@/components/placement/placement-status-badge";
import {
  StudentEmptyCopy,
  StudentJourneyNav,
  StudentMetaList,
  StudentPaletteScope,
  StudentSurface,
  formatStudentDateTime,
} from "@/components/placement/student-journey";
import {
  PLACEMENT_NOT_JOINED_REASON_LABELS,
  PLACEMENT_OFFER_DECLINE_REASON_CODE_LABELS,
  PLACEMENT_OFFER_EMPLOYMENT_TYPE_LABELS,
  type PlacementStudentJoiningItem,
  type PlacementStudentOfferItem,
} from "@/types/placement";

function formatMoney(value: number | null | undefined, currency: string) {
  if (value == null || !Number.isFinite(value)) return null;
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: currency || "INR",
      maximumFractionDigits: 0,
    }).format(value);
  } catch {
    return `${currency} ${value}`;
  }
}

function formatStudentDate(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(date.getTime())) return value.length >= 10 ? value.slice(0, 10) : "—";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

function compensationItems(offer: PlacementStudentOfferItem) {
  const items: Array<{ label: string; value: string }> = [];
  const annual = formatMoney(offer.annual_ctc, offer.currency);
  const fixed = formatMoney(offer.fixed_compensation, offer.currency);
  const variable = formatMoney(offer.variable_compensation, offer.currency);
  const stipend = formatMoney(offer.stipend, offer.currency);
  if (annual) items.push({ label: "Annual CTC", value: annual });
  if (fixed) items.push({ label: "Fixed compensation", value: fixed });
  if (variable) items.push({ label: "Variable compensation", value: variable });
  if (stipend) items.push({ label: "Stipend", value: stipend });
  return items;
}

function OfferJoiningSection({
  offer,
  joining,
  joiningLoadError,
}: {
  offer: PlacementStudentOfferItem;
  joining: PlacementStudentJoiningItem | null;
  joiningLoadError?: string;
}) {
  if (offer.status !== "ACCEPTED") return null;

  if (joiningLoadError) {
    return (
      <div className="rounded-md border border-[var(--issm-line)] bg-[var(--issm-bg)]/60 px-3 py-3">
        <p className="text-xs font-medium text-[var(--issm-muted)]">Joining</p>
        <p className="mt-1 text-sm text-[var(--issm-muted)]">
          Joining details are temporarily unavailable.
        </p>
      </div>
    );
  }

  const items: Array<{ label: string; value: ReactNode }> = [
    {
      label: "Expected joining date",
      value: formatStudentDate(
        joining?.expected_joining_date ?? offer.expected_joining_date,
      ),
    },
  ];

  if (!joining) {
    items.push({
      label: "Joining status",
      value: "Awaiting Joining Process",
    });
  } else if (joining.status === "AWAITING_JOINING") {
    items.push({
      label: "Joining status",
      value: <PlacementJoiningStatusBadge status="AWAITING_JOINING" />,
    });
  } else if (joining.status === "JOINED") {
    items.push({
      label: "Joining status",
      value: <PlacementJoiningStatusBadge status="JOINED" />,
    });
    items.push({
      label: "Actual joining date",
      value: formatStudentDate(joining.actual_joining_date),
    });
    if (joining.employee_id) {
      items.push({ label: "Employee ID", value: joining.employee_id });
    }
    if (joining.joining_reference) {
      items.push({ label: "Joining reference", value: joining.joining_reference });
    }
  } else if (joining.status === "NOT_JOINED") {
    items.push({
      label: "Joining status",
      value: <PlacementJoiningStatusBadge status="NOT_JOINED" />,
    });
    if (joining.not_joined_reason) {
      items.push({
        label: "Reason",
        value: PLACEMENT_NOT_JOINED_REASON_LABELS[joining.not_joined_reason],
      });
    }
    if (joining.not_joined_reason === "OTHER" && joining.not_joined_reason_text) {
      items.push({
        label: "Explanation",
        value: joining.not_joined_reason_text,
      });
    }
  }

  return (
    <div className="rounded-md border border-[var(--issm-line)] bg-[var(--issm-bg)]/60 px-3 py-3">
      <p className="mb-2 text-xs font-medium text-[var(--issm-muted)]">Joining</p>
      <StudentMetaList items={items} />
    </div>
  );
}

export function StudentMyOffersWorkspace({
  rows,
  joinings = [],
  configured,
  loadError,
  joiningLoadError,
}: {
  rows: PlacementStudentOfferItem[];
  joinings?: PlacementStudentJoiningItem[];
  configured: boolean;
  loadError?: string;
  joiningLoadError?: string;
}) {
  const joiningByOfferId = useMemo(() => {
    const map = new Map<string, PlacementStudentJoiningItem>();
    for (const row of joinings) {
      map.set(row.offer_id, row);
    }
    return map;
  }, [joinings]);

  return (
    <StudentPaletteScope className="space-y-4">
      <div className="space-y-3">
        <StudentJourneyNav current="my-offers" />
      </div>

      {!configured ? (
        <StudentEmptyCopy
          title="Database is not configured"
          description="Connect Supabase before students can view placement offers."
        />
      ) : null}

      {configured && loadError ? (
        <StudentSurface>
          <h2 className="text-sm font-semibold text-[var(--issm-navy)]">Unable to load offers</h2>
          <p className="mt-1 text-sm text-[var(--issm-danger)]">{loadError}</p>
        </StudentSurface>
      ) : null}

      {configured && !loadError && rows.length === 0 ? (
        <StudentEmptyCopy title="No offers available yet." description="" />
      ) : null}

      {rows.map((offer) => {
        const joining = joiningByOfferId.get(offer.id) ?? null;
        const payItems = compensationItems(offer);
        const metaItems: Array<{ label: string; value: string }> = [
          { label: "Offered role", value: offer.offered_role },
          { label: "Location", value: offer.offered_location || "—" },
          {
            label: "Employment type",
            value: PLACEMENT_OFFER_EMPLOYMENT_TYPE_LABELS[offer.employment_type],
          },
          { label: "Offer date", value: formatStudentDate(offer.offer_date) },
          {
            label: "Acceptance deadline",
            value: formatStudentDateTime(offer.acceptance_deadline),
          },
          {
            label: "Expected joining",
            value: formatStudentDate(offer.expected_joining_date),
          },
          {
            label: "Offer letter reference",
            value: offer.offer_letter_reference || "—",
          },
          ...payItems,
        ];

        if (offer.status === "PUBLISHED") {
          metaItems.push({
            label: "Decision",
            value:
              "Your Placement Office records accept or decline after confirming with you. You can view offer details here.",
          });
        }

        if (offer.status === "ACCEPTED" && offer.student_decision_at) {
          metaItems.push({
            label: "Accepted on",
            value: formatStudentDateTime(offer.student_decision_at),
          });
        }
        if (offer.status === "DECLINED") {
          if (offer.student_decision_at) {
            metaItems.push({
              label: "Declined on",
              value: formatStudentDateTime(offer.student_decision_at),
            });
          }
          if (offer.decline_reason_code) {
            metaItems.push({
              label: "Decline reason",
              value:
                PLACEMENT_OFFER_DECLINE_REASON_CODE_LABELS[offer.decline_reason_code] +
                (offer.decline_reason_text ? ` — ${offer.decline_reason_text}` : ""),
            });
          }
        }
        if (offer.status === "WITHDRAWN") {
          if (offer.withdrawn_at) {
            metaItems.push({
              label: "Withdrawn on",
              value: formatStudentDateTime(offer.withdrawn_at),
            });
          }
          if (offer.withdrawal_reason) {
            metaItems.push({ label: "Withdrawal note", value: offer.withdrawal_reason });
          }
        }
        if (offer.status === "EXPIRED") {
          metaItems.push({
            label: "Status note",
            value: "This offer expired because the acceptance deadline passed.",
          });
        }

        return (
          <StudentSurface key={offer.id} className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <p className="text-xs font-medium text-[var(--issm-muted)]">
                  {offer.company_name}
                </p>
                <h2 className="mt-1 text-base font-semibold text-[var(--issm-navy)]">
                  {offer.offered_role}
                </h2>
                <p className="mt-0.5 text-xs text-[var(--issm-muted)]">{offer.drive_title}</p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <PlacementOfferStatusBadge status={offer.status} />
                {offer.status === "ACCEPTED" && joining ? (
                  <PlacementJoiningStatusBadge status={joining.status} />
                ) : null}
              </div>
            </div>

            <StudentMetaList items={metaItems} />

            <OfferJoiningSection
              offer={offer}
              joining={joining}
              joiningLoadError={joiningLoadError}
            />
          </StudentSurface>
        );
      })}
    </StudentPaletteScope>
  );
}
