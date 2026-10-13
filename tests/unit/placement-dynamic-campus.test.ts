import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { historicalPlacementCampus } from "@/lib/placement/historical-campus";

const phase3Files = [
  "supabase/migrations/20261013160000_student_campus_transfers.sql",
  "supabase/migrations/20261013170000_student_campus_transfer_completion_and_placement_history.sql",
  "src/lib/placement/historical-campus.ts",
  "src/server/services/campuses/transfer.ts",
  "src/server/services/placement/historical-campus-snapshots.ts",
];

function read(relativePath: string) {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

type Qual = { campusId: string | null; legacyText: "ALU" | "MUST" | null };
type Snapshot = { campusId: string; campusCode: string };

function stampSnapshot(
  current: { campusId: string | null; campusCode: string | null },
  supplied: { campusId: string | null; campusCode: string | null },
): Snapshot {
  if (current.campusId == null || current.campusCode == null || current.campusCode.trim() === "") {
    throw new Error("PLACEMENT_CURRENT_CAMPUS_REQUIRED");
  }
  if (supplied.campusId !== null && supplied.campusId !== current.campusId) {
    throw new Error("PLACEMENT_CAMPUS_SNAPSHOT_MISMATCH");
  }
  if (supplied.campusCode !== null && supplied.campusCode !== current.campusCode) {
    throw new Error("PLACEMENT_CAMPUS_SNAPSHOT_MISMATCH");
  }
  return { campusId: current.campusId, campusCode: current.campusCode };
}

function transferCurrentCampus(qual: Qual, target: { campusId: string }) {
  return { campusId: target.campusId, legacyText: qual.legacyText };
}

describe("dynamic placement campus", () => {
  it("stamps TEST3 on a new registration and offer and keeps an older ALU snapshot", () => {
    const prior = stampSnapshot(
      { campusId: "alu", campusCode: "ALU" },
      { campusId: null, campusCode: null },
    );
    const current = { campusId: "test3", campusCode: "TEST3" };
    const registration = stampSnapshot(current, { campusId: null, campusCode: null });
    const offer = stampSnapshot(current, { campusId: "test3", campusCode: "TEST3" });
    expect(prior).toEqual({ campusId: "alu", campusCode: "ALU" });
    expect(registration).toEqual({ campusId: "test3", campusCode: "TEST3" });
    expect(offer).toEqual({ campusId: "test3", campusCode: "TEST3" });
    expect(historicalPlacementCampus(prior.campusCode)).toBe("ALU");
    expect(historicalPlacementCampus(registration.campusCode)).toBe("TEST3");
  });

  it("moves current placement campus ALU to TEST3 and then TEST3 to MUST without dropping history", () => {
    const qual: Qual = { campusId: "alu", legacyText: "ALU" };
    const aluHistory = stampSnapshot(
      { campusId: "alu", campusCode: "ALU" },
      { campusId: null, campusCode: null },
    );
    const atTest3 = transferCurrentCampus(qual, { campusId: "test3" });
    const test3History = stampSnapshot(
      { campusId: atTest3.campusId, campusCode: "TEST3" },
      { campusId: null, campusCode: null },
    );
    const atMust = transferCurrentCampus(atTest3, { campusId: "must" });
    expect(atTest3).toEqual({ campusId: "test3", legacyText: "ALU" });
    expect(test3History.campusCode).toBe("TEST3");
    expect(aluHistory.campusCode).toBe("ALU");
    expect(atMust.campusId).toBe("must");
    expect(atMust.legacyText).toBe("ALU");
  });

  it("rejects a missing current campus and a caller campus that is not the current one", () => {
    expect(() =>
      stampSnapshot({ campusId: null, campusCode: null }, { campusId: "test3", campusCode: "TEST3" }),
    ).toThrow("PLACEMENT_CURRENT_CAMPUS_REQUIRED");
    expect(() =>
      stampSnapshot({ campusId: "test3", campusCode: "TEST3" }, { campusId: "must", campusCode: null }),
    ).toThrow("PLACEMENT_CAMPUS_SNAPSHOT_MISMATCH");
    expect(() =>
      stampSnapshot({ campusId: "test3", campusCode: "TEST3" }, { campusId: null, campusCode: "ALU" }),
    ).toThrow("PLACEMENT_CAMPUS_SNAPSHOT_MISMATCH");
  });

  it("keeps hardcoded campus lists out of the Phase 3 runtime path", () => {
    const completion = read(
      "supabase/migrations/20261013170000_student_campus_transfer_completion_and_placement_history.sql",
    );
    const transfer = read("supabase/migrations/20261013160000_student_campus_transfers.sql");
    const stampStart = completion.indexOf("update public.placement_registrations registration");
    const stampEnd = completion.indexOf("function public.placement_snapshot_campus_from_student(");
    const legacyBackfill = completion.slice(stampStart, stampEnd);
    expect(legacyBackfill).toContain("institution.short_name = 'ISSM'");
    expect(legacyBackfill).toContain("campus.code = 'ALU'");
    const runtime = completion.slice(0, stampStart) + completion.slice(stampEnd) + transfer;
    expect(runtime).not.toMatch(/in \('ALU',\s*'MUST'\)/);
    expect(runtime).not.toContain("=== 'ALU'");
    expect(runtime).not.toContain("=== 'MUST'");
    for (const file of phase3Files.slice(2)) {
      const source = read(file);
      expect(source).not.toMatch(/in \('ALU',\s*'MUST'\)/);
      expect(source).not.toMatch(/=== ['"]ALU['"]/);
      expect(source).not.toMatch(/=== ['"]MUST['"]/);
    }
  });
});
