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
 * A historical row keeps its snapshot. The live qualification campus is ignored
 * even when that live value is a valid ALU/MUST code.
 */
function displayedHistoricalCampus(
  snapshot: string | null,
  liveQualificationCampus: "ALU" | "MUST",
) {
  void liveQualificationCampus;
  return historicalPlacementCampus(snapshot);
}

describe("placement campus history", () => {
  it("keeps an ALU snapshot when the live qualification is MUST", () => {
    expect(historicalPlacementCampus("ALU")).toBe("ALU");
    expect(historicalPlacementCampus(null)).toBeNull();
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
});
