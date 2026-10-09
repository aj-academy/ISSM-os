import {
  computePlacementRate,
  isDateInRange,
  isOfferIssued,
  resolveDriveReportDate,
} from "@/lib/placement/reports-query";
import type {
  PlacementCompanyReportRow,
  PlacementDriveReportRow,
  PlacementReportPeriodSummary,
  PlacementJourneyOfferSummary,
  PlacementReportDashboardSummary,
  PlacementReportFilters,
  PlacementStudentJourneyRow,
} from "@/lib/placement/reports-types";
import type {
  PlacementAssessmentOutcome,
  PlacementCompanyStatus,
  PlacementDriveStatus,
  PlacementJoiningStatus,
  PlacementOfferStatus,
} from "@/types/placement";

export type ReportCompanyFact = {
  id: string;
  company_name: string;
  status: PlacementCompanyStatus;
  institution_id: string;
};

export type ReportDriveFact = {
  id: string;
  institution_id: string;
  company_id: string;
  drive_code: string;
  title: string;
  job_role: string;
  job_location: string;
  status: PlacementDriveStatus;
  drive_start_at: string | null;
  created_at: string;
  updated_at: string;
};

export type ReportEligibilityGenerationFact = {
  drive_id: string;
  rule_version: number;
};

export type ReportEligibilitySnapshotFact = {
  drive_id: string;
  student_id: string;
  rule_version: number;
  eligible: boolean;
};

export type ReportRegistrationFact = {
  drive_id: string;
  student_id: string;
  status: "REGISTERED" | "NOT_INTERESTED";
};

export type ReportAttendanceFact = {
  drive_id: string;
  student_id: string;
  status: "PRESENT" | "ABSENT";
};

export type ReportFinalSelectionHeaderFact = {
  id: string;
  drive_id: string;
  status: "DRAFT" | "RESULTS_DRAFT" | "PUBLISHED" | "CLOSED";
};

export type ReportFinalSelectionResultFact = {
  final_selection_id: string;
  drive_id: string;
  student_id: string;
  status: "SELECTED" | "NOT_SELECTED" | "WAITLISTED" | "WITHDRAWN";
};

export type ReportOfferFact = {
  id: string;
  drive_id: string;
  company_id: string;
  student_id: string;
  status: PlacementOfferStatus;
  published_at: string | null;
  offer_date: string | null;
  expected_joining_date: string | null;
};

export type ReportJoiningFact = {
  id: string;
  offer_id: string;
  drive_id: string;
  company_id: string;
  student_id: string;
  status: PlacementJoiningStatus;
  actual_joining_date: string | null;
  finalized_at: string | null;
};

export type ReportAssessmentResultFact = {
  drive_id: string;
  student_id: string;
  outcome: PlacementAssessmentOutcome;
  assessment_status: string;
  updated_at: string;
};

export type ReportSelectionDecisionFact = {
  drive_id: string;
  student_id: string;
  decision: string;
  stage_sequence: number;
  stage_status: string;
};

export type ReportStudentProfileFact = {
  id: string;
  full_name: string;
  register_number: string;
  institution_id: string;
};

export type PlacementReportFacts = {
  companies: ReportCompanyFact[];
  drives: ReportDriveFact[];
  eligibilityGenerations: ReportEligibilityGenerationFact[];
  eligibilitySnapshots: ReportEligibilitySnapshotFact[];
  registrations: ReportRegistrationFact[];
  attendance: ReportAttendanceFact[];
  finalSelectionHeaders: ReportFinalSelectionHeaderFact[];
  finalSelectionResults: ReportFinalSelectionResultFact[];
  offers: ReportOfferFact[];
  joinings: ReportJoiningFact[];
  assessmentResults: ReportAssessmentResultFact[];
  selectionDecisions: ReportSelectionDecisionFact[];
  students: ReportStudentProfileFact[];
};

function authoritativeRuleVersionByDrive(
  generations: ReportEligibilityGenerationFact[],
): Map<string, number> {
  const map = new Map<string, number>();
  for (const row of generations) {
    const prev = map.get(row.drive_id);
    if (prev === undefined || row.rule_version > prev) {
      map.set(row.drive_id, row.rule_version);
    }
  }
  return map;
}

/** Unique eligible student IDs per drive using latest generation only. */
export function eligibleStudentsByDrive(facts: PlacementReportFacts): Map<string, Set<string>> {
  const latest = authoritativeRuleVersionByDrive(facts.eligibilityGenerations);
  const byDrive = new Map<string, Set<string>>();
  for (const snap of facts.eligibilitySnapshots) {
    const version = latest.get(snap.drive_id);
    if (version === undefined || snap.rule_version !== version) continue;
    if (!snap.eligible) continue;
    let set = byDrive.get(snap.drive_id);
    if (!set) {
      set = new Set();
      byDrive.set(snap.drive_id, set);
    }
    set.add(snap.student_id);
  }
  return byDrive;
}

function studentsByDriveStatus<T extends { drive_id: string; student_id: string; status: string }>(
  rows: T[],
  status: string,
): Map<string, Set<string>> {
  const byDrive = new Map<string, Set<string>>();
  for (const row of rows) {
    if (row.status !== status) continue;
    let set = byDrive.get(row.drive_id);
    if (!set) {
      set = new Set();
      byDrive.set(row.drive_id, set);
    }
    set.add(row.student_id);
  }
  return byDrive;
}

export function registeredStudentsByDrive(facts: PlacementReportFacts) {
  return studentsByDriveStatus(facts.registrations, "REGISTERED");
}

export function presentStudentsByDrive(facts: PlacementReportFacts) {
  return studentsByDriveStatus(facts.attendance, "PRESENT");
}

/** SELECTED results only when header is PUBLISHED or CLOSED. */
export function finalSelectedStudentsByDrive(facts: PlacementReportFacts): Map<string, Set<string>> {
  const publishable = new Set(
    facts.finalSelectionHeaders
      .filter((h) => h.status === "PUBLISHED" || h.status === "CLOSED")
      .map((h) => h.id),
  );
  const byDrive = new Map<string, Set<string>>();
  for (const row of facts.finalSelectionResults) {
    if (row.status !== "SELECTED") continue;
    if (!publishable.has(row.final_selection_id)) continue;
    let set = byDrive.get(row.drive_id);
    if (!set) {
      set = new Set();
      byDrive.set(row.drive_id, set);
    }
    set.add(row.student_id);
  }
  return byDrive;
}

function uniqueAcrossDrives(
  byDrive: Map<string, Set<string>>,
  driveIds: Iterable<string>,
): Set<string> {
  const out = new Set<string>();
  for (const driveId of driveIds) {
    const set = byDrive.get(driveId);
    if (!set) continue;
    for (const studentId of set) out.add(studentId);
  }
  return out;
}

function participationCount(byDrive: Map<string, Set<string>>, driveIds: Iterable<string>): number {
  let total = 0;
  for (const driveId of driveIds) {
    total += byDrive.get(driveId)?.size ?? 0;
  }
  return total;
}

function filterDrivesForReport(
  drives: ReportDriveFact[],
  filters: PlacementReportFilters,
): ReportDriveFact[] {
  return drives.filter((drive) => {
    if (filters.companyId && drive.company_id !== filters.companyId) return false;
    if (filters.driveId && drive.id !== filters.driveId) return false;
    if (filters.driveStatus !== "ALL" && drive.status !== filters.driveStatus) return false;
    const { value } = resolveDriveReportDate(drive);
    if (!isDateInRange(value, filters.dateFrom, filters.dateTo)) return false;
    return true;
  });
}

function driveMatchesOfferJoiningFilters(
  driveId: string,
  filters: PlacementReportFilters,
  offers: ReportOfferFact[],
  joinings: ReportJoiningFact[],
): boolean {
  if (filters.offerStatus !== "ALL") {
    const has = offers.some((o) => o.drive_id === driveId && o.status === filters.offerStatus);
    if (!has) return false;
  }
  if (filters.joiningStatus !== "ALL") {
    const has = joinings.some(
      (j) => j.drive_id === driveId && j.status === filters.joiningStatus,
    );
    if (!has) return false;
  }
  return true;
}

export function buildDashboardSummary(facts: PlacementReportFacts): PlacementReportDashboardSummary {
  const driveIds = facts.drives.map((d) => d.id);
  const eligible = eligibleStudentsByDrive(facts);
  const registered = registeredStudentsByDrive(facts);
  const present = presentStudentsByDrive(facts);
  const finalSelected = finalSelectedStudentsByDrive(facts);

  const offersIssued = facts.offers.filter(isOfferIssued);
  const acceptedOffers = facts.offers.filter((o) => o.status === "ACCEPTED");
  const currentlyPublished = facts.offers.filter((o) => o.status === "PUBLISHED");
  const declined = facts.offers.filter((o) => o.status === "DECLINED");
  const withdrawn = facts.offers.filter((o) => o.status === "WITHDRAWN");
  const expired = facts.offers.filter((o) => o.status === "EXPIRED");

  const awaiting = facts.joinings.filter((j) => j.status === "AWAITING_JOINING");
  const joined = facts.joinings.filter((j) => j.status === "JOINED");
  const notJoined = facts.joinings.filter((j) => j.status === "NOT_JOINED");

  const uniqueWithOffers = new Set(offersIssued.map((o) => o.student_id));
  const uniqueWithAccepted = new Set(acceptedOffers.map((o) => o.student_id));
  const uniqueJoined = new Set(joined.map((j) => j.student_id));

  const eligibleParticipation = participationCount(eligible, driveIds);
  const registeredParticipation = participationCount(registered, driveIds);
  const presentParticipation = participationCount(present, driveIds);
  const finalSelectedParticipation = participationCount(finalSelected, driveIds);

  return {
    companies: facts.companies.length,
    activeCompanies: facts.companies.filter((c) => c.status === "ACTIVE").length,
    drives: facts.drives.length,
    eligibleParticipation,
    registeredParticipation,
    presentParticipation,
    finalSelectedParticipation,
    offersIssued: offersIssued.length,
    acceptedOffers: acceptedOffers.length,
    currentlyPublishedOffers: currentlyPublished.length,
    declinedOffers: declined.length,
    withdrawnOffers: withdrawn.length,
    expiredOffers: expired.length,
    awaitingJoining: awaiting.length,
    joined: joined.length,
    notJoined: notJoined.length,
    uniqueStudentsWithOffers: uniqueWithOffers.size,
    uniqueStudentsWithAcceptedOffers: uniqueWithAccepted.size,
    uniqueStudentsJoined: uniqueJoined.size,
    rates: {
      offerAcceptanceRate: computePlacementRate(acceptedOffers.length, offersIssued.length),
      joiningConversionRate: computePlacementRate(joined.length, acceptedOffers.length),
      uniqueStudentJoiningRate: computePlacementRate(
        uniqueJoined.size,
        uniqueWithAccepted.size,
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
}

export function buildCompanyReportRows(
  facts: PlacementReportFacts,
  filters: PlacementReportFilters,
): PlacementCompanyReportRow[] {
  const drives = filterDrivesForReport(facts.drives, filters).filter((d) =>
    driveMatchesOfferJoiningFilters(d.id, filters, facts.offers, facts.joinings),
  );
  const drivesByCompany = new Map<string, ReportDriveFact[]>();
  for (const drive of drives) {
    const list = drivesByCompany.get(drive.company_id) ?? [];
    list.push(drive);
    drivesByCompany.set(drive.company_id, list);
  }

  const eligible = eligibleStudentsByDrive(facts);
  const registered = registeredStudentsByDrive(facts);
  const present = presentStudentsByDrive(facts);
  const finalSelected = finalSelectedStudentsByDrive(facts);

  const search = filters.search.toLowerCase();
  const rows: PlacementCompanyReportRow[] = [];

  for (const company of facts.companies) {
    if (filters.companyId && company.id !== filters.companyId) continue;
    if (filters.companyStatus !== "ALL" && company.status !== filters.companyStatus) continue;
    if (search && !company.company_name.toLowerCase().includes(search)) continue;

    const companyDrives = drivesByCompany.get(company.id) ?? [];
    // When date/drive filters active, omit companies with no matching drives
    // unless no drive-scoping filters were applied.
    const driveScoped =
      Boolean(filters.dateFrom) ||
      Boolean(filters.dateTo) ||
      Boolean(filters.driveId) ||
      filters.driveStatus !== "ALL" ||
      filters.offerStatus !== "ALL" ||
      filters.joiningStatus !== "ALL";
    if (driveScoped && companyDrives.length === 0) continue;

    const driveIds = companyDrives.map((d) => d.id);
    const driveIdSet = new Set(driveIds);

    const offers = facts.offers.filter((o) => driveIdSet.has(o.drive_id));
    const joinings = facts.joinings.filter((j) => driveIdSet.has(j.drive_id));

    rows.push({
      company_id: company.id,
      company_name: company.company_name,
      company_status: company.status,
      drive_count: companyDrives.length,
      eligible_students: uniqueAcrossDrives(eligible, driveIds).size,
      registered_students: uniqueAcrossDrives(registered, driveIds).size,
      present_students: uniqueAcrossDrives(present, driveIds).size,
      final_selected_students: uniqueAcrossDrives(finalSelected, driveIds).size,
      offers_issued: offers.filter(isOfferIssued).length,
      offers_accepted: offers.filter((o) => o.status === "ACCEPTED").length,
      awaiting_joining: joinings.filter((j) => j.status === "AWAITING_JOINING").length,
      joined: joinings.filter((j) => j.status === "JOINED").length,
      not_joined: joinings.filter((j) => j.status === "NOT_JOINED").length,
    });
  }

  rows.sort((a, b) => {
    const byName = a.company_name.localeCompare(b.company_name, undefined, {
      sensitivity: "base",
    });
    if (byName !== 0) return byName;
    return a.company_id.localeCompare(b.company_id);
  });
  return rows;
}

export function summarizePlacementDriveReport(
  rows: PlacementDriveReportRow[],
): PlacementReportPeriodSummary {
  const sum = (pick: (row: PlacementDriveReportRow) => number) =>
    rows.reduce((total, row) => total + pick(row), 0);
  return {
    drives: rows.length,
    eligible: sum((row) => row.eligible_students),
    registered: sum((row) => row.registered_students),
    present: sum((row) => row.present_students),
    finalSelected: sum((row) => row.final_selected_students),
    offersIssued: sum((row) => row.offers_issued),
    accepted: sum((row) => row.offers_accepted),
    awaitingJoining: sum((row) => row.awaiting_joining),
    joined: sum((row) => row.joined),
    notJoined: sum((row) => row.not_joined),
  };
}

export function buildDriveReportRows(
  facts: PlacementReportFacts,
  filters: PlacementReportFilters,
): PlacementDriveReportRow[] {
  const companyName = new Map(facts.companies.map((c) => [c.id, c.company_name]));
  const eligible = eligibleStudentsByDrive(facts);
  const registered = registeredStudentsByDrive(facts);
  const present = presentStudentsByDrive(facts);
  const finalSelected = finalSelectedStudentsByDrive(facts);
  const search = filters.search.toLowerCase();

  const rows: PlacementDriveReportRow[] = [];
  for (const drive of filterDrivesForReport(facts.drives, filters)) {
    if (!driveMatchesOfferJoiningFilters(drive.id, filters, facts.offers, facts.joinings)) {
      continue;
    }
    const name = companyName.get(drive.company_id) ?? "";
    if (
      search &&
      !drive.title.toLowerCase().includes(search) &&
      !drive.drive_code.toLowerCase().includes(search) &&
      !drive.job_role.toLowerCase().includes(search) &&
      !name.toLowerCase().includes(search)
    ) {
      continue;
    }

    const offers = facts.offers.filter((o) => o.drive_id === drive.id);
    const joinings = facts.joinings.filter((j) => j.drive_id === drive.id);

    rows.push({
      drive_id: drive.id,
      drive_code: drive.drive_code,
      drive_title: drive.title,
      company_id: drive.company_id,
      company_name: name,
      job_role: drive.job_role,
      location: drive.job_location,
      drive_status: drive.status,
      drive_start_at: drive.drive_start_at,
      eligible_students: eligible.get(drive.id)?.size ?? 0,
      registered_students: registered.get(drive.id)?.size ?? 0,
      present_students: present.get(drive.id)?.size ?? 0,
      final_selected_students: finalSelected.get(drive.id)?.size ?? 0,
      offers_issued: offers.filter(isOfferIssued).length,
      offers_accepted: offers.filter((o) => o.status === "ACCEPTED").length,
      awaiting_joining: joinings.filter((j) => j.status === "AWAITING_JOINING").length,
      joined: joinings.filter((j) => j.status === "JOINED").length,
      not_joined: joinings.filter((j) => j.status === "NOT_JOINED").length,
    });
  }

  const driveMeta = new Map(facts.drives.map((d) => [d.id, d]));
  rows.sort((a, b) => {
    const da = driveMeta.get(a.drive_id);
    const db = driveMeta.get(b.drive_id);
    const aStart = da?.drive_start_at ? Date.parse(da.drive_start_at) : Number.NEGATIVE_INFINITY;
    const bStart = db?.drive_start_at ? Date.parse(db.drive_start_at) : Number.NEGATIVE_INFINITY;
    if (aStart !== bStart) return bStart - aStart;
    const aUp = da ? Date.parse(da.updated_at) : 0;
    const bUp = db ? Date.parse(db.updated_at) : 0;
    if (aUp !== bUp) return bUp - aUp;
    return a.drive_id.localeCompare(b.drive_id);
  });
  return rows;
}

function eligibilityForStudent(
  facts: PlacementReportFacts,
  driveId: string,
  studentId: string,
): PlacementStudentJourneyRow["eligibility"] {
  const latest = authoritativeRuleVersionByDrive(facts.eligibilityGenerations).get(driveId);
  if (latest === undefined) return "NONE";
  const snap = facts.eligibilitySnapshots.find(
    (s) =>
      s.drive_id === driveId &&
      s.student_id === studentId &&
      s.rule_version === latest,
  );
  if (!snap) return "NONE";
  return snap.eligible ? "ELIGIBLE" : "NOT_ELIGIBLE";
}

function assessmentForStudent(
  facts: PlacementReportFacts,
  driveId: string,
  studentId: string,
): PlacementStudentJourneyRow["assessment"] {
  const rows = facts.assessmentResults
    .filter(
      (r) =>
        r.drive_id === driveId &&
        r.student_id === studentId &&
        r.assessment_status === "RESULTS_PUBLISHED",
    )
    .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
  if (rows.length === 0) return "NO_ASSESSMENT";
  return rows[0]!.outcome;
}

function selectionForStudent(
  facts: PlacementReportFacts,
  driveId: string,
  studentId: string,
): string | null {
  const rows = facts.selectionDecisions
    .filter((r) => r.drive_id === driveId && r.student_id === studentId)
    .sort((a, b) => b.stage_sequence - a.stage_sequence);
  return rows[0]?.decision ?? null;
}

/** Staff operational hiring views need draft finals; published reports stay publish-gated. */
export type JourneyFinalSelectionVisibility = "published" | "operational";

const PUBLISHED_FINAL_HEADER_STATUSES = new Set(["PUBLISHED", "CLOSED"]);
const OPERATIONAL_FINAL_HEADER_STATUSES = new Set([
  "DRAFT",
  "RESULTS_DRAFT",
  "PUBLISHED",
  "CLOSED",
]);

function finalSelectionForStudent(
  facts: PlacementReportFacts,
  driveId: string,
  studentId: string,
  visibility: JourneyFinalSelectionVisibility = "published",
): PlacementStudentJourneyRow["final_selection"] {
  const allowed =
    visibility === "operational"
      ? OPERATIONAL_FINAL_HEADER_STATUSES
      : PUBLISHED_FINAL_HEADER_STATUSES;
  const visibleHeaders = new Set(
    facts.finalSelectionHeaders.filter((h) => allowed.has(h.status)).map((h) => h.id),
  );
  const row = facts.finalSelectionResults.find(
    (r) =>
      r.drive_id === driveId &&
      r.student_id === studentId &&
      visibleHeaders.has(r.final_selection_id),
  );
  if (!row) return "NONE";
  return row.status;
}

function offersForStudentDrive(
  facts: PlacementReportFacts,
  driveId: string,
  studentId: string,
): PlacementJourneyOfferSummary[] {
  const joinByOffer = new Map(facts.joinings.map((j) => [j.offer_id, j]));
  return facts.offers
    .filter((o) => o.drive_id === driveId && o.student_id === studentId)
    .map((o) => {
      const joining = joinByOffer.get(o.id);
      return {
        offer_id: o.id,
        status: o.status,
        published_at: o.published_at,
        offer_date: o.offer_date,
        expected_joining_date: o.expected_joining_date,
        joining: joining
          ? {
              joining_id: joining.id,
              status: joining.status,
              actual_joining_date: joining.actual_joining_date,
              finalized_at: joining.finalized_at,
            }
          : null,
      };
    })
    .sort((a, b) => a.offer_id.localeCompare(b.offer_id));
}

export function buildStudentJourneyRows(
  facts: PlacementReportFacts,
  filters: PlacementReportFilters,
  options?: { finalSelectionVisibility?: JourneyFinalSelectionVisibility },
): PlacementStudentJourneyRow[] {
  const finalSelectionVisibility = options?.finalSelectionVisibility ?? "published";
  const drives = filterDrivesForReport(facts.drives, filters);
  const driveMap = new Map(drives.map((d) => [d.id, d]));
  const companyName = new Map(facts.companies.map((c) => [c.id, c.company_name]));
  const studentMap = new Map(facts.students.map((s) => [s.id, s]));

  const pairKeys = new Set<string>();
  const addPair = (driveId: string, studentId: string) => {
    if (!driveMap.has(driveId)) return;
    pairKeys.add(`${studentId}::${driveId}`);
  };

  const eligible = eligibleStudentsByDrive(facts);
  for (const [driveId, students] of eligible) {
    for (const studentId of students) addPair(driveId, studentId);
  }
  for (const row of facts.registrations) addPair(row.drive_id, row.student_id);
  for (const row of facts.attendance) addPair(row.drive_id, row.student_id);
  for (const row of facts.finalSelectionResults) addPair(row.drive_id, row.student_id);
  for (const row of facts.offers) addPair(row.drive_id, row.student_id);
  for (const row of facts.joinings) addPair(row.drive_id, row.student_id);
  for (const row of facts.assessmentResults) addPair(row.drive_id, row.student_id);
  for (const row of facts.selectionDecisions) addPair(row.drive_id, row.student_id);

  // Also include NOT_ELIGIBLE snapshots on latest generation
  const latest = authoritativeRuleVersionByDrive(facts.eligibilityGenerations);
  for (const snap of facts.eligibilitySnapshots) {
    if (latest.get(snap.drive_id) === snap.rule_version) {
      addPair(snap.drive_id, snap.student_id);
    }
  }

  const search = filters.search.toLowerCase();
  const rows: PlacementStudentJourneyRow[] = [];

  for (const key of pairKeys) {
    const [studentId, driveId] = key.split("::") as [string, string];
    const drive = driveMap.get(driveId);
    if (!drive) continue;
    const matched = studentMap.get(studentId);
    const student =
      matched && matched.institution_id === drive.institution_id
        ? matched
        : { full_name: "", register_number: "" };

    const offers = offersForStudentDrive(facts, driveId, studentId);
    if (filters.offerStatus !== "ALL" && !offers.some((o) => o.status === filters.offerStatus)) {
      continue;
    }
    if (
      filters.joiningStatus !== "ALL" &&
      !offers.some((o) => o.joining?.status === filters.joiningStatus)
    ) {
      continue;
    }

    if (
      search &&
      !student.full_name.toLowerCase().includes(search) &&
      !student.register_number.toLowerCase().includes(search)
    ) {
      continue;
    }

    const registration =
      facts.registrations.find((r) => r.drive_id === driveId && r.student_id === studentId)
        ?.status ?? "NONE";
    const attendance =
      facts.attendance.find((a) => a.drive_id === driveId && a.student_id === studentId)?.status ??
      "NONE";

    rows.push({
      student_id: studentId,
      full_name: student.full_name,
      register_number: student.register_number,
      drive_id: driveId,
      drive_code: drive.drive_code,
      drive_title: drive.title,
      company_id: drive.company_id,
      company_name: companyName.get(drive.company_id) ?? "",
      eligibility: eligibilityForStudent(facts, driveId, studentId),
      registration: registration === "NONE" ? "NONE" : registration,
      attendance: attendance === "NONE" ? "NONE" : attendance,
      assessment: assessmentForStudent(facts, driveId, studentId),
      selection_summary: selectionForStudent(facts, driveId, studentId),
      final_selection: finalSelectionForStudent(
        facts,
        driveId,
        studentId,
        finalSelectionVisibility,
      ),
      offer_count: offers.length,
      offers,
    });
  }

  rows.sort((a, b) => {
    const byName = a.full_name.localeCompare(b.full_name, undefined, { sensitivity: "base" });
    if (byName !== 0) return byName;
    const byReg = a.register_number.localeCompare(b.register_number, undefined, {
      sensitivity: "base",
    });
    if (byReg !== 0) return byReg;
    const byDrive = a.drive_id.localeCompare(b.drive_id);
    if (byDrive !== 0) return byDrive;
    return a.student_id.localeCompare(b.student_id);
  });
  return rows;
}

export function paginateRows<T>(
  rows: T[],
  page: number,
  pageSize: number,
): { items: T[]; total: number; page: number; pageSize: number } {
  const total = rows.length;
  const start = (page - 1) * pageSize;
  return {
    items: rows.slice(start, start + pageSize),
    total,
    page,
    pageSize,
  };
}
