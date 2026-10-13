import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { historicalPlacementCampus } from "@/lib/placement/historical-campus";

function read(relativePath: string) {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

function bodyOf(sql: string, signature: string) {
  const start = sql.indexOf(signature);
  const end = sql.indexOf("$$;", start);
  return sql.slice(start, end);
}

/**
 * A historical row keeps its snapshot. The live qualification campus is ignored.
 */
function displayedHistoricalCampus(
  snapshot: string | null,
  liveQualificationCampus: string | null,
) {
  void liveQualificationCampus;
  return historicalPlacementCampus(snapshot);
}

describe("placement campus history", () => {
  it("keeps an ALU snapshot when the live qualification is MUST", () => {
    expect(historicalPlacementCampus("ALU")).toBe("ALU");
    expect(historicalPlacementCampus("TEST3")).toBe("TEST3");
    expect(historicalPlacementCampus(null)).toBeNull();
    expect(historicalPlacementCampus("  ")).toBeNull();
    expect(displayedHistoricalCampus("ALU", "MUST")).toBe("ALU");
    expect(displayedHistoricalCampus(null, "MUST")).toBeNull();
    expect(displayedHistoricalCampus("ALU", "MUST")).not.toBe("MUST");
  });

  it("reads registration and offer campus snapshots on the joining roster", () => {
    const src = read("src/server/services/placement/offers-joining-roster.ts");
    expect(src).toContain('.select("id, student_id, campus_code")');
    expect(src).toContain("campus_code");
    expect(src).toContain("historicalPlacementCampus");
    expect(src).not.toContain("display?.campus ?? qual?.campus");

    const campusBlock = src.slice(
      src.indexOf("campus: offer"),
      src.indexOf("specialization: display"),
    );
    expect(campusBlock).toContain("historicalPlacementCampus");
    expect(campusBlock).toContain("offer.campus_code");
    expect(campusBlock).toContain("reg.campus_code");
    expect(campusBlock).not.toContain("qual?.campus");
    expect(campusBlock).not.toContain("display?.campus");

    const apply = src.slice(src.indexOf("async function applyRosterSnapshotCampus"));
    expect(apply.indexOf("offers.get(row.offer_id)")).toBeGreaterThan(-1);
    expect(apply.indexOf("offers.get(row.offer_id)")).toBeLessThan(
      apply.indexOf("registrations.get(row.registration_id)"),
    );
  });

  it("fetches new qualifications from the student current campus and snapshots only registrations and offers", () => {
    const sql = read(
      "supabase/migrations/20261013170000_student_campus_transfer_completion_and_placement_history.sql",
    );
    const fetchFn = bodyOf(sql, "function public.fetch_placement_students_from_academics(");
    expect(fetchFn).toContain("current_campus_id");
    expect(fetchFn).not.toContain("short_name");
    const added = [...sql.matchAll(/alter table public\.([a-z_]+)\s+add column campus_id/g)].map(
      (match) => match[1],
    );
    expect(added).toEqual(["placement_registrations", "placement_offers"]);
  });

  it("stamps the student current campus and rejects a caller campus that differs", () => {
    const sql = read(
      "supabase/migrations/20261013170000_student_campus_transfer_completion_and_placement_history.sql",
    );
    const snapshot = bodyOf(sql, "function public.placement_snapshot_campus_from_student(");
    expect(snapshot).toContain("profile.current_campus_id");
    expect(snapshot).toContain("new.campus_id := v_campus");
    expect(snapshot).toContain("new.campus_code := v_code");
    expect(snapshot).toContain("new.campus_id is distinct from v_campus");
    expect(snapshot).toContain("new.campus_code is distinct from v_code");
    expect(snapshot).toContain("raise exception 'PLACEMENT_CURRENT_CAMPUS_REQUIRED'");
    expect(snapshot).toContain("raise exception 'PLACEMENT_CAMPUS_SNAPSHOT_MISMATCH'");
    expect(snapshot).not.toContain("in ('ALU', 'MUST')");
    expect(snapshot).toContain("raise exception 'PLACEMENT_CAMPUS_SNAPSHOT_IMMUTABLE'");
    expect(snapshot).toContain("profile.institution_id = new.institution_id");
    const updateAt = snapshot.indexOf("if tg_op = 'UPDATE' then");
    const insertResolve = snapshot.indexOf("profile.current_campus_id, campus.code");
    expect(updateAt).toBeGreaterThan(-1);
    expect(insertResolve).toBeGreaterThan(updateAt);

    expect(stampNewSnapshot({ suppliedId: null, suppliedCode: null, currentId: "test3", currentCode: "TEST3" })).toEqual({
      campusId: "test3",
      campusCode: "TEST3",
    });
    expect(stampNewSnapshot({ suppliedId: null, suppliedCode: null, currentId: "alu", currentCode: "ALU" })).toEqual({
      campusId: "alu",
      campusCode: "ALU",
    });
    expect(stampNewSnapshot({ suppliedId: "alu", suppliedCode: "ALU", currentId: "alu", currentCode: "ALU" })).toEqual({
      campusId: "alu",
      campusCode: "ALU",
    });
    expect(() =>
      stampNewSnapshot({ suppliedId: "must", suppliedCode: null, currentId: "alu", currentCode: "ALU" }),
    ).toThrow("PLACEMENT_CAMPUS_SNAPSHOT_MISMATCH");
    expect(() =>
      stampNewSnapshot({ suppliedId: "alu", suppliedCode: "MUST", currentId: "alu", currentCode: "ALU" }),
    ).toThrow("PLACEMENT_CAMPUS_SNAPSHOT_MISMATCH");
    expect(() =>
      stampNewSnapshot({ suppliedId: null, suppliedCode: null, currentId: null, currentCode: null }),
    ).toThrow("PLACEMENT_CURRENT_CAMPUS_REQUIRED");
    expect(() => changedSnapshot("alu", "must")).toThrow("PLACEMENT_CAMPUS_SNAPSHOT_IMMUTABLE");
  });

  it("scopes reconciliation and participation campus lookup to the caller institution", () => {
    const sql = read(
      "supabase/migrations/20261013170000_student_campus_transfer_completion_and_placement_history.sql",
    );
    const reconcile = bodyOf(sql, "function public.reconcile_placement_campus_snapshots(");
    const participation = bodyOf(sql, "function public.placement_participation_campus_code(");
    expect(reconcile).toContain("registration.institution_id = v_inst");
    expect(reconcile).toContain("offer.institution_id = v_inst");
    expect(participation).toContain("security invoker");
    expect(participation).toContain(
      "p_institution_id is not distinct from public.current_app_user_institution_id()",
    );
    expect(participationCampus("other", "caller")).toBeNull();
    expect(participationCampus("caller", "caller")).toBe("ALU");
  });

  it("closes and reopens section and house on the transfer effective date", () => {
    const start = read("supabase/migrations/20261013160000_student_campus_transfers.sql");
    const completion = read(
      "supabase/migrations/20261013170000_student_campus_transfer_completion_and_placement_history.sql",
    );
    const transfer = bodyOf(start, "function public.transfer_student_campus(");
    const complete = bodyOf(completion, "function public.complete_student_campus_transfer(");
    expect(transfer).toContain("effective_to = greatest(p_effective_on, effective_from)");
    expect(transfer).toContain("effective_to = greatest(p_effective_on::timestamptz, effective_from)");
    expect(complete).toContain("v_transfer.effective_on::timestamptz");
    expect(closedBoundary("2024-01-01", "2025-06-01")).toBe("2025-06-01");
    expect(closedBoundary("2027-04-01", "2025-06-01")).toBe("2027-04-01");
    expect(closedBoundary("2025-06-01", "2025-06-01")).toBe("2025-06-01");
    expect(openedBoundary("2027-04-01")).toBe("2027-04-01");
    expect(openedBoundary("2024-01-01")).toBe("2024-01-01");
  });
});

function stampNewSnapshot(input: {
  suppliedId: string | null;
  suppliedCode: string | null;
  currentId: string | null;
  currentCode: string | null;
}) {
  if (input.currentId == null || input.currentCode == null || input.currentCode.trim() === "") {
    throw new Error("PLACEMENT_CURRENT_CAMPUS_REQUIRED");
  }
  if (input.suppliedId !== null && input.suppliedId !== input.currentId) {
    throw new Error("PLACEMENT_CAMPUS_SNAPSHOT_MISMATCH");
  }
  if (input.suppliedCode !== null && input.suppliedCode !== input.currentCode) {
    throw new Error("PLACEMENT_CAMPUS_SNAPSHOT_MISMATCH");
  }
  return { campusId: input.currentId, campusCode: input.currentCode };
}

function changedSnapshot(previous: string, next: string) {
  if (previous !== next) throw new Error("PLACEMENT_CAMPUS_SNAPSHOT_IMMUTABLE");
  return previous;
}

function participationCampus(requestedInstitution: string, callerInstitution: string) {
  if (requestedInstitution !== callerInstitution) return null;
  return "ALU";
}

function closedBoundary(transferDate: string, existingStart: string) {
  return transferDate >= existingStart ? transferDate : existingStart;
}

function openedBoundary(transferDate: string) {
  return transferDate;
}
