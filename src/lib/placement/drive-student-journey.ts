import { driveWorkspaceHref, type DriveWorkspaceTabKey } from "@/lib/placement/drive-workspace-nav";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import type { PlacementStudentJourneyRow } from "@/lib/placement/reports-types";
import {
  PLACEMENT_JOINING_STATUS_LABELS,
  PLACEMENT_OFFER_STATUS_LABELS,
  selectionDecisionLabelForStage,
  type PlacementDriveStatus,
  type PlacementFinalSelectionStatus,
  type PlacementJoiningStatus,
  type PlacementOfferStatus,
  type PlacementSelectionDecisionValue,
  type PlacementSelectionStageStatus,
  type PlacementSelectionStageType,
} from "@/types/placement";

/** Staff filters that existing journey fields can answer without a new table. */
export const DRIVE_STUDENT_FILTERS = [
  "ALL",
  "ELIGIBLE",
  "REGISTERED",
  "PRESENT",
  "ABSENT",
  "IN_HIRING",
  "SELECTED",
  "OFFER_ISSUED",
  "ACCEPTED",
  "JOINED",
] as const;

export type DriveStudentFilter = (typeof DRIVE_STUDENT_FILTERS)[number];

export const DRIVE_STUDENT_FILTER_LABELS: Record<DriveStudentFilter, string> = {
  ALL: "All",
  ELIGIBLE: "Candidate",
  REGISTERED: "Participating",
  PRESENT: "Present",
  ABSENT: "Absent",
  IN_HIRING: "In hiring process",
  SELECTED: "Selected",
  OFFER_ISSUED: "Offer issued",
  ACCEPTED: "Accepted",
  JOINED: "Joined",
};

export const DRIVE_STUDENT_PAGE_SIZE = 20;

export function candidateOnlyJourneyRow(input: {
  studentId: string;
  fullName: string;
  registerNumber: string;
  driveId: string;
  driveCode: string;
  driveTitle: string;
  companyId: string;
  companyName: string;
}): PlacementStudentJourneyRow {
  return {
    student_id: input.studentId,
    full_name: input.fullName,
    register_number: input.registerNumber,
    drive_id: input.driveId,
    drive_code: input.driveCode,
    drive_title: input.driveTitle,
    company_id: input.companyId,
    company_name: input.companyName,
    eligibility: "ELIGIBLE",
    registration: "NONE",
    attendance: "NONE",
    assessment: "NO_ASSESSMENT",
    selection_summary: null,
    final_selection: "NONE",
    offer_count: 0,
    offers: [],
  };
}

/** Offers issued stays published_at, matching placement reports. */
export function journeyOfferIssued(row: PlacementStudentJourneyRow) {
  return row.offers.some((offer) => offer.published_at != null);
}

export function matchesDriveStudentFilter(
  row: PlacementStudentJourneyRow,
  filter: DriveStudentFilter,
) {
  switch (filter) {
    case "ALL":
      return true;
    case "ELIGIBLE":
      return driveRosterStatus(row) === "Candidate";
    case "REGISTERED":
      return driveRosterStatus(row) === "Participating";
    case "PRESENT":
      return driveRosterStatus(row) === "Present";
    case "ABSENT":
      return driveRosterStatus(row) === "Absent";
    case "IN_HIRING":
      return (
        row.final_selection === "NONE" &&
        (row.selection_summary != null || row.assessment !== "NO_ASSESSMENT")
      );
    case "SELECTED":
      return driveRosterStatus(row) === "Selected";
    case "OFFER_ISSUED":
      return journeyOfferIssued(row);
    case "ACCEPTED":
      return row.offers.some((offer) => offer.status === "ACCEPTED");
    case "JOINED":
      return row.offers.some((offer) => offer.joining?.status === "JOINED");
    default:
      return true;
  }
}

export function parseDriveStudentFilter(value: unknown): DriveStudentFilter {
  const raw = Array.isArray(value) ? value[0] : value;
  if (
    typeof raw === "string" &&
    (DRIVE_STUDENT_FILTERS as readonly string[]).includes(raw)
  ) {
    return raw as DriveStudentFilter;
  }
  return "ALL";
}

export type StudentRoundContext = {
  studentId: string;
  stageId: string;
  stageName: string;
  stageType: PlacementSelectionStageType;
  decision: PlacementSelectionDecisionValue | null;
  isFurthestConfiguredRound: boolean;
};

export type DriveRoundCount = {
  students: number;
  progressed: number;
  notProgressed: number;
  pending: number;
};

export function countDriveRound(input: {
  candidateStudentIds: string[];
  decisions: { studentId: string; decision: PlacementSelectionDecisionValue }[];
}): DriveRoundCount {
  const decisionByStudent = new Map(input.decisions.map((row) => [row.studentId, row.decision]));
  let progressed = 0;
  let notProgressed = 0;
  let pending = 0;
  for (const studentId of input.candidateStudentIds) {
    const decision = decisionByStudent.get(studentId);
    if (decision === "PROGRESSED") progressed += 1;
    else if (decision === "NOT_PROGRESSED") notProgressed += 1;
    else if (decision == null || decision === "PENDING") pending += 1;
  }
  return {
    students: input.candidateStudentIds.length,
    progressed,
    notProgressed,
    pending,
  };
}

export function latestStudentRounds(
  stages: {
    id: string;
    displayName: string;
    stageType: PlacementSelectionStageType;
    sequence: number;
    status: PlacementSelectionStageStatus;
    candidates: { studentId: string }[];
    decisions: { studentId: string; decision: PlacementSelectionDecisionValue }[];
  }[],
): StudentRoundContext[] {
  const active = stages.filter((stage) => stage.status !== "CANCELLED");
  const furthest = active.reduce((max, stage) => Math.max(max, stage.sequence), Number.NEGATIVE_INFINITY);
  const byStudent = new Map<string, StudentRoundContext & { sequence: number }>();

  for (const stage of active) {
    const decisionByStudent = new Map(stage.decisions.map((row) => [row.studentId, row.decision]));
    const studentIds = new Set<string>([
      ...stage.candidates.map((row) => row.studentId),
      ...stage.decisions.map((row) => row.studentId),
    ]);
    for (const studentId of studentIds) {
      const current = byStudent.get(studentId);
      if (current && current.sequence > stage.sequence) continue;
      byStudent.set(studentId, {
        studentId,
        stageId: stage.id,
        stageName: stage.displayName,
        stageType: stage.stageType,
        decision: decisionByStudent.get(studentId) ?? null,
        isFurthestConfiguredRound: stage.sequence === furthest,
        sequence: stage.sequence,
      });
    }
  }

  return [...byStudent.values()].map(({ sequence: _sequence, ...context }) => context);
}

function offerStep(row: PlacementStudentJourneyRow) {
  const issued = row.offers.find((offer) => offer.published_at != null);
  if (issued) {
    return PLACEMENT_OFFER_STATUS_LABELS[issued.status as PlacementOfferStatus] ?? issued.status;
  }
  if (row.offers.length > 0) return "In preparation";
  if (row.final_selection === "SELECTED") return "No offer yet";
  return null;
}

export type DriveRosterSource = "Qualification" | "Manual Selection" | "Open Application";

export type DriveRosterStatus =
  | "Candidate"
  | "Participating"
  | "Present"
  | "Absent"
  | "Selected"
  | "Not Interested";

/** Latest operational status. Canonical records stay intact. */
export function driveRosterStatus(row: PlacementStudentJourneyRow): DriveRosterStatus {
  if (row.final_selection === "SELECTED") return "Selected";
  if (row.attendance === "ABSENT") return "Absent";
  if (row.attendance === "PRESENT") return "Present";
  if (row.registration === "REGISTERED") return "Participating";
  if (row.registration === "NOT_INTERESTED") return "Not Interested";
  return "Candidate";
}

/** Qualification wins when the current eligible snapshot also has a manual inclusion. */
export function driveRosterSource(
  studentId: string,
  marks: { eligibleIds: ReadonlySet<string>; manualIds: ReadonlySet<string> },
  registration: PlacementStudentJourneyRow["registration"],
): DriveRosterSource | null {
  if (marks.eligibleIds.has(studentId)) return "Qualification";
  if (marks.manualIds.has(studentId)) return "Manual Selection";
  if (registration !== "NONE") return "Open Application";
  return null;
}

/** One row per student from the pool, registrations, attendance, or final selection. */
export function consolidatedDriveRosterRow(
  row: PlacementStudentJourneyRow,
  poolStudentIds: ReadonlySet<string>,
) {
  if (poolStudentIds.has(row.student_id)) return true;
  if (row.registration !== "NONE") return true;
  if (row.attendance === "PRESENT" || row.attendance === "ABSENT") return true;
  if (row.final_selection !== "NONE") return true;
  if (row.offers.length > 0) return true;
  return false;
}

/** Students roster shows the candidate pool and anyone with an operational record. */
export function visibleDriveRosterRow(
  row: PlacementStudentJourneyRow,
  poolStudentIds: ReadonlySet<string>,
) {
  if (poolStudentIds.has(row.student_id)) return true;
  if (row.registration !== "NONE") return true;
  if (row.attendance === "PRESENT" || row.attendance === "ABSENT") return true;
  if (row.final_selection !== "NONE") return true;
  if (row.offers.length > 0) return true;
  return row.eligibility !== "NOT_ELIGIBLE";
}

export function rosterParticipation(row: PlacementStudentJourneyRow) {
  if (row.registration === "REGISTERED") return "Participating";
  if (row.registration === "NOT_INTERESTED") return "Not Interested";
  if (row.eligibility === "ELIGIBLE") return "Candidate";
  return "No Response";
}

export function rosterAttendance(row: PlacementStudentJourneyRow) {
  if (row.attendance === "PRESENT") return "Present";
  if (row.attendance === "ABSENT") return "Absent";
  return "Not Marked";
}

export function rosterOutcome(round: StudentRoundContext | null) {
  if (!round) return "—";
  switch (round.decision) {
    case "PROGRESSED":
      return "Cleared";
    case "NOT_PROGRESSED":
      return "Not Cleared";
    case "ON_HOLD":
      return "On Hold";
    case "ABSENT":
      return "Absent";
    case "WITHDRAWN":
      return "Withdrawn";
    case "PENDING":
    case null:
      return "Pending";
    default:
      return "Pending";
  }
}

export function rosterFinalResult(row: PlacementStudentJourneyRow) {
  switch (row.final_selection) {
    case "SELECTED":
      return "Selected";
    case "NOT_SELECTED":
      return "Not Selected";
    case "WAITLISTED":
      return "Waitlisted";
    case "WITHDRAWN":
      return "Withdrawn";
    default:
      return "—";
  }
}

export function rosterOfferJoining(row: PlacementStudentJourneyRow) {
  const joining = row.offers.find((offer) => offer.joining)?.joining;
  if (joining?.status === "JOINED") return "Joined";
  if (joining?.status === "NOT_JOINED") return "Not Joined";
  if (joining?.status === "AWAITING_JOINING") return "Awaiting Joining";
  const issued = row.offers.find((offer) => offer.published_at != null);
  if (issued?.status === "ACCEPTED") return "Accepted";
  if (issued) return "Offer Issued";
  if (row.offers.length > 0) return "Preparing";
  return "—";
}

function joiningStep(row: PlacementStudentJourneyRow) {
  const joining = row.offers.find((offer) => offer.joining)?.joining;
  if (joining) {
    return (
      PLACEMENT_JOINING_STATUS_LABELS[joining.status as PlacementJoiningStatus] ?? joining.status
    );
  }
  if (row.offers.some((offer) => offer.status === "ACCEPTED" && offer.published_at != null)) {
    return "No joining record";
  }
  return null;
}

export function describeStudentJourney(
  row: PlacementStudentJourneyRow,
  round: StudentRoundContext | null,
) {
  const steps: string[] = [];
  if (row.eligibility === "ELIGIBLE") steps.push("Eligible");
  else if (row.eligibility === "NOT_ELIGIBLE") steps.push("Not eligible");

  if (row.registration === "REGISTERED") steps.push("Participating");
  else if (row.registration === "NOT_INTERESTED") steps.push("Not Interested");
  else if (row.eligibility === "ELIGIBLE") steps.push("Candidate");

  if (row.registration === "REGISTERED") {
    if (row.attendance === "PRESENT") steps.push("Present");
    else if (row.attendance === "ABSENT") steps.push("Absent");
    else steps.push("Not marked");
  }

  if (row.assessment === "QUALIFIED") steps.push("Assessment qualified");
  else if (row.assessment === "NOT_QUALIFIED") steps.push("Assessment not qualified");
  else if (row.assessment === "RESULT_PENDING") steps.push("Assessment result pending");
  else if (row.assessment === "ABSENT") steps.push("Assessment absent");

  if (round) {
    const decision = round.decision
      ? selectionDecisionLabelForStage(round.stageType, round.decision)
      : "Pending";
    steps.push(`${round.stageName} — ${decision}`);
  }

  if (row.final_selection === "SELECTED") steps.push("Selected");
  else if (row.final_selection === "NOT_SELECTED") steps.push("Not selected");
  else if (row.final_selection === "WAITLISTED") steps.push("Waitlisted");
  else if (row.final_selection === "WITHDRAWN") steps.push("Withdrawn");

  const offer = offerStep(row);
  if (offer) steps.push(offer);
  const joining = joiningStep(row);
  if (joining) steps.push(joining);

  return {
    steps,
    current: steps[steps.length - 1] ?? "No record yet",
  };
}

export function studentNextAction(
  row: PlacementStudentJourneyRow,
  input: {
    driveId: string;
    driveStatus: PlacementDriveStatus | string;
    round: StudentRoundContext | null;
    basePath?: string;
  },
): { label: string; href: string } | null {
  const basePath = input.basePath ?? PLACEMENTS_DRIVES;
  const href = (tab: DriveWorkspaceTabKey) => driveWorkspaceHref(row.drive_id || input.driveId, tab, basePath);
  const joining = row.offers.find((offer) => offer.joining)?.joining;
  if (joining?.status === "AWAITING_JOINING") {
    return { label: "Update joining", href: href("joining") };
  }
  const accepted = row.offers.find(
    (offer) => offer.status === "ACCEPTED" && offer.published_at != null && !offer.joining,
  );
  if (accepted) return { label: "Prepare joining", href: href("joining") };
  if (row.final_selection === "SELECTED" && !journeyOfferIssued(row)) {
    return { label: "Prepare offer", href: href("offers") };
  }
  if (
    row.final_selection === "NONE" &&
    input.round?.isFurthestConfiguredRound &&
    input.round.decision === "PROGRESSED"
  ) {
    return { label: "Record final result", href: href("final-selection") };
  }
  if (
    input.round &&
    (input.round.decision == null ||
      input.round.decision === "PENDING" ||
      input.round.decision === "ON_HOLD")
  ) {
    return {
      label: "Record result",
      href: `${href("selection-stages")}?stageId=${input.round.stageId}`,
    };
  }
  if (row.assessment === "RESULT_PENDING") {
    return { label: "Record result", href: href("assessments") };
  }
  if (
    row.registration === "REGISTERED" &&
    row.attendance === "NONE" &&
    row.final_selection === "NONE" &&
    !input.round
  ) {
    const attendance = `${href("attendance")}?search=${encodeURIComponent(row.register_number)}`;
    if (input.driveStatus === "IN_PROGRESS") return { label: "Mark attendance", href: attendance };
    if (input.driveStatus === "REGISTRATION_CLOSED") return { label: "Start drive", href: attendance };
  }
  return null;
}

export type DriveOverviewSignals = {
  rounds: { name: string; status: PlacementSelectionStageStatus }[];
  assessmentsReadyToPublish: number;
  offersReadyToPublish: number;
  finalResultStatus: PlacementFinalSelectionStatus | null;
};

export const EMPTY_DRIVE_OVERVIEW_SIGNALS: DriveOverviewSignals = {
  rounds: [],
  assessmentsReadyToPublish: 0,
  offersReadyToPublish: 0,
  finalResultStatus: null,
};

export type DriveAttention = {
  title: string;
  detail: string;
  href: DriveWorkspaceTabKey;
  cta: string;
};

export function deriveDriveAttention(
  status: string,
  counts: {
    eligible: number;
    registered: number;
    present: number;
    finalSelected: number;
    offersIssued: number;
    accepted: number;
    joined: number;
    awaitingJoining: number;
  } | null,
  signals: DriveOverviewSignals = EMPTY_DRIVE_OVERVIEW_SIGNALS,
): DriveAttention | null {
  if (status === "CANCELLED") return null;

  if (counts && counts.awaitingJoining > 0) {
    const n = counts.awaitingJoining;
    return {
      title: "Joining needs an update",
      detail: `${n} accepted ${n === 1 ? "student is" : "students are"} awaiting joining.`,
      href: "joining",
      cta: "Review joining",
    };
  }

  if (signals.offersReadyToPublish > 0) {
    const n = signals.offersReadyToPublish;
    return {
      title: "Offers ready to publish",
      detail: `${n} ${n === 1 ? "offer is" : "offers are"} ready for publication.`,
      href: "offers",
      cta: "Open offers",
    };
  }

  if (counts && counts.finalSelected > counts.offersIssued) {
    const n = counts.finalSelected - counts.offersIssued;
    return {
      title: "Selected students need offers",
      detail: `${n} selected ${n === 1 ? "student does" : "students do"} not have an issued offer.`,
      href: "offers",
      cta: "Prepare offers",
    };
  }

  if (signals.finalResultStatus === "RESULTS_DRAFT") {
    return {
      title: "Final results ready to publish",
      detail: "Results are prepared. Placement Head publishes them.",
      href: "final-selection",
      cta: "Open final result",
    };
  }

  const draftRound = signals.rounds.find((round) => round.status === "RESULTS_DRAFT");
  if (draftRound) {
    return {
      title: "Round results ready to publish",
      detail: `${draftRound.name} is ready for publication.`,
      href: "selection-stages",
      cta: "Open hiring rounds",
    };
  }

  if (signals.assessmentsReadyToPublish > 0) {
    const n = signals.assessmentsReadyToPublish;
    return {
      title: "Assessment results ready to publish",
      detail: `${n} ${n === 1 ? "assessment is" : "assessments are"} ready for publication.`,
      href: "assessments",
      cta: "Open assessments",
    };
  }

  const openRound = signals.rounds.find((round) => round.status === "OPEN");
  if (openRound) {
    return {
      title: openRound.name,
      detail: "This hiring round is open.",
      href: "selection-stages",
      cta: "Open round",
    };
  }

  const laterProgress = Boolean(
    counts &&
      (counts.finalSelected > 0 ||
        counts.offersIssued > 0 ||
        counts.accepted > 0 ||
        counts.joined > 0),
  );

  if (status === "IN_PROGRESS" && !laterProgress) {
    return {
      title: "Mark attendance",
      detail: "Not marked is not the same as absent.",
      href: "attendance",
      cta: "Mark attendance",
    };
  }
  if (status === "REGISTRATION_CLOSED" && !laterProgress) {
    return {
      title: "Start the drive",
      detail: "Start the drive, then mark attendance.",
      href: "attendance",
      cta: "Open attendance",
    };
  }
  if (status === "OPEN" && !laterProgress) {
    return {
      title: "Review registrations",
      detail: counts
        ? `${counts.registered} / ${counts.eligible} eligible students registered.`
        : "Students can register while this drive is open.",
      href: "registrations",
      cta: "Review students",
    };
  }
  if (status === "DRAFT") {
    return {
      title: "Configure eligibility",
      detail: "Choose who can register, then open the drive.",
      href: "eligibility",
      cta: "Open eligibility",
    };
  }
  if (laterProgress || status === "COMPLETED") {
    return {
      title: "Review the drive",
      detail:
        counts && counts.joined > 0
          ? `${counts.joined} ${counts.joined === 1 ? "student has" : "students have"} joined.`
          : "Open students to see where each person is.",
      href: "registrations",
      cta: "Open students",
    };
  }
  return null;
}

export function paginateDriveStudents<T>(rows: T[], page: number, pageSize = DRIVE_STUDENT_PAGE_SIZE) {
  const safeSize = Number.isFinite(pageSize) && pageSize > 0 ? Math.floor(pageSize) : DRIVE_STUDENT_PAGE_SIZE;
  const safePage = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1;
  const pageCount = Math.max(1, Math.ceil(rows.length / safeSize));
  const current = Math.min(safePage, pageCount);
  const start = (current - 1) * safeSize;
  return {
    items: rows.slice(start, start + safeSize),
    total: rows.length,
    page: current,
    pageCount,
    pageSize: safeSize,
  };
}

export type DriveRosterProfile = {
  campus: string | null;
  year: string | null;
  specialization: string | null;
};

function driveRosterSortText(
  row: PlacementStudentJourneyRow,
  profile: DriveRosterProfile | undefined,
  programme: string | undefined,
  key: string,
) {
  switch (key) {
    case "campus":
      return profile?.campus ?? "";
    case "year":
      return profile?.year ?? "";
    case "specialization":
      return profile?.specialization || programme || "";
    case "participation":
      return driveRosterStatus(row);
    case "attendance":
      return row.attendance === "NONE" ? "" : row.attendance;
    case "final_selection":
      return row.final_selection === "NONE" ? "" : row.final_selection;
    default:
      return row.full_name;
  }
}

/**
 * Filter, then sort, then page the complete drive roster.
 * Campus and specialization apply before the window so a page is never a
 * filtered slice of an already truncated page. Equal sort keys keep id order.
 */
export function prepareDriveStudentRosterPage(
  rows: readonly PlacementStudentJourneyRow[],
  input: {
    profiles: ReadonlyMap<string, DriveRosterProfile>;
    programmes?: Record<string, string>;
    filter: DriveStudentFilter;
    search: string;
    campus: string;
    specialization: string;
    sortKey: string;
    sortDirection: "asc" | "desc";
    page: number;
    pageSize: number;
  },
) {
  const term = input.search.trim().toLowerCase();
  const programmes = input.programmes ?? {};
  const matched = rows.filter((row) => {
    if (!matchesDriveStudentFilter(row, input.filter)) return false;
    const profile = input.profiles.get(row.student_id);
    if (input.campus === "NOT_SET") {
      if (profile?.campus) return false;
    } else if (input.campus && profile?.campus !== input.campus) {
      return false;
    }
    const specialization = profile?.specialization || programmes[row.student_id] || "";
    if (input.specialization && specialization !== input.specialization) return false;
    if (!term) return true;
    return (
      row.full_name.toLowerCase().includes(term) ||
      row.register_number.toLowerCase().includes(term)
    );
  });
  const direction = input.sortDirection === "desc" ? -1 : 1;
  matched.sort((left, right) => {
    const leftText = driveRosterSortText(
      left,
      input.profiles.get(left.student_id),
      programmes[left.student_id],
      input.sortKey,
    );
    const rightText = driveRosterSortText(
      right,
      input.profiles.get(right.student_id),
      programmes[right.student_id],
      input.sortKey,
    );
    const primary = leftText.localeCompare(rightText, "en", { sensitivity: "base", numeric: true });
    if (primary !== 0) return primary * direction;
    if (left.student_id === right.student_id) return 0;
    return left.student_id < right.student_id ? -1 : 1;
  });
  return paginateDriveStudents(matched, input.page, input.pageSize);
}
