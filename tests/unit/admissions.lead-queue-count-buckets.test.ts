import { describe, expect, it } from "vitest";
import { bucketLeadQueueCountsFromRows } from "@/lib/admissions/lead-queue-count-buckets";

describe("bucketLeadQueueCountsFromRows", () => {
  const todayStart = "2026-11-30T00:00:00.000Z";
  const todayEnd = "2026-11-30T23:59:59.999Z";
  const userId = "user-1";

  it("buckets ALL / MY / UNASSIGNED / CONVERTED by length", () => {
    const counts = bucketLeadQueueCountsFromRows(
      [
        { assigned_to_user_id: null, status: "NEW", next_follow_up_at: null },
        { assigned_to_user_id: userId, status: "CONTACTED", next_follow_up_at: null },
        { assigned_to_user_id: "other", status: "CONVERTED", next_follow_up_at: null },
      ],
      { userId, todayStart, todayEnd, counsellorScoped: false },
    );
    expect(counts.ALL).toBe(3);
    expect(counts.MY).toBe(1);
    expect(counts.UNASSIGNED).toBe(1);
    expect(counts.ASSIGNED).toBe(2);
    expect(counts.CONVERTED).toBe(1);
  });

  it("zeros UNASSIGNED/ASSIGNED for counsellor-scoped portfolios", () => {
    const counts = bucketLeadQueueCountsFromRows(
      [{ assigned_to_user_id: userId, status: "NEW", next_follow_up_at: null }],
      { userId, todayStart, todayEnd, counsellorScoped: true },
    );
    expect(counts.ALL).toBe(1);
    expect(counts.MY).toBe(1);
    expect(counts.UNASSIGNED).toBe(0);
    expect(counts.ASSIGNED).toBe(0);
  });

  it("buckets follow-up windows against todayStart/todayEnd", () => {
    const counts = bucketLeadQueueCountsFromRows(
      [
        {
          assigned_to_user_id: userId,
          status: "FOLLOW_UP",
          next_follow_up_at: "2026-11-30T12:00:00.000Z",
        },
        {
          assigned_to_user_id: userId,
          status: "FOLLOW_UP",
          next_follow_up_at: "2026-11-29T12:00:00.000Z",
        },
      ],
      { userId, todayStart, todayEnd, counsellorScoped: false },
    );
    expect(counts.NEEDS_FOLLOW_UP).toBe(1);
    expect(counts.OVERDUE).toBe(1);
  });
});
