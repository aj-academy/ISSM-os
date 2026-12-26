"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import { useActionState, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Pencil } from "lucide-react";
import { TableHeaderFilter } from "@/components/data-table";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import {
  normalizeIssmDataTablePageSize,
  type IssmDataTableColumn,
  type IssmDataTableSortState,
} from "@/lib/datatable/initialize-datatable";
import { PlacementMoreMenu } from "@/components/placement/placement-more-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  PlacementConfirmActionButton,
  PlacementModal,
  PlacementModalFooter,
  PLACEMENT_MODAL_DESTRUCTIVE_BUTTON,
} from "@/components/placement/placement-modal";
import {
  PlacementEmptyState,
  PlacementFeedback,
  PlacementSummaryStats,
  PlacementToolbar,
} from "@/components/placement/placement-ui";
import {
  PLACEMENT_FILTER_SELECT,
  PLACEMENT_ROW_ACTION,
  PLACEMENT_ROW_ACTIONS_CELL,
  PLACEMENT_TD,
} from "@/components/placement/placement-table";
import {
  correctPlacementOfferAction,
  createPlacementOfferAction,
  transitionPlacementOfferAction,
  updatePlacementOfferDraftAction,
  type PlacementActionResult,
} from "@/server/actions/placement";
import {
  PLACEMENT_OFFER_EMPLOYMENT_TYPE_LABELS,
  PLACEMENT_OFFER_EMPLOYMENT_TYPES,
  PLACEMENT_OFFER_STATUS_LABELS,
  PLACEMENT_OFFER_STATUSES,
  type PlacementFinalSelectionStatus,
  type PlacementOffer,
  type PlacementOfferEmploymentType,
  type PlacementOfferStatus,
} from "@/types/placement";
import {
  DEFAULT_PAGE,
  toPositiveInt,
} from "@/lib/pagination";
import { cn } from "@/lib/utils";

function parseOfferStatusFilter(raw: string | null): "ALL" | PlacementOfferStatus {
  if (!raw || raw === "ALL") return "ALL";
  return PLACEMENT_OFFER_STATUSES.includes(raw as PlacementOfferStatus)
    ? (raw as PlacementOfferStatus)
    : "ALL";
}

function parseEmploymentFilter(raw: string | null): "ALL" | PlacementOfferEmploymentType {
  if (!raw || raw === "ALL") return "ALL";
  return PLACEMENT_OFFER_EMPLOYMENT_TYPES.includes(raw as PlacementOfferEmploymentType)
    ? (raw as PlacementOfferEmploymentType)
    : "ALL";
}

function MutationSuccessWatcher({
  result,
  onSuccess,
}: {
  result: PlacementActionResult | null;
  onSuccess: (message: string) => void;
}) {
  useEffect(() => {
    if (result?.ok) onSuccess(result.message);
  }, [result, onSuccess]);
  return null;
}

type EligibleSource = {
  resultId: string;
  studentId: string;
  registerNumber: string;
  fullName: string;
  selectedRole: string | null;
  selectedLocation: string | null;
};

type ModalKind =
  | null
  | { kind: "create" }
  | { kind: "edit"; offer: PlacementOffer }
  | { kind: "correct"; offer: PlacementOffer }
  | { kind: "withdraw"; offer: PlacementOffer }
  | { kind: "publish"; offer: PlacementOffer };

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

function compensationSummary(offer: PlacementOffer) {
  const parts: string[] = [];
  const ctc = formatMoney(offer.annual_ctc, offer.currency);
  const stipend = formatMoney(offer.stipend, offer.currency);
  if (ctc) parts.push(`CTC ${ctc}`);
  if (stipend) parts.push(`Stipend ${stipend}`);
  return parts.length > 0 ? parts.join(" · ") : "—";
}

function formatDateTime(value: string | null | undefined) {
  if (!value) return "—";
  try {
    return formatDisplayDateTime(value);
  } catch {
    return value;
  }
}

function toDatetimeLocalValue(value: string | null | undefined) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const STATUS_FILTER_OPTIONS = [
  { value: "ALL", label: "All statuses" },
  ...PLACEMENT_OFFER_STATUSES.map((status) => ({
    value: status,
    label: PLACEMENT_OFFER_STATUS_LABELS[status],
  })),
];

const EMPLOYMENT_FILTER_OPTIONS = [
  { value: "ALL", label: "All employment types" },
  ...PLACEMENT_OFFER_EMPLOYMENT_TYPES.map((type) => ({
    value: type,
    label: PLACEMENT_OFFER_EMPLOYMENT_TYPE_LABELS[type],
  })),
];

function OfferTermsFields({
  offer,
  defaults,
}: {
  offer?: PlacementOffer | null;
  defaults?: { role?: string | null; location?: string | null };
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)] sm:col-span-2">
        Offered role
        <Input
          name="offeredRole"
          defaultValue={offer?.offered_role ?? defaults?.role ?? ""}
          maxLength={160}
          className="h-9"
          required
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
        Offered location
        <Input
          name="offeredLocation"
          defaultValue={offer?.offered_location ?? defaults?.location ?? ""}
          maxLength={160}
          className="h-9"
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
        Employment type
        <select
          name="employmentType"
          defaultValue={offer?.employment_type ?? "FULL_TIME"}
          className={PLACEMENT_FILTER_SELECT}
          required
        >
          {PLACEMENT_OFFER_EMPLOYMENT_TYPES.map((type) => (
            <option key={type} value={type}>
              {PLACEMENT_OFFER_EMPLOYMENT_TYPE_LABELS[type]}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
        Annual CTC
        <Input
          name="annualCtc"
          type="number"
          min={0}
          step="0.01"
          defaultValue={offer?.annual_ctc ?? ""}
          className="h-9"
          placeholder="Optional"
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
        Fixed compensation
        <Input
          name="fixedCompensation"
          type="number"
          min={0}
          step="0.01"
          defaultValue={offer?.fixed_compensation ?? ""}
          className="h-9"
          placeholder="Optional"
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
        Variable compensation
        <Input
          name="variableCompensation"
          type="number"
          min={0}
          step="0.01"
          defaultValue={offer?.variable_compensation ?? ""}
          className="h-9"
          placeholder="Optional"
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
        Stipend
        <Input
          name="stipend"
          type="number"
          min={0}
          step="0.01"
          defaultValue={offer?.stipend ?? ""}
          className="h-9"
          placeholder="Optional for internships"
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
        Offer date
        <Input
          name="offerDate"
          type="date"
          defaultValue={offer?.offer_date ?? ""}
          className="h-9"
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
        Acceptance deadline
        <Input
          name="acceptanceDeadline"
          type="datetime-local"
          defaultValue={toDatetimeLocalValue(offer?.acceptance_deadline)}
          className="h-9"
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
        Expected joining date
        <Input
          name="expectedJoiningDate"
          type="date"
          defaultValue={offer?.expected_joining_date ?? ""}
          className="h-9"
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)] sm:col-span-2">
        Offer letter reference
        <Input
          name="offerLetterReference"
          defaultValue={offer?.offer_letter_reference ?? ""}
          maxLength={500}
          className="h-9"
          placeholder="Optional secure reference"
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)] sm:col-span-2">
        Staff remarks
        <textarea
          name="staffRemarks"
          defaultValue={offer?.staff_remarks ?? ""}
          maxLength={4000}
          rows={3}
          className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-2 text-sm text-[var(--issm-navy)]"
        />
      </label>
    </div>
  );
}

function offerColumnLabel(offer: PlacementOffer) {
  if (offer.status === "WITHDRAWN") return "Withdrawn";
  if (offer.status === "EXPIRED") return "Expired";
  if (!offer.published_at) return "Preparing";
  return "Issued";
}

function responseColumnLabel(offer: PlacementOffer) {
  if (offer.status === "ACCEPTED") return "Accepted";
  if (offer.status === "DECLINED") return offer.decline_reason_code ? "Declined" : "Declined";
  if (offer.published_at && offer.status === "PUBLISHED" && !offer.student_decision_at) return "Awaiting";
  return "—";
}

function joiningColumnLabel(status: string | undefined) {
  if (status === "JOINED") return "Joined";
  if (status === "AWAITING_JOINING") return "Awaiting";
  if (status === "NOT_JOINED") return "Not Joined";
  return "—";
}

function offerSortText(offer: PlacementOffer, key: string, joiningStatus: string | undefined) {
  switch (key) {
    case "status":
      return offerColumnLabel(offer);
    case "response":
      return responseColumnLabel(offer);
    case "joining":
      return joiningColumnLabel(joiningStatus);
    default:
      return `${offer.full_name ?? ""} ${offer.register_number ?? ""} ${offer.offered_role ?? ""}`;
  }
}

export function OffersWorkspace({
  drive,
  driveId,
  offers,
  eligibleSources,
  finalSelectionStatus: _finalSelectionStatus,
  canPublish,
  canCorrect,
  canWithdraw,
  configured,
  loadError,
  joiningByOfferId = {},
}: {
  drive: Record<string, unknown>;
  driveId: string;
  offers: PlacementOffer[];
  eligibleSources: EligibleSource[];
  finalSelectionStatus: PlacementFinalSelectionStatus | null;
  canPublish: boolean;
  canCorrect: boolean;
  canWithdraw: boolean;
  configured: boolean;
  loadError?: string;
  joiningByOfferId?: Record<string, string>;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();

  const page = toPositiveInt(searchParams.get("page"), DEFAULT_PAGE);
  const pageSize = normalizeIssmDataTablePageSize(searchParams.get("pageSize"));
  const search = (searchParams.get("search") ?? "").trim();
  const statusFilter = parseOfferStatusFilter(searchParams.get("status"));
  const employmentFilter = parseEmploymentFilter(searchParams.get("employment"));
  const sortKey = searchParams.get("sortKey");
  const sortDirection = searchParams.get("sortDirection") === "desc" ? "desc" : "asc";
  const sort = useMemo<IssmDataTableSortState>(
    () => (sortKey ? { key: sortKey, direction: sortDirection } : null),
    [sortKey, sortDirection],
  );
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [modal, setModal] = useState<ModalKind>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [createState, createAction, createPending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      createPlacementOfferAction(formData),
    null,
  );
  useActionResultToast(createState);
  const [editState, editAction, editPending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      updatePlacementOfferDraftAction(formData),
    null,
  );
  useActionResultToast(editState);
  const [correctState, correctAction, correctPending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      correctPlacementOfferAction(formData),
    null,
  );
  useActionResultToast(correctState);
  const [transitionState, transitionAction, transitionPending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      transitionPlacementOfferAction(formData),
    null,
  );
  useActionResultToast(transitionState);

  const companyName = String(
    (drive.placement_companies as { company_name?: string } | null)?.company_name ??
      drive.company_name ??
      "Company",
  );
  const counts = useMemo(() => {
    const byStatus = Object.fromEntries(PLACEMENT_OFFER_STATUSES.map((s) => [s, 0])) as Record<
      PlacementOfferStatus,
      number
    >;
    for (const offer of offers) {
      byStatus[offer.status] = (byStatus[offer.status] ?? 0) + 1;
    }
    return {
      total: offers.length,
      draft: byStatus.DRAFT + byStatus.READY_TO_PUBLISH,
      issued: offers.filter((offer) => offer.published_at != null).length,
      awaiting: byStatus.PUBLISHED,
      accepted: byStatus.ACCEPTED,
      declined: byStatus.DECLINED,
      published: byStatus.PUBLISHED,
      decided: byStatus.ACCEPTED + byStatus.DECLINED,
      closed: byStatus.WITHDRAWN + byStatus.EXPIRED,
      eligible: eligibleSources.length,
    };
  }, [offers, eligibleSources.length]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return offers.filter((offer) => {
      if (statusFilter !== "ALL" && offer.status !== statusFilter) return false;
      if (employmentFilter !== "ALL" && offer.employment_type !== employmentFilter) return false;
      if (!q) return true;
      const hay = [
        offer.register_number,
        offer.full_name,
        offer.offered_role,
        offer.offered_location,
        offer.company_name,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [offers, search, statusFilter, employmentFilter]);

  const ordered = useMemo(() => {
    const key = sort?.key ?? "student";
    const direction = sort?.direction === "desc" ? -1 : 1;
    return filtered.slice().sort((left, right) => {
      const leftText = offerSortText(left, key, joiningByOfferId[left.id]);
      const rightText = offerSortText(right, key, joiningByOfferId[right.id]);
      const primary = leftText.localeCompare(rightText, "en", { sensitivity: "base", numeric: true });
      if (primary !== 0) return primary * direction;
      if (left.id === right.id) return 0;
      return left.id < right.id ? -1 : 1;
    });
  }, [filtered, joiningByOfferId, sort]);

  const pageCount = Math.max(1, Math.ceil(ordered.length / pageSize));
  const safePage = Math.min(page, pageCount);
  const pagedOffers = useMemo(() => {
    const from = (safePage - 1) * pageSize;
    return ordered.slice(from, from + pageSize);
  }, [ordered, safePage, pageSize]);

  const columns = useMemo<IssmDataTableColumn<PlacementOffer>[]>(
    () => [
      {
        key: "student",
        label: "Student",
        getValue: (offer) =>
          `${offer.full_name ?? ""} ${offer.register_number ?? ""} ${offer.offered_role ?? ""}`,
      },
      { key: "status", label: "Offer status", getValue: (offer) => offerColumnLabel(offer) },
      { key: "response", label: "Response", getValue: (offer) => responseColumnLabel(offer) },
      {
        key: "joining",
        label: "Joining",
        getValue: (offer) => joiningColumnLabel(joiningByOfferId[offer.id]),
      },
      { key: "actions", label: "Actions", sortable: false, getValue: () => "" },
    ],
    [joiningByOfferId],
  );

  function hrefFor(next: {
    page?: number;
    pageSize?: number;
    search?: string;
    status?: "ALL" | PlacementOfferStatus;
    employment?: "ALL" | PlacementOfferEmploymentType;
    sort?: IssmDataTableSortState;
  }) {
    const params = new URLSearchParams(searchParams.toString());
    const nextPage = next.page ?? safePage;
    if (nextPage > 1) params.set("page", String(nextPage));
    else params.delete("page");
    const nextSize = next.pageSize ?? pageSize;
    if (nextSize !== 25) params.set("pageSize", String(nextSize));
    else params.delete("pageSize");
    const nextSearch = next.search ?? search;
    if (nextSearch) params.set("search", nextSearch);
    else params.delete("search");
    const nextStatus = next.status ?? statusFilter;
    if (nextStatus !== "ALL") params.set("status", nextStatus);
    else params.delete("status");
    const nextEmployment = next.employment ?? employmentFilter;
    if (nextEmployment !== "ALL") params.set("employment", nextEmployment);
    else params.delete("employment");
    const nextSort = "sort" in next ? next.sort : sort;
    if (nextSort) {
      params.set("sortKey", nextSort.key);
      params.set("sortDirection", nextSort.direction);
    } else {
      params.delete("sortKey");
      params.delete("sortDirection");
    }
    const qs = params.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  }

  function navigate(next: {
    page?: number;
    pageSize?: number;
    search?: string;
    status?: "ALL" | PlacementOfferStatus;
    employment?: "ALL" | PlacementOfferEmploymentType;
    sort?: IssmDataTableSortState;
  }) {
    startTransition(() => {
      router.push(hrefFor(next));
    });
  }

  function onServerQueryChange(query: {
    page: number;
    pageSize: number;
    search: string;
    sort: IssmDataTableSortState;
  }) {
    const run = () =>
      navigate({
        page: query.page,
        pageSize: query.pageSize,
        search: query.search,
        sort: query.sort,
      });
    if (query.search !== search) {
      if (searchTimer.current) clearTimeout(searchTimer.current);
      searchTimer.current = setTimeout(run, 250);
      return;
    }
    if (searchTimer.current) clearTimeout(searchTimer.current);
    run();
  }

  useEffect(
    () => () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    },
    [],
  );

  const handleMutationSuccess = (message: string) => {
    setFeedback(message);
    setModal(null);
  };

  if (!configured) {
    return (
      <PlacementEmptyState
        title="This page is unavailable"
        description="This page cannot be loaded right now. Try again later or contact your administrator."
      />
    );
  }

  if (loadError) {
    return (
      <PlacementEmptyState title="Could not load offers" description={loadError} />
    );
  }

  return (
    <div className="space-y-4">
      <MutationSuccessWatcher result={createState} onSuccess={handleMutationSuccess} />
      <MutationSuccessWatcher result={editState} onSuccess={handleMutationSuccess} />
      <MutationSuccessWatcher result={correctState} onSuccess={handleMutationSuccess} />
      <MutationSuccessWatcher result={transitionState} onSuccess={handleMutationSuccess} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-[#102A43]">Offers & Joining</h2>
          <p className="text-sm text-[var(--issm-muted)]">Final outcomes for this requirement</p>
        </div>
        <Button
          type="button"
          size="compact"
          onClick={() => setModal({ kind: "create" })}
          disabled={eligibleSources.length === 0}
        >
          Create Offer
        </Button>
      </div>

      {feedback ? <PlacementFeedback ok message={feedback} /> : null}
      {createState && !createState.ok ? (
        <PlacementFeedback ok={false} message={createState.message} />
      ) : null}
      {editState && !editState.ok ? (
        <PlacementFeedback ok={false} message={editState.message} />
      ) : null}
      {correctState && !correctState.ok ? (
        <PlacementFeedback ok={false} message={correctState.message} />
      ) : null}
      {transitionState && !transitionState.ok ? (
        <PlacementFeedback ok={false} message={transitionState.message} />
      ) : null}

      <PlacementSummaryStats
        items={[
          { label: "Offers issued", value: counts.issued },
          { label: "Awaiting response", value: counts.awaiting },
          { label: "Accepted", value: counts.accepted },
          { label: "Declined", value: counts.declined },
          { label: "In preparation", value: counts.draft },
        ]}
      />

      <PlacementToolbar className="flex flex-col gap-3 lg:flex-row lg:items-end">
        <TableHeaderFilter
          label="Offer status"
          value={statusFilter}
          options={STATUS_FILTER_OPTIONS}
          className="w-full sm:w-56"
          onChange={(value) =>
            navigate({
              page: 1,
              status: value as "ALL" | PlacementOfferStatus,
            })
          }
        />
        <TableHeaderFilter
          label="Employment type"
          value={employmentFilter}
          options={EMPLOYMENT_FILTER_OPTIONS}
          className="w-full sm:w-56"
          onChange={(value) =>
            navigate({
              page: 1,
              employment: value as "ALL" | PlacementOfferEmploymentType,
            })
          }
        />
      </PlacementToolbar>

      {offers.length === 0 ? (
        <p className="text-sm text-[var(--issm-muted)]">No offers yet.</p>
      ) : null}

      {offers.length > 0 ? (
        <div className="issm-placements-directory">
        <IssmDataTable
          tableId="placement-drive-offers"
          mode="server"
          rows={pagedOffers}
          columns={columns}
          getRowKey={(offer) => offer.id}
          serverTotal={ordered.length}
          serverPage={safePage}
          serverPageSize={pageSize}
          serverSearch={search}
          serverSort={sort}
          onServerQueryChange={onServerQueryChange}
          loading={pending}
          emptyMessage="No offers match"
          searchPlaceholder="Register number, student, or role"
          renderRow={(offer) => {
              return (
                <>
                  <td className={PLACEMENT_TD}>
                    <div className="font-medium text-[var(--issm-navy)]">
                      {offer.full_name ?? "Student"}
                    </div>
                    <div className="text-xs text-[var(--issm-muted)]">{offer.register_number ?? "—"}</div>
                  </td>
                  <td className={PLACEMENT_TD}>{offerColumnLabel(offer)}</td>
                  <td className={PLACEMENT_TD}>{responseColumnLabel(offer)}</td>
                  <td className={PLACEMENT_TD}>{joiningColumnLabel(joiningByOfferId[offer.id])}</td>
                  <td className={cn(PLACEMENT_TD, PLACEMENT_ROW_ACTIONS_CELL)}>
                    <div className="flex flex-nowrap items-center justify-end gap-1">
                      {offer.status === "DRAFT" ? (
                        <>
                          <button
                            type="button"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-input text-[var(--issm-navy)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--issm-brand)]"
                            title="Edit"
                            aria-label={`Edit ${offer.full_name || "offer"}`}
                            onClick={() => setModal({ kind: "edit", offer })}
                          >
                            <Pencil className="h-4 w-4" aria-hidden />
                          </button>
                          <PlacementConfirmActionButton
                            label="Mark ready"
                            title="Mark ready to publish?"
                            message="Preparation will be marked complete. Only Placement Head can publish."
                            fields={{
                              driveId,
                              id: offer.id,
                              expectedStatus: "DRAFT",
                              nextStatus: "READY_TO_PUBLISH",
                            }}
                            action={transitionPlacementOfferAction}
                            submitLabel="Mark ready"
                            triggerVariant="outline"
                            triggerClassName={PLACEMENT_ROW_ACTION}
                          />
                        </>
                      ) : null}
                      {offer.status === "READY_TO_PUBLISH" ? (
                        <>
                          {canPublish ? (
                            <button
                              type="button"
                              className={PLACEMENT_ROW_ACTION}
                              onClick={() => setModal({ kind: "publish", offer })}
                            >
                              Publish
                            </button>
                          ) : null}
                          <PlacementMoreMenu label={`More actions for ${offer.full_name || "offer"}`}>
                            <PlacementConfirmActionButton
                              label="Return to draft"
                              title="Return offer to draft?"
                              message="The offer will return to draft for further preparation."
                              fields={{
                                driveId,
                                id: offer.id,
                                expectedStatus: "READY_TO_PUBLISH",
                                nextStatus: "DRAFT",
                              }}
                              action={transitionPlacementOfferAction}
                              submitLabel="Return to draft"
                              triggerVariant="outline"
                              triggerClassName={PLACEMENT_ROW_ACTION}
                            />
                          </PlacementMoreMenu>
                        </>
                      ) : null}
                      {offer.status === "PUBLISHED" || offer.status === "ACCEPTED" ? (
                        <>
                          {canCorrect ? (
                            <button
                              type="button"
                              className={PLACEMENT_ROW_ACTION}
                              onClick={() => setModal({ kind: "correct", offer })}
                            >
                              Correct
                            </button>
                          ) : null}
                          {canWithdraw ? (
                            <PlacementMoreMenu label={`More actions for ${offer.full_name || "offer"}`}>
                              <button
                                type="button"
                                className={PLACEMENT_ROW_ACTION}
                                onClick={() => setModal({ kind: "withdraw", offer })}
                              >
                                Withdraw
                              </button>
                            </PlacementMoreMenu>
                          ) : null}
                        </>
                      ) : null}
                    </div>
                  </td>
                </>
              );
          }}
        />
        </div>
      ) : null}

      {modal?.kind === "create" ? (
        <PlacementModal
          title="Create offer"
          description="Select an eligible Final Selection SELECTED student. The offer starts as a draft."
          size="lg"
          onClose={() => setModal(null)}
        >
          <form data-issm-confirm="save" action={createAction} className="space-y-4">
            <input type="hidden" name="driveId" value={driveId} />
            <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
              Eligible SELECTED student
              <select
                name="finalSelectionResultId"
                className={PLACEMENT_FILTER_SELECT}
                required
                defaultValue=""
              >
                <option value="" disabled>
                  Select student
                </option>
                {eligibleSources.map((source) => (
                  <option key={source.resultId} value={source.resultId}>
                    {source.registerNumber} · {source.fullName}
                    {source.selectedRole ? ` · ${source.selectedRole}` : ""}
                  </option>
                ))}
              </select>
            </label>
            {eligibleSources.length === 0 ? (
              <p className="text-sm text-[var(--issm-muted)]">
                No eligible SELECTED sources remain for this drive.
              </p>
            ) : null}
            <OfferTermsFields
              defaults={{
                role: eligibleSources[0]?.selectedRole,
                location: eligibleSources[0]?.selectedLocation,
              }}
            />
            <PlacementModalFooter>
              <Button type="button" variant="outline" size="compact" onClick={() => setModal(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                size="compact"
                disabled={createPending || eligibleSources.length === 0}
               loading={createPending} loadingLabel="Creating…">
                Create draft
              </Button>
            </PlacementModalFooter>
          </form>
        </PlacementModal>
      ) : null}

      {modal?.kind === "edit" ? (
        <PlacementModal
          title="Edit draft offer"
          description={`${modal.offer.register_number ?? ""} · ${modal.offer.full_name ?? ""}`}
          size="lg"
          onClose={() => setModal(null)}
        >
          <form data-issm-confirm="save" action={editAction} className="space-y-4">
            <input type="hidden" name="driveId" value={driveId} />
            <input type="hidden" name="offerId" value={modal.offer.id} />
            <OfferTermsFields offer={modal.offer} />
            <PlacementModalFooter>
              <Button type="button" variant="outline" size="compact" onClick={() => setModal(null)}>
                Cancel
              </Button>
              <Button type="submit" size="compact" disabled={editPending} loading={editPending} loadingLabel="Saving…">
                Save draft
              </Button>
            </PlacementModalFooter>
          </form>
        </PlacementModal>
      ) : null}

      {modal?.kind === "publish" && canPublish ? (
        <PlacementModal
          title="Publish offer?"
          description="Publishing makes this offer visible and actionable to the student."
          size="md"
          onClose={() => setModal(null)}
        >
          <form data-issm-confirm="save" action={transitionAction} className="space-y-4">
            <input type="hidden" name="driveId" value={driveId} />
            <input type="hidden" name="id" value={modal.offer.id} />
            <input type="hidden" name="expectedStatus" value="READY_TO_PUBLISH" />
            <input type="hidden" name="nextStatus" value="PUBLISHED" />
            <dl className="grid gap-2 text-sm text-[var(--issm-navy)]">
              <div>
                <dt className="text-xs text-[var(--issm-muted)]">Student</dt>
                <dd>
                  {modal.offer.register_number} · {modal.offer.full_name}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--issm-muted)]">Company</dt>
                <dd>{modal.offer.company_name ?? companyName}</dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--issm-muted)]">Role</dt>
                <dd>{modal.offer.offered_role}</dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--issm-muted)]">Compensation</dt>
                <dd>{compensationSummary(modal.offer)}</dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--issm-muted)]">Acceptance deadline</dt>
                <dd>{formatDateTime(modal.offer.acceptance_deadline)}</dd>
              </div>
            </dl>
            <PlacementModalFooter>
              <Button type="button" variant="outline" size="compact" onClick={() => setModal(null)}>
                Cancel
              </Button>
              <Button type="submit" size="compact" disabled={transitionPending} loading={transitionPending} loadingLabel="Publishing…">
                Publish offer
              </Button>
            </PlacementModalFooter>
          </form>
        </PlacementModal>
      ) : null}

      {modal?.kind === "correct" && canCorrect ? (
        <PlacementModal
          title="Correct published offer"
          description="Head-only correction. A reason is required."
          size="lg"
          onClose={() => setModal(null)}
        >
          <form data-issm-confirm="save" action={correctAction} className="space-y-4">
            <input type="hidden" name="driveId" value={driveId} />
            <input type="hidden" name="offerId" value={modal.offer.id} />
            <OfferTermsFields offer={modal.offer} />
            <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
              Correction reason
              <Input name="reason" required maxLength={500} className="h-9" />
            </label>
            <PlacementModalFooter>
              <Button type="button" variant="outline" size="compact" onClick={() => setModal(null)}>
                Cancel
              </Button>
              <Button type="submit" size="compact" disabled={correctPending} loading={correctPending} loadingLabel="Saving…">
                Save correction
              </Button>
            </PlacementModalFooter>
          </form>
        </PlacementModal>
      ) : null}

      {modal?.kind === "withdraw" && canWithdraw ? (
        <PlacementModal
          title="Withdraw offer?"
          description="Withdrawal keeps offer history. A reason is required."
          size="md"
          onClose={() => setModal(null)}
        >
          <form data-issm-confirm="save" action={transitionAction} className="space-y-4">
            <input type="hidden" name="driveId" value={driveId} />
            <input type="hidden" name="id" value={modal.offer.id} />
            <input type="hidden" name="expectedStatus" value={modal.offer.status} />
            <input type="hidden" name="nextStatus" value="WITHDRAWN" />
            <p className="text-sm text-[var(--issm-navy)]">
              {modal.offer.register_number} · {modal.offer.full_name} · {modal.offer.offered_role}
            </p>
            <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
              Withdrawal reason
              <Input name="reason" required maxLength={500} className="h-9" />
            </label>
            <PlacementModalFooter>
              <Button type="button" variant="outline" size="compact" onClick={() => setModal(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                size="compact"
                disabled={transitionPending}
                className={PLACEMENT_MODAL_DESTRUCTIVE_BUTTON}
               loading={transitionPending} loadingLabel="Withdrawing…">
                Withdraw offer
              </Button>
            </PlacementModalFooter>
          </form>
        </PlacementModal>
      ) : null}
    </div>
  );
}
