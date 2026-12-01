"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";

import { useRouter } from "next/navigation";
import { useMemo, useRef, useTransition } from "react";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn, IssmDataTableSortState } from "@/lib/datatable/initialize-datatable";
import { CandidatePicker } from "@/components/placement/candidate-picker";
import { Users } from "lucide-react";
import {
  PlacementEmptyState,
  PlacementPageHeader,
  PlacementSectionHeading,
  PlacementStaffSurface,
  PlacementSummaryStats,
  PlacementToolbar,
} from "@/components/placement/placement-ui";
import {
  PlacementRegistrationStatusBadge,
  PlacementStatusBadge,
} from "@/components/placement/placement-status-badge";
import {
  PLACEMENT_FILTER_SELECT,
  PLACEMENT_TD,
  PLACEMENT_TD_LAST,
} from "@/components/placement/placement-table";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import type { PlacementRegistrationStatus } from "@/types/placement";
import { ACADEMICS_PLACEMENT_DRIVES } from "@/lib/placement/paths";

type RegistrationRow = {
  id: string;
  drive_id: string;
  student_id: string;
  status: PlacementRegistrationStatus;
  responded_at: string;
  eligibility_generation_id: string | null;
  student_profiles?: {
    register_number: string;
    full_name: string;
  } | null;
};

export function RegistrationWorkspace({
  drive,
  rows,
  total,
  page,
  pageSize,
  search,
  filter,
  sort,
  configured,
  loadError,
  basePath = ACADEMICS_PLACEMENT_DRIVES,
}: {
  drive: Record<string, unknown>;
  rows: RegistrationRow[];
  total: number;
  page: number;
  pageSize: number;
  search: string;
  filter: string;
  sort: IssmDataTableSortState;
  configured: boolean;
  loadError?: string;
  basePath?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const driveId = String(drive.id);
  const responseFilterOptions = [
    { value: "ALL", label: "All responses" },
    { value: "REGISTERED", label: "Participating" },
    { value: "NOT_INTERESTED", label: "Not Interested" },
  ];

  const registeredOnPage = rows.filter((row) => row.status === "REGISTERED").length;
  const notInterestedOnPage = rows.filter((row) => row.status === "NOT_INTERESTED").length;

  const columns = useMemo<IssmDataTableColumn<RegistrationRow>[]>(
    () => [
      {
        key: "register_number",
        label: "Register no.",
        sortable: false,
        getValue: (row) => row.student_profiles?.register_number ?? "",
      },
      {
        key: "student",
        label: "Student",
        sortable: false,
        getValue: (row) => row.student_profiles?.full_name ?? "",
      },
      {
        key: "status",
        label: "Response",
        getValue: (row) => row.status,
      },
      {
        key: "responded_at",
        label: "Responded at",
        getValue: (row) => row.responded_at ?? "",
      },
    ],
    [],
  );

  function applyQuery(next: {
    page: number;
    pageSize: number;
    search: string;
    sort: IssmDataTableSortState;
    filter?: string;
  }) {
    const params = new URLSearchParams();
    if (next.page > 1) params.set("page", String(next.page));
    if (next.pageSize !== DEFAULT_PAGE_SIZE) params.set("pageSize", String(next.pageSize));
    const term = next.search.trim();
    if (term) params.set("search", term);
    const nextFilter = next.filter ?? filter;
    if (nextFilter && nextFilter !== "ALL") params.set("filter", nextFilter);
    if (next.sort) {
      params.set("sortKey", next.sort.key);
      params.set("sortDirection", next.sort.direction);
    }
    const qs = params.toString();
    const href = `${basePath}/${driveId}/registrations`;
    startTransition(() => {
      router.replace(qs ? `${href}?${qs}` : href, { scroll: false });
    });
  }

  function onServerQueryChange(query: {
    page: number;
    pageSize: number;
    search: string;
    sort: IssmDataTableSortState;
  }) {
    const run = () => applyQuery({ ...query, filter });
    if (query.search !== search) {
      if (searchTimer.current) clearTimeout(searchTimer.current);
      searchTimer.current = setTimeout(run, 250);
      return;
    }
    if (searchTimer.current) clearTimeout(searchTimer.current);
    run();
  }

  const summaryItems = [
    {
      label: "Total responses",
      value: total,
      icon: Users,
    },
    {
      label: "Participating (this page)",
      value: registeredOnPage,
      icon: Users,
    },
    {
      label: "Not interested (this page)",
      value: notInterestedOnPage,
    },
  ];

  const filtered = Boolean(search) || filter !== "ALL";

  return (
    <div className="space-y-6">
      {loadError ? (
        <PlacementEmptyState
          icon={Users}
          title="Unable to load registrations"
          description={loadError}
        />
      ) : null}

      <PlacementSummaryStats items={summaryItems} />

      <PlacementStaffSurface className="space-y-4">
        <PlacementPageHeader title="Participation" />
        <PlacementSectionHeading title="Participating roster" />
        {configured ? <CandidatePicker driveId={String(drive.id)} mode="participant" /> : null}
        <PlacementToolbar>
          <label className="text-sm">
            <span className="sr-only">Response</span>
            <select
              className={PLACEMENT_FILTER_SELECT}
              value={filter}
              aria-label="Response"
              onChange={(event) =>
                applyQuery({ page: 1, pageSize, search, sort, filter: event.target.value })
              }
            >
              {responseFilterOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </PlacementToolbar>

        {configured && rows.length === 0 && !loadError && !filtered ? (
          <PlacementEmptyState
            icon={Users}
            title="No students participating yet"
            description="Students appear here after they apply from the candidate pool."
          />
        ) : null}

        {configured && !loadError && (rows.length > 0 || filtered) ? (
          <div className="issm-placements-directory">
            <IssmDataTable
              tableId="placement-registrations"
              mode="server"
              rows={rows}
              columns={columns}
              getRowKey={(row) => row.id}
              serverTotal={total}
              serverPage={page}
              serverPageSize={pageSize}
              serverSearch={search}
              serverSort={sort}
              onServerQueryChange={onServerQueryChange}
              loading={pending}
              emptyMessage="No matching responses"
              searchPlaceholder="Search student name or register number"
              tableClassName="min-w-[680px]"
              renderRow={(row) => (
                <>
                  <td className={PLACEMENT_TD}>{row.student_profiles?.register_number || "—"}</td>
                  <td className={`${PLACEMENT_TD} font-medium text-[#102A43]`}>
                    {row.student_profiles?.full_name || "—"}
                  </td>
                  <td className={PLACEMENT_TD}>
                    {row.status === "REGISTERED" ? (
                      <PlacementStatusBadge label="Participating" tone="success" />
                    ) : (
                      <PlacementRegistrationStatusBadge status={row.status} />
                    )}
                  </td>
                  <td className={PLACEMENT_TD_LAST}>
                    {row.responded_at ? formatDisplayDateTime(row.responded_at) : "—"}
                  </td>
                </>
              )}
            />
          </div>
        ) : null}
      </PlacementStaffSurface>
    </div>
  );
}
