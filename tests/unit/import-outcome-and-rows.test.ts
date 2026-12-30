import { describe, expect, it } from "vitest";
import { runBoundedPool, studentImportConcurrency } from "@/lib/imports/bounded-pool";
import { detectEmailTypo } from "@/lib/imports/email-typos";
import { visibleRowWindow } from "@/lib/imports/import-rows";
import {
  canRetryImport,
  deriveImportOutcome,
  finalImportStatus,
  importOutcomeMessage,
} from "@/lib/imports/job-outcome";

const job = (status: string, imported: number, skipped: number, failed: number) => ({
  status,
  imported_rows: imported,
  skipped_rows: skipped,
  failed_rows: failed,
});

describe("import outcomes", () => {
  it("corrects the historical job that stored COMPLETED with 0 of 134 imported", () => {
    const historical = job("COMPLETED", 0, 134, 0);
    expect(deriveImportOutcome(historical)).toBe("FAILED");
    expect(canRetryImport(historical)).toBe(true);
    expect(importOutcomeMessage(historical)).toBe(
      "Import failed: 0 imported, 134 skipped due to conflicts. No records were created.",
    );
  });

  it.each([
    [job("COMPLETED", 134, 0, 0), "COMPLETED"],
    [job("COMPLETED", 130, 3, 1), "COMPLETED_WITH_ERRORS"],
    [job("IMPORTING", 40, 2, 0), "IMPORTING"],
    [job("PREVIEWED", 0, 2, 0), "PREVIEWED"],
  ])("derives %o as %s", (input, expected) => {
    expect(deriveImportOutcome(input)).toBe(expected);
  });

  it("stores FAILED when nothing was imported", () => {
    expect(finalImportStatus({ imported: 0, skipped: 1, failed: 0 })).toBe("FAILED");
    expect(finalImportStatus({ imported: 1, skipped: 1, failed: 0 })).toBe("COMPLETED");
  });
});

describe("email review", () => {
  it("flags likely typos and leaves real domains alone", () => {
    expect(detectEmailTypo("a@gamil.com")).toMatchObject({ suggestedDomain: "gmail.com" });
    expect(detectEmailTypo("a@gmail.con")).toMatchObject({ suggestedDomain: "gmail.com" });
    for (const address of ["a@gmail.com", "a@must.edu.my", "a@issm.in", "a@yahoo.co.in"]) {
      expect(detectEmailTypo(address)).toBeNull();
    }
  });
});

describe("bounded work", () => {
  it("never exceeds the limit and stops starting work when told to", async () => {
    let active = 0;
    let peak = 0;
    let done = 0;
    await runBoundedPool(
      Array.from({ length: 30 }, (_, i) => i),
      4,
      async () => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((resolve) => setTimeout(resolve, 1));
        active -= 1;
        done += 1;
      },
      () => done >= 10,
    );
    expect(peak).toBe(4);
    expect(done).toBeLessThan(30);
  });

  it("caps configured concurrency", () => {
    expect(studentImportConcurrency("")).toBe(5);
    expect(studentImportConcurrency("3")).toBe(3);
    expect(studentImportConcurrency("500")).toBe(10);
  });
});

describe("preview windowing", () => {
  it("mounts a small slice of 1,000 rows and reaches both ends", () => {
    const base = { viewportHeight: 600, rowHeight: 56, total: 1000 };
    expect(visibleRowWindow({ ...base, scrollTop: 0 }).start).toBe(0);
    const middle = visibleRowWindow({ ...base, scrollTop: 28_000 });
    expect(middle.end - middle.start).toBeLessThan(50);
    expect(visibleRowWindow({ ...base, scrollTop: 56_000 - 600 }).end).toBe(1000);
  });
});
