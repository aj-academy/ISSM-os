import { describe, expect, it } from "vitest";
import {
  buildCompanyReportRows,
  buildDashboardSummary,
  buildDriveReportRows,
  buildStudentJourneyRows,
  eligibleStudentsByDrive,
  finalSelectedStudentsByDrive,
  paginateRows,
  type PlacementReportFacts,
} from "@/lib/placement/reports-aggregate";
import { parsePlacementReportQuery } from "@/lib/placement/reports-query";

const INST_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const INST_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const COMPANY_X = "11111111-1111-4111-8111-111111111111";
const COMPANY_Y = "22222222-2222-4222-8222-222222222222";
const DRIVE_1 = "33333333-3333-4333-8333-333333333333";
const DRIVE_2 = "44444444-4444-4444-8444-444444444444";
const DRIVE_B = "55555555-5555-4555-8555-555555555555";
const STUDENT_A = "66666666-6666-4666-8666-666666666666";
const STUDENT_B = "77777777-7777-4777-8777-777777777777";
const STUDENT_C = "88888888-8888-4888-8888-888888888888";
const FS_PUB = "99999999-9999-4999-8999-999999999991";
const FS_DRAFT = "99999999-9999-4999-8999-999999999992";
const FS_CLOSED = "99999999-9999-4999-8999-999999999993";
const FS_RESULTS_DRAFT = "99999999-9999-4999-8999-999999999994";
const OFFER_1 = "aaaa1111-1111-4111-8111-111111111111";
const OFFER_2 = "aaaa2222-2222-4222-8222-222222222222";
const OFFER_DRAFT = "aaaa3333-3333-4333-8333-333333333333";
const OFFER_READY = "aaaa4444-4444-4444-8444-444444444444";
const OFFER_DECLINED = "aaaa5555-5555-4555-8555-555555555555";
const OFFER_WITHDRAWN = "aaaa6666-6666-4666-8666-666666666666";
const OFFER_EXPIRED = "aaaa7777-7777-4777-8777-777777777777";
const OFFER_PUB = "aaaa8888-8888-4888-8888-888888888888";
const JOIN_1 = "bbbb1111-1111-4111-8111-111111111111";
const JOIN_2 = "bbbb2222-2222-4222-8222-222222222222";

function baseFacts(overrides: Partial<PlacementReportFacts> = {}): PlacementReportFacts {
  return {
    companies: [
      {
        id: COMPANY_X,
        company_name: "Acme Corp",
        status: "ACTIVE",
        institution_id: INST_A,
      },
      {
        id: COMPANY_Y,
        company_name: "Beta Ltd",
        status: "INACTIVE",
        institution_id: INST_A,
      },
    ],
    drives: [
      {
        id: DRIVE_1,
        institution_id: INST_A,
        company_id: COMPANY_X,
        drive_code: "D1",
        title: "Drive One",
        job_role: "SDE",
        job_location: "Chennai",
        status: "IN_PROGRESS",
        drive_start_at: "2026-03-10T00:00:00Z",
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-03-11T00:00:00Z",
      },
      {
        id: DRIVE_2,
        institution_id: INST_A,
        company_id: COMPANY_X,
        drive_code: "D2",
        title: "Drive Two",
        job_role: "Analyst",
        job_location: "Madurai",
        status: "OPEN",
        drive_start_at: "2026-04-01T00:00:00Z",
        created_at: "2026-01-02T00:00:00Z",
        updated_at: "2026-04-02T00:00:00Z",
      },
    ],
    eligibilityGenerations: [
      { drive_id: DRIVE_1, rule_version: 1 },
      { drive_id: DRIVE_1, rule_version: 2 },
      { drive_id: DRIVE_2, rule_version: 1 },
    ],
    eligibilitySnapshots: [
      // Historical v1 — must NOT inflate eligible counts
      { drive_id: DRIVE_1, student_id: STUDENT_A, rule_version: 1, eligible: true },
      { drive_id: DRIVE_1, student_id: STUDENT_B, rule_version: 1, eligible: true },
      // Latest v2
      { drive_id: DRIVE_1, student_id: STUDENT_A, rule_version: 2, eligible: true },
      { drive_id: DRIVE_1, student_id: STUDENT_B, rule_version: 2, eligible: false },
      { drive_id: DRIVE_2, student_id: STUDENT_A, rule_version: 1, eligible: true },
    ],
    registrations: [
      { drive_id: DRIVE_1, student_id: STUDENT_A, status: "REGISTERED" },
      { drive_id: DRIVE_1, student_id: STUDENT_B, status: "NOT_INTERESTED" },
      { drive_id: DRIVE_2, student_id: STUDENT_A, status: "REGISTERED" },
    ],
    attendance: [
      { drive_id: DRIVE_1, student_id: STUDENT_A, status: "PRESENT" },
      { drive_id: DRIVE_1, student_id: STUDENT_C, status: "ABSENT" },
      // STUDENT_B has no attendance row on DRIVE_1 — missing != absent for present count
    ],
    finalSelectionHeaders: [
      { id: FS_PUB, drive_id: DRIVE_1, status: "PUBLISHED" },
      { id: FS_DRAFT, drive_id: DRIVE_2, status: "DRAFT" },
      { id: FS_CLOSED, drive_id: DRIVE_2, status: "CLOSED" },
      { id: FS_RESULTS_DRAFT, drive_id: DRIVE_2, status: "RESULTS_DRAFT" },
    ],
    finalSelectionResults: [
      {
        final_selection_id: FS_PUB,
        drive_id: DRIVE_1,
        student_id: STUDENT_A,
        status: "SELECTED",
      },
      {
        final_selection_id: FS_DRAFT,
        drive_id: DRIVE_2,
        student_id: STUDENT_A,
        status: "SELECTED",
      },
      {
        final_selection_id: FS_RESULTS_DRAFT,
        drive_id: DRIVE_2,
        student_id: STUDENT_B,
        status: "SELECTED",
      },
      {
        final_selection_id: FS_CLOSED,
        drive_id: DRIVE_2,
        student_id: STUDENT_C,
        status: "SELECTED",
      },
    ],
    offers: [
      {
        id: OFFER_1,
        drive_id: DRIVE_1,
        company_id: COMPANY_X,
        student_id: STUDENT_A,
        status: "ACCEPTED",
        published_at: "2026-03-20T00:00:00Z",
        offer_date: "2026-03-19",
        expected_joining_date: "2026-06-01",
      },
      {
        id: OFFER_2,
        drive_id: DRIVE_1,
        company_id: COMPANY_X,
        student_id: STUDENT_A,
        status: "ACCEPTED",
        published_at: "2026-03-21T00:00:00Z",
        offer_date: "2026-03-20",
        expected_joining_date: "2026-07-01",
      },
      {
        id: OFFER_DRAFT,
        drive_id: DRIVE_1,
        company_id: COMPANY_X,
        student_id: STUDENT_B,
        status: "DRAFT",
        published_at: null,
        offer_date: null,
        expected_joining_date: null,
      },
      {
        id: OFFER_READY,
        drive_id: DRIVE_1,
        company_id: COMPANY_X,
        student_id: STUDENT_B,
        status: "READY_TO_PUBLISH",
        published_at: null,
        offer_date: null,
        expected_joining_date: null,
      },
      {
        id: OFFER_PUB,
        drive_id: DRIVE_2,
        company_id: COMPANY_X,
        student_id: STUDENT_C,
        status: "PUBLISHED",
        published_at: "2026-04-05T00:00:00Z",
        offer_date: "2026-04-04",
        expected_joining_date: "2026-08-01",
      },
      {
        id: OFFER_DECLINED,
        drive_id: DRIVE_2,
        company_id: COMPANY_X,
        student_id: STUDENT_B,
        status: "DECLINED",
        published_at: "2026-04-06T00:00:00Z",
        offer_date: "2026-04-05",
        expected_joining_date: null,
      },
      {
        id: OFFER_WITHDRAWN,
        drive_id: DRIVE_2,
        company_id: COMPANY_X,
        student_id: STUDENT_B,
        status: "WITHDRAWN",
        published_at: "2026-04-07T00:00:00Z",
        offer_date: "2026-04-06",
        expected_joining_date: null,
      },
      {
        id: OFFER_EXPIRED,
        drive_id: DRIVE_2,
        company_id: COMPANY_X,
        student_id: STUDENT_C,
        status: "EXPIRED",
        published_at: "2026-04-08T00:00:00Z",
        offer_date: "2026-04-07",
        expected_joining_date: null,
      },
    ],
    joinings: [
      {
        id: JOIN_1,
        offer_id: OFFER_1,
        drive_id: DRIVE_1,
        company_id: COMPANY_X,
        student_id: STUDENT_A,
        status: "JOINED",
        actual_joining_date: "2026-06-02",
        finalized_at: "2026-06-02T10:00:00Z",
      },
      {
        id: JOIN_2,
        offer_id: OFFER_2,
        drive_id: DRIVE_1,
        company_id: COMPANY_X,
        student_id: STUDENT_A,
        status: "NOT_JOINED",
        actual_joining_date: null,
        finalized_at: "2026-07-15T10:00:00Z",
      },
    ],
    assessmentResults: [],
    selectionDecisions: [],
    students: [
      {
        id: STUDENT_A,
        full_name: "Alice Student",
        register_number: "REG-A",
        institution_id: INST_A,
      },
      {
        id: STUDENT_B,
        full_name: "Bob Student",
        register_number: "REG-B",
        institution_id: INST_A,
      },
      {
        id: STUDENT_C,
        full_name: "Carol Student",
        register_number: "REG-C",
        institution_id: INST_A,
      },
    ],
    ...overrides,
  };
}

describe("placement reports aggregation", () => {
  it("uses only the latest eligibility generation and excludes historical snapshots", () => {
    const facts = baseFacts();
    const eligible = eligibleStudentsByDrive(facts);
    expect(eligible.get(DRIVE_1)?.size).toBe(1);
    expect(eligible.get(DRIVE_1)?.has(STUDENT_A)).toBe(true);
    expect(eligible.get(DRIVE_1)?.has(STUDENT_B)).toBe(false);
  });

  it("deduplicates company eligible students across drives while preserving participation", () => {
    const facts = baseFacts();
    const filters = parsePlacementReportQuery({});
    const companyRows = buildCompanyReportRows(facts, filters);
    const acme = companyRows.find((r) => r.company_id === COMPANY_X)!;
    expect(acme.eligible_students).toBe(1); // STUDENT_A across D1+D2
    const summary = buildDashboardSummary(facts);
    expect(summary.eligibleParticipation).toBe(2); // A×D1 + A×D2
  });

  it("counts REGISTERED only and excludes NOT_INTERESTED", () => {
    const facts = baseFacts();
    const driveRows = buildDriveReportRows(facts, parsePlacementReportQuery({}));
    const d1 = driveRows.find((r) => r.drive_id === DRIVE_1)!;
    expect(d1.registered_students).toBe(1);
  });

  it("counts PRESENT only; ABSENT and missing do not inflate present", () => {
    const facts = baseFacts();
    const driveRows = buildDriveReportRows(facts, parsePlacementReportQuery({}));
    const d1 = driveRows.find((r) => r.drive_id === DRIVE_1)!;
    expect(d1.present_students).toBe(1);
  });

  it("counts Final Selected only for PUBLISHED/CLOSED headers", () => {
    const facts = baseFacts();
    const selected = finalSelectedStudentsByDrive(facts);
    expect(selected.get(DRIVE_1)?.has(STUDENT_A)).toBe(true);
    expect(selected.get(DRIVE_2)?.has(STUDENT_C)).toBe(true);
    expect(selected.get(DRIVE_2)?.has(STUDENT_A)).toBeFalsy(); // DRAFT SELECTED excluded
    expect(selected.get(DRIVE_2)?.has(STUDENT_B)).toBeFalsy(); // RESULTS_DRAFT excluded
  });

  it("keeps draft Final Cleared visible in operational journey views but not published reports", () => {
    const facts = baseFacts();
    const publishedJourney = buildStudentJourneyRows(facts, parsePlacementReportQuery({}));
    const draftSelected = publishedJourney.find(
      (r) => r.student_id === STUDENT_A && r.drive_id === DRIVE_2,
    );
    expect(draftSelected?.final_selection).toBe("NONE");

    const operationalJourney = buildStudentJourneyRows(facts, parsePlacementReportQuery({}), {
      finalSelectionVisibility: "operational",
    });
    const operationalDraft = operationalJourney.find(
      (r) => r.student_id === STUDENT_A && r.drive_id === DRIVE_2,
    );
    expect(operationalDraft?.final_selection).toBe("SELECTED");

    const resultsDraft = operationalJourney.find(
      (r) => r.student_id === STUDENT_B && r.drive_id === DRIVE_2,
    );
    expect(resultsDraft?.final_selection).toBe("SELECTED");

    // Published KPI counts remain publish-gated.
    const selected = finalSelectedStudentsByDrive(facts);
    expect(selected.get(DRIVE_2)?.has(STUDENT_A)).toBeFalsy();
    expect(selected.get(DRIVE_2)?.has(STUDENT_B)).toBeFalsy();
  });

  it("preserves Not Cleared and Pending under operational visibility", () => {
    const facts = baseFacts({
      finalSelectionResults: [
        {
          final_selection_id: FS_DRAFT,
          drive_id: DRIVE_2,
          student_id: STUDENT_A,
          status: "NOT_SELECTED",
        },
      ],
    });
    const operational = buildStudentJourneyRows(facts, parsePlacementReportQuery({}), {
      finalSelectionVisibility: "operational",
    });
    expect(
      operational.find((r) => r.student_id === STUDENT_A && r.drive_id === DRIVE_2)?.final_selection,
    ).toBe("NOT_SELECTED");
    expect(
      operational.find((r) => r.student_id === STUDENT_B && r.drive_id === DRIVE_2)?.final_selection ??
        "NONE",
    ).toBe("NONE");
  });

  it("defines Offers Issued via published_at across terminal statuses and excludes draft/ready", () => {
    const summary = buildDashboardSummary(baseFacts());
    // ACCEPTED×2 + PUBLISHED + DECLINED + WITHDRAWN + EXPIRED = 6
    expect(summary.offersIssued).toBe(6);
    expect(summary.acceptedOffers).toBe(2);
    expect(summary.currentlyPublishedOffers).toBe(1);
    expect(summary.declinedOffers).toBe(1);
    expect(summary.withdrawnOffers).toBe(1);
    expect(summary.expiredOffers).toBe(1);
  });

  it("preserves multiple offers for one student×drive and dedupes unique people", () => {
    const facts = baseFacts();
    const summary = buildDashboardSummary(facts);
    expect(summary.acceptedOffers).toBe(2);
    expect(summary.joined).toBe(1);
    expect(summary.notJoined).toBe(1);
    expect(summary.uniqueStudentsWithAcceptedOffers).toBe(1);
    expect(summary.uniqueStudentsJoined).toBe(1);

    const journey = buildStudentJourneyRows(facts, parsePlacementReportQuery({}));
    const aliceD1 = journey.find(
      (r) => r.student_id === STUDENT_A && r.drive_id === DRIVE_1,
    )!;
    expect(aliceD1.offer_count).toBe(2);
    expect(aliceD1.offers).toHaveLength(2);
    expect(aliceD1.offers.map((o) => o.status).sort()).toEqual(["ACCEPTED", "ACCEPTED"]);
    expect(aliceD1.offers.map((o) => o.joining?.status).sort()).toEqual([
      "JOINED",
      "NOT_JOINED",
    ]);
  });

  it("treats ACCEPTED as distinct from JOINED", () => {
    const facts = baseFacts({
      joinings: [], // accepted offers but no joining rows
    });
    const summary = buildDashboardSummary(facts);
    expect(summary.acceptedOffers).toBe(2);
    expect(summary.joined).toBe(0);
    expect(summary.awaitingJoining).toBe(0);
  });

  it("computes frozen rates and returns null for zero denominators", () => {
    const summary = buildDashboardSummary(baseFacts());
    expect(summary.rates.offerAcceptanceRate).toBe(
      Math.round((2 / 6) * 10000) / 100,
    );
    expect(summary.rates.joiningConversionRate).toBe(50); // 1 joined / 2 accepted
    expect(summary.rates.uniqueStudentJoiningRate).toBe(100);

    const empty = buildDashboardSummary(
      baseFacts({
        offers: [],
        joinings: [],
        registrations: [],
        attendance: [],
        eligibilitySnapshots: [],
        eligibilityGenerations: [],
        finalSelectionResults: [],
      }),
    );
    expect(empty.rates.offerAcceptanceRate).toBeNull();
    expect(empty.rates.joiningConversionRate).toBeNull();
    expect(empty.rates.uniqueStudentJoiningRate).toBeNull();
    expect(empty.rates.registrationParticipationRate).toBeNull();
    expect(empty.rates.attendanceParticipationRate).toBeNull();
    expect(empty.rates.finalSelectionConversionRate).toBeNull();
    expect(empty).not.toHaveProperty("placementRate");
  });

  it("paginates with deterministic company-name order", () => {
    const rows = buildCompanyReportRows(baseFacts(), parsePlacementReportQuery({}));
    expect(rows.map((r) => r.company_name)).toEqual(["Acme Corp", "Beta Ltd"]);
    const page = paginateRows(rows, 1, 1);
    expect(page.total).toBe(2);
    expect(page.items).toHaveLength(1);
    expect(page.items[0]!.company_name).toBe("Acme Corp");
  });

  it("sorts drive report by drive_start_at desc then updated_at", () => {
    const rows = buildDriveReportRows(baseFacts(), parsePlacementReportQuery({}));
    expect(rows.map((r) => r.drive_id)).toEqual([DRIVE_2, DRIVE_1]);
  });

  it("does not leak institution B facts into institution A aggregation inputs", () => {
    // Service loads by institution_id; aggregation must not invent cross-inst rows.
    const facts = baseFacts({
      companies: [
        ...baseFacts().companies,
        {
          id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
          company_name: "Other Inst Co",
          status: "ACTIVE",
          institution_id: INST_B,
        },
      ],
      drives: [
        ...baseFacts().drives,
        {
          id: DRIVE_B,
          institution_id: INST_B,
          company_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
          drive_code: "XB",
          title: "Foreign Drive",
          job_role: "X",
          job_location: "X",
          status: "OPEN",
          drive_start_at: "2026-05-01T00:00:00Z",
          created_at: "2026-05-01T00:00:00Z",
          updated_at: "2026-05-01T00:00:00Z",
        },
      ],
    });
    // When service scopes correctly, INST_B rows never arrive. If they did by mistake,
    // company report still keys by company id — ensure filters.companyId isolation works.
    const filtered = buildCompanyReportRows(
      facts,
      parsePlacementReportQuery({ companyId: COMPANY_X }),
    );
    expect(filtered.every((r) => r.company_id === COMPANY_X)).toBe(true);
    expect(filtered.some((r) => r.company_name === "Other Inst Co")).toBe(false);
  });

  it("uses finalized_at for NOT_JOINED joining outcomes (actual_joining_date stays null)", () => {
    const journey = buildStudentJourneyRows(baseFacts(), parsePlacementReportQuery({}));
    const aliceD1 = journey.find(
      (r) => r.student_id === STUDENT_A && r.drive_id === DRIVE_1,
    )!;
    const notJoined = aliceD1.offers.find((o) => o.joining?.status === "NOT_JOINED");
    expect(notJoined?.joining?.actual_joining_date).toBeNull();
    expect(notJoined?.joining?.finalized_at).toBe("2026-07-15T10:00:00Z");
  });

  it("exposes privacy-safe journey fields only", () => {
    const row = buildStudentJourneyRows(baseFacts(), parsePlacementReportQuery({}))[0]!;
    expect(row).toHaveProperty("full_name");
    expect(row).toHaveProperty("register_number");
    expect(row).not.toHaveProperty("created_by");
    expect(row).not.toHaveProperty("updated_by");
    expect(row).not.toHaveProperty("published_by");
    expect(row).not.toHaveProperty("withdrawn_by");
    expect(row).not.toHaveProperty("finalized_by");
    expect(row).not.toHaveProperty("audit");
  });
});
