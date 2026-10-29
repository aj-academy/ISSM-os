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
  AdmissionsField,
  AdmissionsFilterBar,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
  admissionsControlClassName,
  toneForConfirmationStatus,
  toneForHandoverStatus,
} from "@/components/admissions/ui";

const CONFIRMATION_UNIVERSITY_UNSET = "NONE";
const BASE = "/admissions/confirmed";

function formatDateTime(value: string | null | undefined) {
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

function universityLabel(item: AdmissionConfirmationListItem) {
  return (
    item.snapshot_awarding_university_name ||
    item.snapshot_awarding_university_code ||
    "—"
  );
}

export function confirmationCampusSnapshotLabel(item: {
  snapshot_campus_name?: string | null;
  snapshot_campus_code?: string | null;
  ready_application?: boolean;
}) {
  if (item.ready_application) return "—";
  const name = item.snapshot_campus_name?.trim() ?? "";
  if (name) return name;
  const code = item.snapshot_campus_code?.trim() ?? "";
  return code || "—";
}

function handoverStatusLabel(status: AdmissionStudentHandoverStatus | null | undefined) {
  if (!status) return "Not handed over";
  if (status === "COMPLETED") return "Handed over";
  return ADMISSION_STUDENT_HANDOVER_STATUS_LABELS[status];
}

type FilterStatus = AdmissionConfirmationStatus | "READY" | undefined;
type HandoverFilter = AdmissionStudentHandoverStatus | "NONE" | undefined;
type UniversityOption = { id: string; code: string; name: string };

export function ConfirmedAdmissionsWorkspace({
  items,
  status,
  handoverStatus,
  search,
  awardingUniversityId = "",
  universities = [],
  configured,
  loadError,
  roleLabel,
}: {
  items: AdmissionConfirmationListItem[];
  status?: FilterStatus;
  handoverStatus?: HandoverFilter;
  search?: string;
  awardingUniversityId?: string;
  universities?: UniversityOption[];
  configured: boolean;
  loadError?: string;
  roleLabel: string;
}) {
  const router = useRouter();

  const setFilters = (next: {
    status?: string;
    handoverStatus?: string;
    search?: string;
    awardingUniversityId?: string;
  }) => {
    const params = new URLSearchParams();
    if (next.status) params.set("status", next.status);
    if (next.handoverStatus) params.set("handoverStatus", next.handoverStatus);
    if (next.search) params.set("search", next.search);
    if (next.awardingUniversityId) {
      params.set("awardingUniversityId", next.awardingUniversityId);
    }
    const qs = params.toString();
    router.push(qs ? `${BASE}?${qs}` : BASE);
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

  const universityFilterLabel =
    awardingUniversityId === CONFIRMATION_UNIVERSITY_UNSET
      ? "University Not Set"
      : universities.find((row) => row.id === awardingUniversityId)?.name;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[var(--issm-muted)]">{roleLabel}</p>
        <p className="text-sm tabular-nums text-[var(--issm-muted)]">
          {items.length} record{items.length === 1 ? "" : "s"}
        </p>
      </div>

      <AdmissionsFilterBar className="items-end">
        <AdmissionsField
          id="awardingUniversityId"
          label="University"
          className="min-w-0 w-full basis-full sm:min-w-[180px] sm:w-auto sm:flex-1"
        >
          <select
            id="awardingUniversityId"
            className={admissionsControlClassName}
            value={awardingUniversityId}
            onChange={(event) =>
              setFilters({
                status,
                handoverStatus,
                search,
                awardingUniversityId: event.target.value,
              })
            }
          >
            <option value="">All Universities</option>
            <option value={CONFIRMATION_UNIVERSITY_UNSET}>University Not Set</option>
            {universities.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name}
              </option>
            ))}
          </select>
        </AdmissionsField>
      </AdmissionsFilterBar>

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
                awardingUniversityId,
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
                awardingUniversityId,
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
            awardingUniversityId,
          });
        }}
      >
        <input
          name="search"
          defaultValue={search ?? ""}
          placeholder="Search admission number, applicant, application"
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
        title="Confirmed admissions"
        description={
          (status === "READY"
            ? "Applications with accepted offers ready for confirmation (pre-confirmation — not Ready for Academics)."
            : status
              ? `${ADMISSION_CONFIRMATION_STATUS_LABELS[status]} admission confirmations.`
              : "Admission confirmations for this institution.") +
          (handoverStatus
            ? ` · Handover filter: ${
                handoverStatus === "NONE"
                  ? "Not handed over"
                  : ADMISSION_STUDENT_HANDOVER_STATUS_LABELS[handoverStatus]
              }`
            : "") +
          (universityFilterLabel ? ` · ${universityFilterLabel}` : "")
        }
      >
        {items.length === 0 ? (
          <AdmissionsEmptyState
            title="No confirmed admissions match this filter"
            description="Try a different filter or confirm a ready application."
          />
        ) : (
          <AdmissionsDataTable
            cards={items.map((item) => {
              const ready = !!item.ready_application;
              const href = ready
                ? `/admissions/applications/${item.application_id}`
                : `/admissions/confirmed/${item.id}`;
              return (
                <li key={item.id} className="min-w-0 rounded-lg border border-[var(--issm-line)] bg-white p-3">
                  <p className="m-0 text-sm font-semibold">
                    {item.applicant_name || item.snapshot_applicant_name || "Applicant"}
                  </p>
                  <p className="m-0 mt-0.5 font-mono text-[11px] text-[var(--issm-muted)]">
                    {ready ? "Ready to confirm" : item.admission_number}
                  </p>
                  <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                    <div className="min-w-0">
                      <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Programme</dt>
                      <dd className="m-0 truncate">{item.programme_name || item.snapshot_programme_name || "—"}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">University</dt>
                      <dd className="m-0 truncate">{universityLabel(item)}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Campus</dt>
                      <dd className="m-0 truncate">{confirmationCampusSnapshotLabel(item)}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Handover</dt>
                      <dd className="m-0">{ready ? "—" : handoverStatusLabel(item.handover_status)}</dd>
                    </div>
                  </dl>
                  <div className="mt-2">
                    {ready ? (
                      <AdmissionsStatusBadge label="Ready to confirm" tone="info" />
                    ) : (
                      <AdmissionsStatusBadge
                        domain="confirmation"
                        value={item.status}
                        tone={toneForConfirmationStatus(item.status)}
                      />
                    )}
                  </div>
                  <Button asChild size="sm" variant="outline" className="mt-3 h-11">
                    <Link href={href}>{ready ? "Open application" : "Open"}</Link>
                  </Button>
                </li>
              );
            })}
          >
            <thead className="border-b border-[var(--issm-line)] text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">
              <tr>
                <th className="px-2 py-2 font-semibold">Admission No.</th>
                <th className="px-2 py-2 font-semibold">Student</th>
                <th className="px-2 py-2 font-semibold">Campus</th>
                <th className="px-2 py-2 font-semibold">Awarding University</th>
                <th className="px-2 py-2 font-semibold">Programme</th>
                <th className="px-2 py-2 font-semibold">Intake</th>
                <th className="px-2 py-2 font-semibold">Confirmed Date</th>
                <th className="px-2 py-2 font-semibold">Handover Status</th>
                <th className="px-2 py-2 font-semibold">Academic Mapping</th>
                <th className="px-2 py-2 font-semibold">Handover Date</th>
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
                    <td className="px-2 py-3" data-campus-snapshot="true">
                      {confirmationCampusSnapshotLabel(item)}
                    </td>
                    <td className="px-2 py-3">{universityLabel(item)}</td>
                    <td className="px-2 py-3">
                      {item.programme_name || item.snapshot_programme_name || "—"}
                    </td>
                    <td className="px-2 py-3">{item.snapshot_intake_name || "—"}</td>
                    <td className="px-2 py-3">{ready ? "—" : formatDateTime(item.confirmed_at)}</td>
                    <td className="px-2 py-3">
                      {ready ? (
                        "—"
                      ) : (
                        <AdmissionsStatusBadge
                          label={handoverStatusLabel(item.handover_status)}
                          tone={toneForHandoverStatus(item.handover_status)}
                        />
                      )}
                    </td>
                    <td className="px-2 py-3">
                      {ready ? "—" : item.academic_mapping_summary || "—"}
                    </td>
                    <td className="px-2 py-3">
                      {ready
                        ? "—"
                        : formatDateTime(item.handover_completed_at)}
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
                          domain="confirmation"
                          value={item.status}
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
