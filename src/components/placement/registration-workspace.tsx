"use client";

import { useRouter } from "next/navigation";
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
  PlacementTablePagination,
  PLACEMENT_FILTER_SELECT,
  PLACEMENT_TD,
  PLACEMENT_TD_LAST,
  PLACEMENT_TH,
  PLACEMENT_TH_LAST,
  PLACEMENT_TR_BODY,
  PLACEMENT_TR_HEAD,
} from "@/components/placement/placement-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
  const driveId = String(drive.id);
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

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
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            router.push(
              hrefFor({
                page: 1,
                search: String(form.get("search") ?? ""),
                filter: String(form.get("filter") ?? "ALL"),
              }),
            );
          }}
        >
          <PlacementToolbar className="sm:grid sm:grid-cols-[1fr_180px_auto] sm:items-center">
            <Input
              name="search"
              defaultValue={search}
              placeholder="Search student name or register number"
              className="h-10 rounded-[10px] border-[#E5E7EB] bg-white"
            />
            <select
              name="filter"
              defaultValue={filter}
              className={`${PLACEMENT_FILTER_SELECT} h-10 rounded-[10px] border-[#E5E7EB] bg-white`}
            >
              <option value="ALL">All</option>
              <option value="REGISTERED">Participating</option>
              <option value="NOT_INTERESTED">Not Interested</option>
            </select>
            <Button type="submit" variant="secondary" className="h-10 rounded-[10px]">
              Apply
            </Button>
          </PlacementToolbar>
        </form>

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
                <th className={PLACEMENT_TH}>Response</th>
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

        <PlacementTablePagination
          total={total}
          page={page}
          pageCount={pageCount}
          prevHref={hrefFor({ page: Math.max(1, page - 1) })}
          nextHref={hrefFor({ page: page + 1 })}
        />
      </PlacementStaffSurface>
    </div>
  );
}
