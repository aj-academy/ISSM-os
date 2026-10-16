import { describe, expect, it } from "vitest";
import {
  deriveDeletionBatchStatus,
  parseDeletedLeadDateGroupList,
  parseDeletionBatchDetail,
  parseDeletionBatchList,
  parseDeletionBatchMutation,
  parseStaffDeletedLeadList,
} from "@/lib/data-protection/deletion-requests";

describe("deletion request batch parsers", () => {
  it("derives batch status from child counts", () => {
    expect(
      deriveDeletionBatchStatus({
        pending: 3,
        approved: 0,
        rejected: 0,
        cancelled: 0,
        total: 3,
      }),
    ).toBe("PENDING");
    expect(
      deriveDeletionBatchStatus({
        pending: 1,
        approved: 2,
        rejected: 0,
        cancelled: 0,
        total: 3,
      }),
    ).toBe("PARTIALLY_REVIEWED");
    expect(
      deriveDeletionBatchStatus({
        pending: 0,
        approved: 2,
        rejected: 1,
        cancelled: 0,
        total: 3,
      }),
    ).toBe("COMPLETED_MIXED");
    expect(
      deriveDeletionBatchStatus({
        pending: 0,
        approved: 3,
        rejected: 0,
        cancelled: 0,
        total: 3,
      }),
    ).toBe("APPROVED");
  });

  it("parses date groups newest-first payload", () => {
    const parsed = parseDeletedLeadDateGroupList({
      code: "OK",
      timezone: "Asia/Kolkata",
      total: 1,
      limit: 30,
      offset: 0,
      institutionId: "11111111-1111-4111-8111-111111111111",
      items: [
        {
          archivedDate: "2026-10-16",
          archivedTotal: 18,
          awaitingRequest: 12,
          pendingReview: 4,
          approved: 2,
          rejected: 0,
          cancelled: 0,
        },
      ],
    });
    expect(parsed.code).toBe("OK");
    expect(parsed.items[0]?.archivedDate).toBe("2026-10-16");
    expect(parsed.items[0]?.awaitingRequest).toBe(12);
  });

  it("marks selectable leads and disables pending ones", () => {
    const parsed = parseStaffDeletedLeadList({
      code: "OK",
      total: 2,
      limit: 50,
      offset: 0,
      items: [
        {
          leadId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          leadNumber: "ISSM-LEAD-1",
          displayName: "Eligible QA",
          deletedAt: "2026-10-16T10:00:00Z",
          eligibility: "ELIGIBLE",
          selectable: true,
        },
        {
          leadId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          leadNumber: "ISSM-LEAD-2",
          displayName: "Pending QA",
          deletedAt: "2026-10-16T11:00:00Z",
          eligibility: "ELIGIBLE",
          pendingRequestReference: "ISSM-DR-2026-000001",
          selectable: false,
        },
      ],
    });
    expect(parsed.items[0]?.selectable).toBe(true);
    expect(parsed.items[1]?.selectable).toBe(false);
    expect(parsed.items[1]?.pendingRequestReference).toBe("ISSM-DR-2026-000001");
  });

  it("parses batch list and detail", () => {
    const list = parseDeletionBatchList({
      code: "OK",
      total: 1,
      limit: 25,
      offset: 0,
      viewerIsGlobalSuperAdmin: true,
      items: [
        {
          id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
          batchReference: "ISSM-DRB-2026-000012",
          institutionId: "11111111-1111-4111-8111-111111111111",
          institutionName: "ISSM",
          requestedByUserId: "22222222-2222-4222-8222-222222222222",
          requesterName: "Admissions Admin",
          commonReason: "Test data cleanup batch reason",
          status: "PENDING",
          requestedAt: "2026-10-16T12:00:00Z",
          itemTotal: 10,
          pendingTotal: 10,
        },
      ],
    });
    expect(list.items[0]?.batchReference).toBe("ISSM-DRB-2026-000012");

    const detail = parseDeletionBatchDetail({
      code: "OK",
      id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      batchReference: "ISSM-DRB-2026-000012",
      institutionId: "11111111-1111-4111-8111-111111111111",
      institutionName: "ISSM",
      requestedByUserId: "22222222-2222-4222-8222-222222222222",
      requesterName: "Admissions Admin",
      commonReason: "Test data cleanup batch reason",
      status: "PENDING",
      requestedAt: "2026-10-16T12:00:00Z",
      itemTotal: 1,
      pendingTotal: 1,
      approvedTotal: 0,
      rejectedTotal: 0,
      viewerIsGlobalSuperAdmin: true,
      items: [
        {
          id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
          requestReference: "ISSM-DR-2026-000099",
          leadId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          leadNumber: "ISSM-LEAD-1",
          displayName: "Eligible QA",
          status: "PENDING",
          requestReason: "Test data cleanup batch reason",
          requestedAt: "2026-10-16T12:00:00Z",
          eligibility: "ELIGIBLE",
          decisionEligible: true,
        },
      ],
    });
    expect(detail.items[0]?.decisionEligible).toBe(true);
    expect(detail.purgeAuthorized).toBe(false);
  });

  it("parses batch mutation with per-item outcomes", () => {
    const parsed = parseDeletionBatchMutation({
      code: "CREATED",
      id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      batchReference: "ISSM-DRB-2026-000012",
      status: "PENDING",
      createdCount: 2,
      duplicateCount: 1,
      failedCount: 0,
      items: [
        { leadId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", code: "CREATED" },
        {
          leadId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          code: "DUPLICATE_PENDING",
          requestReference: "ISSM-DR-2026-000001",
        },
      ],
      purgeAuthorized: false,
    });
    expect(parsed.createdCount).toBe(2);
    expect(parsed.duplicateCount).toBe(1);
    expect(parsed.items[1]?.code).toBe("DUPLICATE_PENDING");
  });
});
