import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { driveWorkspaceHref } from "@/lib/placement/drive-workspace-nav";
import { PLACEMENTS_COMPANIES, PLACEMENTS_OFFERS } from "@/lib/placement/paths";
import { computePlacementRate } from "@/lib/placement/reports-query";
import type { PlacementReportDashboardSummary } from "@/lib/placement/reports-types";
import { requirePlacementOperator } from "@/server/authz/modules";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { listStudentOwnPlacementAssessments } from "@/server/services/placement/assessments";
import {
  readStudentOpenOpportunities,
  type StudentEligibleDriveRow,
} from "@/server/services/placement/registrations";
import { listStudentOwnPlacementSelectionStatus } from "@/server/services/placement/selection-stages";
import {
  loadCampusRegisteredStudentIds,
  loadCampusScopedIdentityIds,
  resolvePlacementSelectedCampusContext,
} from "@/server/services/placement/campus-scope";
import type {
  PlacementCompanyStatus,
  PlacementDriveStatus,
  PlacementStudentAssessmentItem,
  PlacementStudentSelectionItem,
} from "@/types/placement";

export type PlacementOverallPlacedRow = {
  offerId: string;
  studentId: string;
  studentName: string;
  registerNumber: string;
  department: string | null;
  companyId: string;
  companyName: string;
  driveId: string;
  driveTitle: string;
  offerLetterReceived: boolean;
  joiningStatus: string | null;
  resultId: string | null;
};

export type PlacementStaffSummary = {
  companyTotal: number;
  companyActive: number;
  drivesTotal: number;
  drivesOpen: number;
  drivesInProgress: number;
  drivesRegistrationClosed: number;
  drivesDraft: number;
  drivesCompleted: number;
  drivesCancelled: number;
  eligibleParticipation: number;
  registeredParticipation: number;
  presentParticipation: number;
  finalSelectedParticipation: number;
  notCleared: number;
  pendingResults: number;
  offersIssued: number;
  offerLettersReceived: number;
  acceptedOffers: number;
  awaitingJoining: number;
  joined: number;
  notJoined: number;
  uniqueStudentsWithAcceptedOffers: number;
  uniqueStudentsJoined: number;
  rates: PlacementReportDashboardSummary["rates"];
  loadError?: string;
};

export type PlacementStudentSummary = {
  openEligible: number;
  awaitingResponse: number;
  registered: number;
  notInterested: number;
  opportunities: StudentEligibleDriveRow[];
  assessments: PlacementStudentAssessmentItem[];
  selection: PlacementStudentSelectionItem[];
  loadError?: string;
  identityNotice?: string | null;
};

export type PlacementDashboardCompanyRow = {
  companyId: string;
  companyName: string;
  companyStatus: PlacementCompanyStatus;
  driveCount: number;
  activeDriveCount: number;
  candidates: number;
  participating: number;
  finalCleared: number;
  href: string;
};

export type PlacementDashboardActiveDriveRow = {
  driveId: string;
  companyName: string;
  role: string;
  status: "OPEN" | "IN_PROGRESS";
  participating: number;
  nextActivityLabel: string | null;
  nextActivityAt: string | null;
  href: string;
};

export type PlacementDashboardUpcomingRow = {
  driveId: string;
  companyName: string;
  role: string;
  activityLabel: string;
  activityAt: string;
  href: string;
};

export type PlacementDashboardAttentionItem = {
  id: string;
  label: string;
  detail: string;
  href: string;
};

export type PlacementStaffDashboard = {
  summary: PlacementStaffSummary;
  companies: PlacementDashboardCompanyRow[];
  activeHiring: PlacementDashboardActiveDriveRow[];
  upcoming: PlacementDashboardUpcomingRow[];
  needsAttention: PlacementDashboardAttentionItem[];
  placedRows: PlacementOverallPlacedRow[];
};

const emptyRates: PlacementReportDashboardSummary["rates"] = {
  offerAcceptanceRate: null,
  joiningConversionRate: null,
  uniqueStudentJoiningRate: null,
  registrationParticipationRate: null,
  attendanceParticipationRate: null,
  finalSelectionConversionRate: null,
};

const emptyStaff: PlacementStaffSummary = {
  companyTotal: 0,
  companyActive: 0,
  drivesTotal: 0,
  drivesOpen: 0,
  drivesInProgress: 0,
  drivesRegistrationClosed: 0,
  drivesDraft: 0,
  drivesCompleted: 0,
  drivesCancelled: 0,
  eligibleParticipation: 0,
  registeredParticipation: 0,
  presentParticipation: 0,
  finalSelectedParticipation: 0,
  notCleared: 0,
  pendingResults: 0,
  offersIssued: 0,
  offerLettersReceived: 0,
  acceptedOffers: 0,
  awaitingJoining: 0,
  joined: 0,
  notJoined: 0,
  uniqueStudentsWithAcceptedOffers: 0,
  uniqueStudentsJoined: 0,
  rates: emptyRates,
};

const emptyStudent: PlacementStudentSummary = {
  openEligible: 0,
  awaitingResponse: 0,
  registered: 0,
  notInterested: 0,
  opportunities: [],
  assessments: [],
  selection: [],
};

const emptyDashboard: PlacementStaffDashboard = {
  summary: emptyStaff,
  companies: [],
  activeHiring: [],
  upcoming: [],
  needsAttention: [],
  placedRows: [],
};

type Authed = Awaited<ReturnType<typeof createAuthenticatedServerClient>>;

const ROW_LIMIT = 5000;
const COMPANY_PREVIEW_LIMIT = 100;
const ACTIVE_HIRING_LIMIT = 8;
const UPCOMING_LIMIT = 6;
const ATTENTION_LIMIT = 8;
const DEADLINE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

async function countExact(
  supabase: Authed,
  table: string,
  institutionId: string,
  extra?: Record<string, string | number | boolean | null>,
  notNullColumn?: string,
): Promise<number> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let request: any = supabase
    .from(table)
    .select("id", { count: "exact", head: true })
    .eq("institution_id", institutionId);
  if (extra) {
    for (const [column, value] of Object.entries(extra)) {
      request = value === null ? request.is(column, null) : request.eq(column, value);
    }
  }
  if (notNullColumn) {
    request = request.not(notNullColumn, "is", null);
  }
  const { count, error } = await request;
  if (error) throw error;
  return count ?? 0;
}

async function countExactSafe(
  supabase: Authed,
  table: string,
  institutionId: string,
  extra?: Record<string, string | number | boolean | null>,
  notNullColumn?: string,
): Promise<number> {
  try {
    return await countExact(supabase, table, institutionId, extra, notNullColumn);
  } catch {
    return 0;
  }
}

function bump(map: Map<string, number>, key: string) {
  map.set(key, (map.get(key) ?? 0) + 1);
}

function driveCompanyName(
  embed:
    | { company_name?: string | null }
    | Array<{ company_name?: string | null }>
    | null
    | undefined,
) {
  if (Array.isArray(embed)) return embed[0]?.company_name?.trim() || "Company";
  return embed?.company_name?.trim() || "Company";
}

function nextDriveActivity(drive: {
  status: string;
  registration_deadline: string | null;
  drive_start_at: string | null;
  drive_end_at: string | null;
}): { label: string; at: string } | null {
  const now = Date.now();
  const candidates: Array<{ label: string; at: string }> = [];
  if (drive.registration_deadline) {
    candidates.push({ label: "Registration deadline", at: drive.registration_deadline });
  }
  if (drive.drive_start_at) {
    candidates.push({ label: "Drive start", at: drive.drive_start_at });
  }
  if (drive.drive_end_at) {
    candidates.push({ label: "Drive end", at: drive.drive_end_at });
  }
  const upcoming = candidates
    .filter((item) => Date.parse(item.at) >= now)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  if (upcoming[0]) return upcoming[0];
  if (drive.status === "IN_PROGRESS" && drive.drive_end_at) {
    return { label: "Drive end", at: drive.drive_end_at };
  }
  return null;
}

/**
 * Staff dashboard summary via head-count / id-only reads.
 * Avoids materializing full institution report facts on every dashboard load.
 */
export async function getPlacementStaffSummary(): Promise<PlacementStaffSummary> {
  const dashboard = await getPlacementStaffDashboard();
  return dashboard.summary;
}

/**
 * Placement Operations Command Center payload — summary KPIs plus operational lists.
 * Uses institution-scoped head counts and id-only row scans (not full report facts).
 */
export async function getPlacementStaffDashboard(): Promise<PlacementStaffDashboard> {
  if (!isPublicSupabaseConfigured()) {
    return {
      ...emptyDashboard,
      summary: { ...emptyStaff, loadError: "This page cannot be loaded right now. Try again later or contact your administrator." },
    };
  }
  try {
    const session = await requirePlacementOperator();
    const institutionId = session.user.institution_id;
    const supabase = await createAuthenticatedServerClient();
    const { campusId, campusCode } = await resolvePlacementSelectedCampusContext(session, {
      requireCode: true,
      supabase,
    });

    const isCampusFiltered = Boolean(campusId && campusCode);
    const campusOfferIds = new Set<string>();
    let campusRegScope: { registrationIds: Set<string>; studentIds: Set<string> } | null = null;
    let campusIdentityIds: Set<string> | null = null;

    if (campusId && campusCode) {
      const [regScope, identityIds, offerIdRows] = await Promise.all([
        loadCampusRegisteredStudentIds(supabase, institutionId, campusId),
        loadCampusScopedIdentityIds(supabase, institutionId, { campusId, campusCode }),
        supabase
          .from("placement_offers")
          .select("id")
          .eq("institution_id", institutionId)
          .eq("campus_id", campusId)
          .limit(ROW_LIMIT),
      ]);
      if (offerIdRows.error) throw offerIdRows.error;
      campusRegScope = regScope;
      campusIdentityIds = identityIds;
      for (const row of offerIdRows.data ?? []) {
        if (row.id) campusOfferIds.add(String(row.id));
      }
    }

    const regExtra: Record<string, string> = campusId
      ? { status: "REGISTERED", campus_id: campusId }
      : { status: "REGISTERED" };
    const offerBaseExtra: Record<string, string> | undefined = campusId
      ? { campus_id: campusId }
      : undefined;
    const acceptedOfferExtra: Record<string, string> = campusId
      ? { status: "ACCEPTED", campus_id: campusId }
      : { status: "ACCEPTED" };

    const [
      companyTotal,
      companyActive,
      drivesTotal,
      drivesOpen,
      drivesInProgress,
      drivesRegistrationClosed,
      drivesDraft,
      drivesCompleted,
      drivesCancelled,
      registeredParticipation,
      presentResult,
      finalSelectedResult,
      notClearedResult,
      offersIssued,
      offerLettersReceived,
      acceptedOffers,
      joiningStatusResult,
      acceptedStudentRows,
      joinedStudentRows,
      generations,
      companiesResult,
      drivesResult,
      registeredRows,
      presentRows,
      finalSelectedRows,
      joinedDriveRows,
      issuedOfferRows,
    ] = await Promise.all([
      countExact(supabase, "placement_companies", institutionId),
      countExact(supabase, "placement_companies", institutionId, { status: "ACTIVE" }),
      countExact(supabase, "placement_drives", institutionId),
      countExact(supabase, "placement_drives", institutionId, { status: "OPEN" }),
      countExact(supabase, "placement_drives", institutionId, { status: "IN_PROGRESS" }),
      countExact(supabase, "placement_drives", institutionId, {
        status: "REGISTRATION_CLOSED",
      }),
      countExact(supabase, "placement_drives", institutionId, { status: "DRAFT" }),
      countExact(supabase, "placement_drives", institutionId, { status: "COMPLETED" }),
      countExact(supabase, "placement_drives", institutionId, { status: "CANCELLED" }),
      countExact(supabase, "placement_registrations", institutionId, regExtra),
      isCampusFiltered
        ? supabase
            .from("placement_drive_attendance")
            .select("registration_id, student_id")
            .eq("institution_id", institutionId)
            .eq("status", "PRESENT")
            .limit(ROW_LIMIT)
        : countExact(supabase, "placement_drive_attendance", institutionId, { status: "PRESENT" }),
      isCampusFiltered
        ? supabase
            .from("placement_final_selection_results")
            .select("student_id")
            .eq("institution_id", institutionId)
            .eq("status", "SELECTED")
            .limit(ROW_LIMIT)
        : countExact(supabase, "placement_final_selection_results", institutionId, {
            status: "SELECTED",
          }),
      isCampusFiltered
        ? supabase
            .from("placement_final_selection_results")
            .select("student_id")
            .eq("institution_id", institutionId)
            .eq("status", "NOT_SELECTED")
            .limit(ROW_LIMIT)
        : countExact(supabase, "placement_final_selection_results", institutionId, {
            status: "NOT_SELECTED",
          }),
      countExact(supabase, "placement_offers", institutionId, offerBaseExtra, "published_at"),
      // Offer letters received — tries offer_letter_received_at first, falls back to 0 on error
      countExactSafe(supabase, "placement_offers", institutionId, offerBaseExtra, "offer_letter_received_at"),
      countExact(supabase, "placement_offers", institutionId, acceptedOfferExtra),
      isCampusFiltered
        ? supabase
            .from("placement_joinings")
            .select("offer_id, status")
            .eq("institution_id", institutionId)
            .limit(ROW_LIMIT)
        : Promise.all([
            countExact(supabase, "placement_joinings", institutionId, { status: "AWAITING_JOINING" }),
            countExact(supabase, "placement_joinings", institutionId, { status: "JOINED" }),
            countExact(supabase, "placement_joinings", institutionId, { status: "NOT_JOINED" }),
          ]),
      (() => {
        let req = supabase
          .from("placement_offers")
          .select("student_id")
          .eq("institution_id", institutionId)
          .eq("status", "ACCEPTED");
        if (campusId) req = req.eq("campus_id", campusId);
        return req.limit(ROW_LIMIT);
      })(),
      supabase
        .from("placement_joinings")
        .select("student_id, offer_id")
        .eq("institution_id", institutionId)
        .eq("status", "JOINED")
        .limit(ROW_LIMIT),
      supabase
        .from("placement_eligibility_generations")
        .select("drive_id, rule_version")
        .eq("institution_id", institutionId)
        .order("rule_version", { ascending: false })
        .limit(ROW_LIMIT),
      supabase
        .from("placement_companies")
        .select("id, company_name, status, updated_at")
        .eq("institution_id", institutionId)
        .order("updated_at", { ascending: false })
        .limit(COMPANY_PREVIEW_LIMIT),
      supabase
        .from("placement_drives")
        .select(
          "id, company_id, title, job_role, status, registration_deadline, drive_start_at, drive_end_at, placement_companies!placement_drives_company_id_fkey(company_name)",
        )
        .eq("institution_id", institutionId)
        .limit(ROW_LIMIT),
      (() => {
        let req = supabase
          .from("placement_registrations")
          .select("drive_id")
          .eq("institution_id", institutionId)
          .eq("status", "REGISTERED");
        if (campusId) req = req.eq("campus_id", campusId);
        return req.limit(ROW_LIMIT);
      })(),
      supabase
        .from("placement_drive_attendance")
        .select("drive_id, registration_id, student_id")
        .eq("institution_id", institutionId)
        .eq("status", "PRESENT")
        .limit(ROW_LIMIT),
      supabase
        .from("placement_final_selection_results")
        .select("drive_id, student_id")
        .eq("institution_id", institutionId)
        .eq("status", "SELECTED")
        .limit(ROW_LIMIT),
      supabase
        .from("placement_joinings")
        .select("drive_id, offer_id")
        .eq("institution_id", institutionId)
        .eq("status", "JOINED")
        .limit(ROW_LIMIT),
      (() => {
        let req = supabase
          .from("placement_offers")
          .select("drive_id")
          .eq("institution_id", institutionId)
          .not("published_at", "is", null);
        if (campusId) req = req.eq("campus_id", campusId);
        return req.limit(ROW_LIMIT);
      })(),
    ]);

    const presentParticipation =
      typeof presentResult === "number"
        ? presentResult
        : (() => {
            if (presentResult.error) throw presentResult.error;
            return (presentResult.data ?? []).filter(
              (row) =>
                campusRegScope?.registrationIds.has(String(row.registration_id ?? "")) ||
                campusIdentityIds?.has(String(row.student_id ?? "")),
            ).length;
          })();
    const finalSelectedParticipation =
      typeof finalSelectedResult === "number"
        ? finalSelectedResult
        : (() => {
            if (finalSelectedResult.error) throw finalSelectedResult.error;
            return (finalSelectedResult.data ?? []).filter((row) =>
              campusIdentityIds?.has(String(row.student_id ?? "")),
            ).length;
          })();
    const notCleared =
      typeof notClearedResult === "number"
        ? notClearedResult
        : (() => {
            if (notClearedResult.error) throw notClearedResult.error;
            return (notClearedResult.data ?? []).filter((row) =>
              campusIdentityIds?.has(String(row.student_id ?? "")),
            ).length;
          })();
    const [awaitingJoining, joined, notJoined] = Array.isArray(joiningStatusResult)
      ? joiningStatusResult
      : (() => {
          if (joiningStatusResult.error) throw joiningStatusResult.error;
          let awaiting = 0;
          let joinedCount = 0;
          let notJoinedCount = 0;
          for (const row of joiningStatusResult.data ?? []) {
            if (!campusOfferIds.has(String(row.offer_id ?? ""))) continue;
            if (row.status === "AWAITING_JOINING") awaiting += 1;
            else if (row.status === "JOINED") joinedCount += 1;
            else if (row.status === "NOT_JOINED") notJoinedCount += 1;
          }
          return [awaiting, joinedCount, notJoinedCount] as const;
        })();

    if (acceptedStudentRows.error) throw acceptedStudentRows.error;
    if (joinedStudentRows.error) throw joinedStudentRows.error;
    if (generations.error) throw generations.error;
    if (companiesResult.error) throw companiesResult.error;
    if (drivesResult.error) throw drivesResult.error;
    if (registeredRows.error) throw registeredRows.error;
    if (presentRows.error) throw presentRows.error;
    if (finalSelectedRows.error) throw finalSelectedRows.error;
    if (joinedDriveRows.error) throw joinedDriveRows.error;
    if (issuedOfferRows.error) throw issuedOfferRows.error;

    const latestVersionByDrive = new Map<string, number>();
    for (const row of generations.data ?? []) {
      const driveId = String(row.drive_id);
      if (!latestVersionByDrive.has(driveId)) {
        latestVersionByDrive.set(driveId, Number(row.rule_version));
      }
    }

    const eligibleByDrive = new Map<string, number>();
    const eligibleCounts = await Promise.all(
      [...latestVersionByDrive.entries()].map(async ([driveId, ruleVersion]) => {
        if (isCampusFiltered) {
          const { data: snapRows, error: snapErr } = await supabase
            .from("placement_eligibility_snapshots")
            .select("student_id")
            .eq("institution_id", institutionId)
            .eq("drive_id", driveId)
            .eq("rule_version", ruleVersion)
            .eq("eligible", true)
            .limit(ROW_LIMIT);
          if (snapErr) throw snapErr;
          const scopedCount = (snapRows ?? []).filter((row) =>
            campusIdentityIds?.has(String(row.student_id ?? "")),
          ).length;
          return [driveId, scopedCount] as const;
        }
        const count = await countExact(supabase, "placement_eligibility_snapshots", institutionId, {
          drive_id: driveId,
          rule_version: ruleVersion,
          eligible: true,
        });
        return [driveId, count] as const;
      }),
    );
    for (const [driveId, count] of eligibleCounts) {
      eligibleByDrive.set(driveId, count);
    }
    const eligibleParticipation = [...eligibleByDrive.values()].reduce((sum, n) => sum + n, 0);

    const registeredByDrive = new Map<string, number>();
    for (const row of registeredRows.data ?? []) bump(registeredByDrive, String(row.drive_id));
    const presentByDrive = new Map<string, number>();
    for (const row of presentRows.data ?? []) {
      if (
        isCampusFiltered &&
        !campusRegScope?.registrationIds.has(String(row.registration_id ?? "")) &&
        !campusIdentityIds?.has(String(row.student_id ?? ""))
      ) {
        continue;
      }
      bump(presentByDrive, String(row.drive_id));
    }
    const finalByDrive = new Map<string, number>();
    for (const row of finalSelectedRows.data ?? []) {
      if (isCampusFiltered && !campusIdentityIds?.has(String(row.student_id ?? ""))) {
        continue;
      }
      bump(finalByDrive, String(row.drive_id));
    }
    const joinedByDrive = new Map<string, number>();
    for (const row of joinedDriveRows.data ?? []) {
      if (isCampusFiltered && !campusOfferIds.has(String(row.offer_id ?? ""))) {
        continue;
      }
      bump(joinedByDrive, String(row.drive_id));
    }
    const offersByDrive = new Map<string, number>();
    for (const row of issuedOfferRows.data ?? []) bump(offersByDrive, String(row.drive_id));

    const uniqueStudentsWithAcceptedOffers = new Set(
      (acceptedStudentRows.data ?? []).map((row) => String(row.student_id)),
    ).size;
    const uniqueStudentsJoined = new Set(
      (joinedStudentRows.data ?? [])
        .filter((row) => !isCampusFiltered || campusOfferIds.has(String(row.offer_id ?? "")))
        .map((row) => String(row.student_id)),
    ).size;

    // pendingResults: registered students without a published final disposition (approx)
    const pendingResults = Math.max(0, registeredParticipation - finalSelectedParticipation - notCleared);

    const summary: PlacementStaffSummary = {
      companyTotal,
      companyActive,
      drivesTotal,
      drivesOpen,
      drivesInProgress,
      drivesRegistrationClosed,
      drivesDraft,
      drivesCompleted,
      drivesCancelled,
      eligibleParticipation,
      registeredParticipation,
      presentParticipation,
      finalSelectedParticipation,
      notCleared,
      pendingResults,
      offersIssued,
      offerLettersReceived,
      acceptedOffers,
      awaitingJoining,
      joined,
      notJoined,
      uniqueStudentsWithAcceptedOffers,
      uniqueStudentsJoined,
      rates: {
        offerAcceptanceRate: computePlacementRate(acceptedOffers, offersIssued),
        joiningConversionRate: computePlacementRate(joined, acceptedOffers),
        uniqueStudentJoiningRate: computePlacementRate(
          uniqueStudentsJoined,
          uniqueStudentsWithAcceptedOffers,
        ),
        registrationParticipationRate: computePlacementRate(
          registeredParticipation,
          eligibleParticipation,
        ),
        attendanceParticipationRate: computePlacementRate(
          presentParticipation,
          registeredParticipation,
        ),
        finalSelectionConversionRate: computePlacementRate(
          finalSelectedParticipation,
          presentParticipation,
        ),
      },
    };

    type DriveRow = {
      id: string;
      company_id: string;
      title: string | null;
      job_role: string | null;
      status: PlacementDriveStatus;
      registration_deadline: string | null;
      drive_start_at: string | null;
      drive_end_at: string | null;
      placement_companies?:
        | { company_name?: string | null }
        | Array<{ company_name?: string | null }>
        | null;
    };

    const drives = (drivesResult.data ?? []) as DriveRow[];
    const companyAgg = new Map<
      string,
      {
        driveCount: number;
        activeDriveCount: number;
        candidates: number;
        participating: number;
        finalCleared: number;
      }
    >();

    for (const drive of drives) {
      const companyId = String(drive.company_id);
      const bucket = companyAgg.get(companyId) ?? {
        driveCount: 0,
        activeDriveCount: 0,
        candidates: 0,
        participating: 0,
        finalCleared: 0,
      };
      bucket.driveCount += 1;
      if (drive.status === "OPEN" || drive.status === "IN_PROGRESS") {
        bucket.activeDriveCount += 1;
      }
      bucket.candidates += eligibleByDrive.get(String(drive.id)) ?? 0;
      bucket.participating += registeredByDrive.get(String(drive.id)) ?? 0;
      bucket.finalCleared += finalByDrive.get(String(drive.id)) ?? 0;
      companyAgg.set(companyId, bucket);
    }

    const companies: PlacementDashboardCompanyRow[] = (companiesResult.data ?? []).map((row) => {
      const metrics = companyAgg.get(String(row.id)) ?? {
        driveCount: 0,
        activeDriveCount: 0,
        candidates: 0,
        participating: 0,
        finalCleared: 0,
      };
      return {
        companyId: String(row.id),
        companyName: String(row.company_name),
        companyStatus: row.status as PlacementCompanyStatus,
        driveCount: metrics.driveCount,
        activeDriveCount: metrics.activeDriveCount,
        candidates: metrics.candidates,
        participating: metrics.participating,
        finalCleared: metrics.finalCleared,
        href: `${PLACEMENTS_COMPANIES}/${row.id}`,
      };
    });

    const activeHiring: PlacementDashboardActiveDriveRow[] = drives
      .filter((drive) => drive.status === "OPEN" || drive.status === "IN_PROGRESS")
      .map((drive) => {
        const next = nextDriveActivity(drive);
        return {
          driveId: String(drive.id),
          companyName: driveCompanyName(drive.placement_companies),
          role: (drive.job_role || drive.title || "Role").trim(),
          status: drive.status as "OPEN" | "IN_PROGRESS",
          participating: registeredByDrive.get(String(drive.id)) ?? 0,
          nextActivityLabel: next?.label ?? null,
          nextActivityAt: next?.at ?? null,
          href: driveWorkspaceHref(String(drive.id), "overview"),
        };
      })
      .sort((a, b) => {
        const aAt = a.nextActivityAt ? Date.parse(a.nextActivityAt) : Number.POSITIVE_INFINITY;
        const bAt = b.nextActivityAt ? Date.parse(b.nextActivityAt) : Number.POSITIVE_INFINITY;
        return aAt - bAt;
      })
      .slice(0, ACTIVE_HIRING_LIMIT);

    const now = Date.now();
    const upcoming: PlacementDashboardUpcomingRow[] = drives
      .flatMap((drive) => {
        const events: PlacementDashboardUpcomingRow[] = [];
        const companyName = driveCompanyName(drive.placement_companies);
        const role = (drive.job_role || drive.title || "Role").trim();
        const href = driveWorkspaceHref(String(drive.id), "overview");
        const push = (label: string, at: string | null) => {
          if (!at) return;
          const ts = Date.parse(at);
          if (!Number.isFinite(ts) || ts < now) return;
          events.push({
            driveId: String(drive.id),
            companyName,
            role,
            activityLabel: label,
            activityAt: at,
            href,
          });
        };
        if (drive.status === "OPEN" || drive.status === "REGISTRATION_CLOSED") {
          push("Registration deadline", drive.registration_deadline);
        }
        if (drive.status !== "CANCELLED" && drive.status !== "COMPLETED") {
          push("Drive start", drive.drive_start_at);
          push("Drive end", drive.drive_end_at);
        }
        return events;
      })
      .sort((a, b) => Date.parse(a.activityAt) - Date.parse(b.activityAt))
      .slice(0, UPCOMING_LIMIT);

    const needsAttention: PlacementDashboardAttentionItem[] = [];
    for (const drive of drives) {
      const driveId = String(drive.id);
      const participating = registeredByDrive.get(driveId) ?? 0;
      const present = presentByDrive.get(driveId) ?? 0;
      const finalCleared = finalByDrive.get(driveId) ?? 0;
      const issued = offersByDrive.get(driveId) ?? 0;
      const companyName = driveCompanyName(drive.placement_companies);
      const role = (drive.job_role || drive.title || "Role").trim();

      if (drive.status === "OPEN" && participating === 0) {
        needsAttention.push({
          id: `open-empty-${driveId}`,
          label: "No participation yet",
          detail: `${companyName} · ${role}`,
          href: driveWorkspaceHref(driveId, "registrations"),
        });
      }

      if (drive.status === "OPEN" && drive.registration_deadline) {
        const deadline = Date.parse(drive.registration_deadline);
        if (
          Number.isFinite(deadline) &&
          deadline >= now &&
          deadline - now <= DEADLINE_WINDOW_MS
        ) {
          needsAttention.push({
            id: `deadline-${driveId}`,
            label: "Registration deadline approaching",
            detail: `${companyName} · ${role}`,
            href: driveWorkspaceHref(driveId, "overview"),
          });
        }
      }

      const started =
        drive.status === "IN_PROGRESS" ||
        (drive.drive_start_at != null && Date.parse(drive.drive_start_at) <= now);
      if (
        started &&
        drive.status !== "CANCELLED" &&
        drive.status !== "DRAFT" &&
        participating > 0 &&
        present === 0
      ) {
        needsAttention.push({
          id: `attendance-${driveId}`,
          label: "Attendance not marked",
          detail: `${companyName} · ${role}`,
          href: driveWorkspaceHref(driveId, "attendance"),
        });
      }

      if (
        (drive.status === "IN_PROGRESS" || drive.status === "COMPLETED") &&
        finalCleared > 0 &&
        issued === 0
      ) {
        needsAttention.push({
          id: `offers-${driveId}`,
          label: "Offers awaiting processing",
          detail: `${companyName} · ${finalCleared} final cleared`,
          href: driveWorkspaceHref(driveId, "offers"),
        });
      }
    }

    if (awaitingJoining > 0) {
      needsAttention.push({
        id: "awaiting-joining",
        label: "Joining confirmation pending",
        detail: `${awaitingJoining} awaiting joining`,
        href: PLACEMENTS_OFFERS,
      });
    }

    // Build driveInfoById map for placed rows lookup
    type DriveInfoEntry = { title: string; companyName: string; companyId: string };
    const driveInfoById = new Map<string, DriveInfoEntry>();
    for (const drive of drives) {
      driveInfoById.set(String(drive.id), {
        title: (drive.job_role || drive.title || "—").trim(),
        companyName: driveCompanyName(drive.placement_companies),
        companyId: String(drive.company_id),
      });
    }

    // Load overall placed rows (ACCEPTED offers with student + drive + company + joining)
    const PLACED_ROWS_LIMIT = 500;
    let placedRows: PlacementOverallPlacedRow[] = [];
    try {
      let aoReq = supabase
        .from("placement_offers")
        .select(
          "id, student_id, drive_id, company_id, final_selection_result_id, offer_letter_received_at, offer_letter_reference",
        )
        .eq("institution_id", institutionId)
        .eq("status", "ACCEPTED");
      if (campusId) aoReq = aoReq.eq("campus_id", campusId);
      const { data: aoOffers, error: aoErr } = await aoReq.limit(PLACED_ROWS_LIMIT);

      if (!aoErr && aoOffers && aoOffers.length > 0) {
        const aoIds = aoOffers.map((o) => String(o.id));
        const aoStudentIds = [...new Set(aoOffers.map((o) => String(o.student_id)))];

        const [joiningsPlaced, profilesPlaced, qualsPlaced] = await Promise.all([
          supabase
            .from("placement_joinings")
            .select("offer_id, status")
            .in("offer_id", aoIds)
            .eq("institution_id", institutionId),
          supabase
            .from("student_profiles")
            .select("id, full_name, register_number")
            .in("id", aoStudentIds)
            .eq("institution_id", institutionId),
          supabase
            .from("placement_student_qualifications")
            .select("student_id, specialization")
            .in("student_id", aoStudentIds)
            .eq("institution_id", institutionId),
        ]);

        const profileById = new Map(
          (profilesPlaced.data ?? []).map((p) => [
            String(p.id),
            {
              fullName: String(p.full_name ?? "—"),
              registerNumber: String(p.register_number ?? "—"),
            },
          ]),
        );
        const deptByStudent = new Map(
          (qualsPlaced.data ?? []).map((q) => [
            String(q.student_id),
            (q.specialization as string | null) ?? null,
          ]),
        );
        const joiningByOffer = new Map(
          (joiningsPlaced.data ?? []).map((j) => [
            String(j.offer_id),
            (j.status as string | null) ?? null,
          ]),
        );

        placedRows = aoOffers.map((offer) => {
          const offerId = String(offer.id);
          const studentId = String(offer.student_id);
          const driveId = String(offer.drive_id);
          const driveInfo = driveInfoById.get(driveId);
          const profile = profileById.get(studentId) ?? { fullName: "—", registerNumber: "—" };
          const offerAny = offer as Record<string, unknown>;
          const offerLetterReceived = Boolean(
            offerAny.offer_letter_received_at ?? offerAny.offer_letter_reference,
          );
          return {
            offerId,
            studentId,
            studentName: profile.fullName,
            registerNumber: profile.registerNumber,
            department: deptByStudent.get(studentId) ?? null,
            companyId: driveInfo?.companyId ?? String(offer.company_id),
            companyName: driveInfo?.companyName ?? "—",
            driveId,
            driveTitle: driveInfo?.title ?? "—",
            offerLetterReceived,
            joiningStatus: joiningByOffer.get(offerId) ?? null,
            resultId: offer.final_selection_result_id
              ? String(offer.final_selection_result_id)
              : null,
          };
        });
      }
    } catch {
      // Non-fatal: placed rows are supplemental
      placedRows = [];
    }

    return {
      summary,
      companies,
      activeHiring,
      upcoming,
      needsAttention: needsAttention.slice(0, ATTENTION_LIMIT),
      placedRows,
    };
  } catch (error) {
    return {
      ...emptyDashboard,
      placedRows: [],
      summary: {
        ...emptyStaff,
        loadError: isAppError(error)
          ? error.safeMessage
          : "Placement summary could not be loaded.",
      },
    };
  }
}

export async function getPlacementStudentSummary(): Promise<PlacementStudentSummary> {
  if (!isPublicSupabaseConfigured()) {
    return { ...emptyStudent, loadError: "This page cannot be loaded right now. Try again later or contact your administrator." };
  }
  try {
    const [opportunityRead, assessments, selection] = await Promise.all([
      readStudentOpenOpportunities(),
      listStudentOwnPlacementAssessments(),
      listStudentOwnPlacementSelectionStatus(),
    ]);
    const opportunities = opportunityRead.rows;
    return {
      openEligible: opportunities.length,
      awaitingResponse: opportunities.filter((row) => !row.existing_response).length,
      registered: opportunities.filter((row) => row.existing_response === "REGISTERED").length,
      notInterested: opportunities.filter((row) => row.existing_response === "NOT_INTERESTED")
        .length,
      opportunities,
      assessments,
      selection,
      identityNotice: opportunityRead.identityNotice,
    };
  } catch (error) {
    return {
      ...emptyStudent,
      loadError: isAppError(error) ? error.safeMessage : "Your Placement summary could not be loaded.",
    };
  }
}
