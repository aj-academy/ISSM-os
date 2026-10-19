"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import {
  DataTablePagination,
  DataTableSearch,
  TableHeaderFilter,
} from "@/components/data-table";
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
  PlacementTable,
  PLACEMENT_TD,
  PLACEMENT_TD_LAST,
  PLACEMENT_TH,
  PLACEMENT_TH_LAST,
  PLACEMENT_TR_BODY,
  PLACEMENT_TR_HEAD,
} from "@/components/placement/placement-table";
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
  configured: boolean;
  loadError?: string;
  basePath?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const driveId = String(drive.id);
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const responseFilterOptions = [
    { value: "REGISTERED", label: "Participating" },
    { value: "NOT_INTERESTED", label: "Not Interested" },
  ];

  const registeredOnPage = rows.filter((row) => row.status === "REGISTERED").length;
  const notInterestedOnPage = rows.filter((row) => row.status === "NOT_INTERESTED").length;

  function hrefFor(next: { page?: number; search?: string; filter?: string }) {
    const params = new URLSearchParams();
    params.set("page", String(next.page ?? page));
    params.set("pageSize", String(pageSize));
    params.set("search", next.search ?? search);
    params.set("filter", next.filter ?? filter);
    return `${basePath}/${driveId}/registrations?${params.toString()}`;
  }

  function navigate(next: { page?: number; search?: string; filter?: string }) {
    startTransition(() => {
      router.push(hrefFor(next));
    });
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
          <DataTableSearch
            key={`registration-search-${search}-${filter}`}
            value={search}
            loading={pending}
            label="Search roster"
            placeholder="Search student name or register number"
            onChange={(value) => navigate({ page: 1, search: value, filter })}
          />
        </PlacementToolbar>

        {configured && rows.length === 0 && !loadError ? (
          <PlacementEmptyState
            icon={Users}
            title={
              search || filter !== "ALL"
                ? "No matching responses"
                : "No students participating yet"
            }
            description={
              search || filter !== "ALL"
                ? "Try a different search or filter."
                : "Students appear here after they apply from the candidate pool."
            }
          />
        ) : null}

        {rows.length > 0 ? (
          <PlacementTable minWidth={680}>
            <thead>
              <tr className={PLACEMENT_TR_HEAD}>
                <th className={PLACEMENT_TH}>Register no.</th>
                <th className={PLACEMENT_TH}>Student</th>
                <th className={PLACEMENT_TH}>
                  <TableHeaderFilter
                    label="Response"
                    value={filter}
                    options={responseFilterOptions}
                    onChange={(value) => navigate({ page: 1, search, filter: value })}
                  />
                </th>
                <th className={PLACEMENT_TH_LAST}>Responded at</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className={PLACEMENT_TR_BODY}>
                  <td className={PLACEMENT_TD}>
                    {row.student_profiles?.register_number || "—"}
                  </td>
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
                    {row.responded_at ? new Date(row.responded_at).toLocaleString() : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </PlacementTable>
        ) : null}

        <DataTablePagination
          page={page}
          totalPages={pageCount}
          total={total}
          pending={pending}
          getPageHref={(nextPage) => hrefFor({ page: nextPage })}
        />
      </PlacementStaffSurface>
    </div>
  );
}
