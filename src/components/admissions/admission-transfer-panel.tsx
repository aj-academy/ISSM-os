import { Building2, History, MapPin } from "lucide-react";
import {
  TransferCampusLauncher,
  type TransferCampusTarget,
} from "@/components/academic/transfer-campus-modal";
import {
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsSectionCard,
} from "@/components/admissions/ui";
import { confirmationCampusSnapshotLabel } from "@/server/services/admissions/admission-confirmations";
import {
  listStudentCampusTransferHistory,
  listTransferTargetCampuses,
  sessionMayInitiateAdmissionsCampusTransfer,
  type CampusTransferHistoryRow,
} from "@/server/services/campuses/transfer";
import {
  getStudentCurrentCampusId,
  getStudentCurrentCampusLabel,
} from "@/server/services/campuses/transfer-display";
import type { ModuleRoleAssignment, RoleCode } from "@/types/roles";

const STATUS_LABEL: Record<CampusTransferHistoryRow["status"], string> = {
  READY_FOR_ALLOCATION: "Ready for allocation",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

function campusPair(name: string, code: string) {
  const campusName = name.trim();
  const campusCode = code.trim();
  if (campusName && campusCode) return `${campusName} (${campusCode})`;
  return campusName || campusCode || "—";
}

function formatWhen(value: string | null) {
  if (!value) return "—";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(year, (month ?? 1) - 1, day);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  }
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

export async function AdmissionTransferPanel({
  studentProfileId,
  studentName,
  snapshotCampusName,
  snapshotCampusCode,
  session,
}: {
  studentProfileId: string;
  studentName: string;
  snapshotCampusName?: string | null;
  snapshotCampusCode?: string | null;
  session: {
    roles: RoleCode[];
    moduleRoles: ModuleRoleAssignment[];
  };
}) {
  const canInitiate = sessionMayInitiateAdmissionsCampusTransfer(session);
  const originalAdmissionCampus = confirmationCampusSnapshotLabel({
    snapshot_campus_name: snapshotCampusName,
    snapshot_campus_code: snapshotCampusCode,
  });

  let currentCampusLabel = "Not assigned";
  let currentCampusId: string | null = null;
  let history: CampusTransferHistoryRow[] = [];
  let historyError: string | null = null;
  let targets: TransferCampusTarget[] = [];

  try {
    currentCampusId = await getStudentCurrentCampusId(studentProfileId);
    currentCampusLabel = await getStudentCurrentCampusLabel(studentProfileId);
  } catch {
    currentCampusLabel = "Not assigned";
    currentCampusId = null;
  }

  try {
    history = await listStudentCampusTransferHistory(studentProfileId);
  } catch {
    historyError = "Transfer history could not be loaded.";
  }

  if (canInitiate && currentCampusId) {
    try {
      targets = (await listTransferTargetCampuses(currentCampusId)).map((campus) => ({
        id: campus.id,
        name: campus.name,
        code: campus.code,
      }));
    } catch {
      targets = [];
    }
  }

  return (
    <AdmissionsSectionCard
      title="Campus transfer"
      description="Original admission campus stays on the confirmation. Current campus is the student's operational campus on the student profile (may remain Not assigned after handover until Academics assigns or transfers it)."
      actions={
        canInitiate ? (
          <TransferCampusLauncher
            studentProfileId={studentProfileId}
            studentName={studentName}
            currentCampusLabel={currentCampusLabel}
            targets={targets}
          />
        ) : null
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <article className="rounded-md border border-[var(--issm-line)] bg-white p-3">
          <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--issm-muted)]">
            <Building2 className="h-4 w-4" aria-hidden />
            Original Admission Campus
          </div>
          <p className="mt-1 text-[14px] font-semibold text-[var(--issm-ink)]">
            {originalAdmissionCampus}
          </p>
        </article>
        <article className="rounded-md border border-[var(--issm-line)] bg-white p-3">
          <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--issm-muted)]">
            <MapPin className="h-4 w-4" aria-hidden />
            Current Campus
          </div>
          <p className="mt-1 text-[14px] font-semibold text-[var(--issm-ink)]">{currentCampusLabel}</p>
          {currentCampusLabel === "Not assigned" ? (
            <p className="mt-1 text-[11px] text-[var(--issm-muted)]">
              No operational campus on the student profile yet. This does not undo handover.
            </p>
          ) : null}
        </article>
      </div>

      <div className="mt-4">
        <h3 className="mb-2 flex items-center gap-2 text-[13px] font-semibold text-[var(--issm-ink)]">
          <History className="h-4 w-4" aria-hidden />
          Transfer History
        </h3>
        {historyError ? (
          <AdmissionsErrorState title="Unable to load transfer history" description={historyError} />
        ) : history.length === 0 ? (
          <AdmissionsEmptyState
            title="No campus transfers"
            description="This student has no campus transfer history."
          />
        ) : (
          <AdmissionsDataTable>
            <thead>
              <tr>
                <th>From</th>
                <th>To</th>
                <th>Effective Date</th>
                <th>Reason</th>
                <th>Status</th>
                <th>Initiated By</th>
                <th>Completed At</th>
              </tr>
            </thead>
            <tbody>
              {history.map((row) => (
                <tr key={row.id}>
                  <td>{campusPair(row.fromCampusName, row.fromCampusCode)}</td>
                  <td>{campusPair(row.toCampusName, row.toCampusCode)}</td>
                  <td>{formatWhen(row.effectiveOn)}</td>
                  <td>{row.reason || "—"}</td>
                  <td>{STATUS_LABEL[row.status]}</td>
                  <td>{row.initiatedByName || "—"}</td>
                  <td>{formatWhen(row.completedAt)}</td>
                </tr>
              ))}
            </tbody>
          </AdmissionsDataTable>
        )}
      </div>
    </AdmissionsSectionCard>
  );
}
