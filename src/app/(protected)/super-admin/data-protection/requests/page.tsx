import { Suspense } from "react";
import { DataProtectionRequestsWorkspace } from "@/components/super-admin/data-protection-requests-workspace";
import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import {
  parseDeletionBatchList,
  parseDeletionRequestList,
} from "@/lib/data-protection/deletion-requests";
import { isAppError } from "@/lib/errors/app-error";
import { guardCanonicalGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import {
  listDeletionRequestBatches,
  listDeletionRequestsForDataProtection,
} from "@/server/services/data-protection/deletion-requests";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  if (Array.isArray(value)) return value[0];
  return value;
}

const EMPTY = parseDeletionRequestList({
  code: "OK",
  summary: { pending: 0, approved: 0, rejected: 0, cancelled: 0, total: 0 },
  total: 0,
  limit: 25,
  offset: 0,
  items: [],
  institutions: [],
  requesters: [],
  viewerIsGlobalSuperAdmin: true,
});

const EMPTY_BATCHES = parseDeletionBatchList({
  code: "OK",
  total: 0,
  limit: 25,
  offset: 0,
  items: [],
  viewerIsGlobalSuperAdmin: true,
});

export default async function DataProtectionRequestsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const session = await guardCanonicalGlobalSuperAdminRoute();
  const params = await searchParams;
  const page = Math.max(1, Number(first(params.page) ?? "1") || 1);
  const pageSize = 25;
  const statusRaw = first(params.status);
  const sortRaw = first(params.sort);
  const recordTypeRaw = first(params.recordType);
  const status =
    statusRaw === "PENDING" ||
    statusRaw === "APPROVED" ||
    statusRaw === "REJECTED" ||
    statusRaw === "CANCELLED"
      ? statusRaw
      : "ALL";
  const sort =
    sortRaw === "requested_asc" || sortRaw === "reference" ? sortRaw : "requested_desc";
  const recordType = recordTypeRaw === "ADMISSIONS_LEAD" ? recordTypeRaw : "ALL";
  const institution = first(params.institution);
  const requester = first(params.requester);
  const search = first(params.q)?.trim() || undefined;

  let initial = EMPTY;
  let batches = EMPTY_BATCHES;
  let loadError: string | undefined;
  try {
    const [requests, pendingBatches] = await Promise.all([
      listDeletionRequestsForDataProtection({
        search,
        institutionId: institution && institution !== "ALL" ? institution : undefined,
        requesterId: requester && requester !== "ALL" ? requester : undefined,
        requestedFrom: first(params.from) || undefined,
        requestedTo: first(params.to) || undefined,
        status,
        recordType,
        sort,
        limit: pageSize,
        offset: (page - 1) * pageSize,
      }),
      listDeletionRequestBatches({
        search,
        institutionId: institution && institution !== "ALL" ? institution : undefined,
        status: "PENDING",
        limit: 25,
        offset: 0,
        mode: "super-admin",
      }),
    ]);
    initial = requests;
    batches = pendingBatches;
  } catch (error) {
    loadError = isAppError(error)
      ? error.safeMessage
      : "Deletion requests could not be loaded.";
  }

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Deletion Requests"
      sidebarCurrent="data-protection-requests"
      description="Review and decide deletion review requests for soft-deleted Admissions leads. Permanent deletion is not available in this release."
    >
      <Suspense
        fallback={
          <p className="rounded-[12px] border border-[var(--issm-line)] bg-white px-4 py-8 text-center text-sm text-muted-foreground">
            Loading deletion requests…
          </p>
        }
      >
        <DataProtectionRequestsWorkspace
          initial={initial}
          batches={batches}
          loadError={loadError}
          page={page}
          pageSize={pageSize}
        />
      </Suspense>
    </GlobalSuperAdminPageShell>
  );
}
