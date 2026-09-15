import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const entries = readFileSync(path.resolve(process.cwd(), "src/server/services/timetable/entries.ts"), "utf8");
const exceptions = readFileSync(path.resolve(process.cwd(), "src/server/services/timetable/exceptions.ts"), "utf8");

describe("timetable audit actions", () => {
  it("writes the required timetable audit actions", () => {
    expect(entries).toContain("TIMETABLE_CREATED");
    expect(entries).toContain("TIMETABLE_UPDATED");
    expect(entries).toContain("TIMETABLE_PUBLISHED");
    expect(entries).toContain("TIMETABLE_ARCHIVED");
    expect(exceptions).toContain("TIMETABLE_OCCURRENCE_CANCELLED");
    expect(exceptions).toContain("TIMETABLE_OCCURRENCE_RESCHEDULED");
  });
});
