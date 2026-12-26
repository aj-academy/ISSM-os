"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";

import { useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  ADMISSION_CONFIRMATION_STATUS_LABELS,
  ADMISSION_STUDENT_HANDOVER_STATUS_LABELS,
  type AdmissionConfirmationListItem,
  type AdmissionConfirmationStatus,
  type AdmissionStudentHandoverStatus,
} from "@/types/admissions";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import { ISSM_DATA_TABLE_PAGE_SIZES } from "@/lib/datatable/initialize-datatable";
import {
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsField,
  AdmissionsFilterBar,
  AdmissionsProcessDeskChrome,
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
  return formatDisplayDateTime(date);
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
  roleLabel: _roleLabel,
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

  const confirmationColumns = useMemo<IssmDataTableColumn<AdmissionConfirmationListItem>[]>(
    () => [
      {
        key: "admission_no",
        label: "Admission No.",
        getValue: (row) => (row.ready_application ? "" : row.admission_number),
      },
      {
        key: "student",
        label: "Student",
        getValue: (row) => row.applicant_name || row.snapshot_applicant_name || "",
      },
      {
        key: "campus",
        label: "Campus",
        getValue: (row) => confirmationCampusSnapshotLabel(row),
      },
      {
        key: "university",
        label: "Awarding University",
        getValue: (row) => universityLabel(row),
      },
      {
        key: "programme",
        label: "Programme",
        getValue: (row) => row.programme_name || row.snapshot_programme_name || "",
      },
      { key: "intake", label: "Intake", getValue: (row) => row.snapshot_intake_name ?? "" },
      {
        key: "confirmed",
        label: "Confirmed Date",
        getValue: (row) => (row.ready_application ? "" : row.confirmed_at ?? ""),
      },
      {
        key: "handover",
        label: "Handover Status",
        getValue: (row) =>
          row.ready_application ? "" : handoverStatusLabel(row.handover_status),
      },
      {
        key: "mapping",
        label: "Academic Mapping",
        getValue: (row) => (row.ready_application ? "" : row.academic_mapping_summary || ""),
      },
      {
        key: "handover_date",
        label: "Handover Date",
        getValue: (row) => (row.ready_application ? "" : row.handover_completed_at ?? ""),
      },
      {
        key: "enrollment",
        label: "Academic Enrollment",
        getValue: (row) => row.student_profile_id ?? "",
      },
      { key: "status", label: "Status", getValue: (row) => row.status },
      { key: "actions", label: "Action", sortable: false, getValue: () => "" },
    ],
    [],
  );

  return (
    <div className="max-w-full min-w-0 space-y-4 overflow-x-hidden">
      <AdmissionsProcessDeskChrome fallbackHref="/admissions/dashboard" />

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
            className="rounded-[2px]"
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
            className="rounded-[2px]"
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
        <Button type="submit" variant="outline" className="rounded-[2px]">
          Search
        </Button>
      </form>

      {!configured ? (
        <AdmissionsErrorState description="This page cannot be loaded right now. Try again later or contact your administrator." />
      ) : null}

      {loadError ? <AdmissionsErrorState description={loadError} /> : null}

      <AdmissionsSectionCard
        description={[
          `${items.length} record${items.length === 1 ? "" : "s"}`,
          status === "READY"
            ? "Applications with accepted offers ready for confirmation (pre-confirmation — not Ready for Academics)."
            : status
              ? `${ADMISSION_CONFIRMATION_STATUS_LABELS[status]} admission confirmations.`
              : "Admission confirmations for this institution.",
          handoverStatus
            ? `Handover: ${
                handoverStatus === "NONE"
                  ? "Not handed over"
                  : ADMISSION_STUDENT_HANDOVER_STATUS_LABELS[handoverStatus]
              }`
            : "",
          universityFilterLabel ?? "",
        ]
          .filter(Boolean)
          .join(" · ")}
      >
        {!configured || loadError ? null : items.length === 0 ? (
          <AdmissionsEmptyState
            title="No confirmed admissions match this filter"
            description="Try a different filter or confirm a ready application."
          />
        ) : (
          <IssmDataTable
            tableId="admissions-confirmed"
            mode="client"
            columnSort={false}
            rows={items}
            columns={confirmationColumns}
            getRowKey={(row) => row.id}
            defaultPageSize={25}
            pageSizeOptions={ISSM_DATA_TABLE_PAGE_SIZES}
            emptyMessage="No confirmed admissions match this filter."
            tableClassName="[&_table]:min-w-[1100px]"
            renderRow={(item) => {
              const ready = !!item.ready_application;
              const href = ready
                ? `/admissions/applications/${item.application_id}`
                : `/admissions/confirmed/${item.id}`;
              return (
                <>
                  <td className="font-mono text-[11px]">{ready ? "—" : item.admission_number}</td>
                  <td className="text-[12px] font-semibold">
                    {item.applicant_name || item.snapshot_applicant_name || "Applicant"}
                  </td>
                  <td className="text-[11px]" data-campus-snapshot="true">
                    {confirmationCampusSnapshotLabel(item)}
                  </td>
                  <td className="text-[11px]">{universityLabel(item)}</td>
                  <td className="text-[11px]">
                    {item.programme_name || item.snapshot_programme_name || "—"}
                  </td>
                  <td className="text-[11px]">{item.snapshot_intake_name || "—"}</td>
                  <td className="text-[11px]">
                    {ready ? "—" : formatDateTime(item.confirmed_at)}
                  </td>
                  <td>
                    {ready ? (
                      "—"
                    ) : (
                      <AdmissionsStatusBadge
                        label={handoverStatusLabel(item.handover_status)}
                        tone={toneForHandoverStatus(item.handover_status)}
                      />
                    )}
                  </td>
                  <td className="text-[11px]">
                    {ready ? "—" : item.academic_mapping_summary || "—"}
                  </td>
                  <td className="text-[11px]">
                    {ready ? "—" : formatDateTime(item.handover_completed_at)}
                  </td>
                  <td className="text-[11px]">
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
                  <td>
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
                  <td>
                    <Button
                      asChild
                      size="sm"
                      className="h-8 rounded-[2px] bg-[var(--issm-brand)] px-3 text-[11px] font-semibold text-white hover:bg-[var(--issm-brand-dark)]"
                    >
                      <Link href={href}>{ready ? "Open application" : "Open"}</Link>
                    </Button>
                  </td>
                </>
              );
            }}
          />
        )}
      </AdmissionsSectionCard>
    </div>
  );
}
