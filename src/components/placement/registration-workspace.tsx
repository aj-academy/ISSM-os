"use client";

import { useRouter } from "next/navigation";
import {
  PlacementEmptyState,
  PlacementSectionHeading,
  PlacementSummaryStats,
} from "@/components/placement/placement-ui";
import { PlacementRegistrationStatusBadge } from "@/components/placement/placement-status-badge";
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
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { PlacementRegistrationStatus } from "@/types/placement";
import { ACADEMICS_PLACEMENT_DRIVES } from "@/lib/placement/paths";

type RegistrationRow = {
  id: string;
  drive_id: string;
  student_id: string;
  status: PlacementRegistrationStatus;
  responded_at: string;
  eligibility_generation_id: string;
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
    },
    {
      label: "Registered (on this page)",
      value: registeredOnPage,
    },
    {
      label: "Not interested (on this page)",
      value: notInterestedOnPage,
    },
  ];

  return (
    <div className="space-y-6">
      {loadError ? (
        <Card>
          <CardHeader>
            <CardTitle>Unable to load registrations</CardTitle>
            <CardDescription>{loadError}</CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      <div className="space-y-3">
        <p className="text-sm text-[var(--issm-muted)]">
          Monitoring is read-only for Placement operators (Placement Head and Placement
          Coordinator). Student responses are recorded through the Placement registration RPC —
          this screen does not change responses.
        </p>
        <PlacementSummaryStats items={summaryItems} />
      </div>

      <Card>
        <CardHeader>
          <PlacementSectionHeading
            title="Registrations"
            description="Registered and not interested responses for this drive. Page counts below are for the current page only."
          />
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            className="grid gap-3 sm:grid-cols-[1fr_180px_auto]"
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
            <Input
              name="search"
              defaultValue={search}
              placeholder="Search student name or register number"
            />
            <select
              name="filter"
              defaultValue={filter}
              className={PLACEMENT_FILTER_SELECT}
            >
              <option value="ALL">All responses</option>
              <option value="REGISTERED">Registered</option>
              <option value="NOT_INTERESTED">Not interested</option>
            </select>
            <Button type="submit" variant="secondary">
              Apply
            </Button>
          </form>

          {configured && rows.length === 0 && !loadError ? (
            <PlacementEmptyState
              title={
                search || filter !== "ALL"
                  ? "No matching responses"
                  : "No student responses yet"
              }
              description={
                search || filter !== "ALL"
                  ? "No records match this filter. Clear search or switch the response filter."
                  : "No student responses have been recorded for this drive yet."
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
                    <td className={PLACEMENT_TD}>{row.student_profiles?.full_name || "—"}</td>
                    <td className={PLACEMENT_TD}>
                      <PlacementRegistrationStatusBadge status={row.status} />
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
        </CardContent>
      </Card>
    </div>
  );
}
