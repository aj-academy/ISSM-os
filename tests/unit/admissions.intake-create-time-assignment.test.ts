import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function readEngine(): string {
  return readFileSync(
    path.resolve(process.cwd(), "src/server/services/admissions/intake/engine.ts"),
    "utf8",
  );
}

function extractAssignCreatedLead(source: string): string {
  const start = source.indexOf("async function assignCreatedLead");
  const end = source.indexOf("type CreatedLeadRef");
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return source.slice(start, end);
}

describe("admissions intake create-time assignment", () => {
  it("leaves leads unassigned unless preferredAssigneeId is set", () => {
    const fn = extractAssignCreatedLead(readEngine());

    expect(fn).toContain("if (payload.forceUnassigned)");
    expect(fn).toContain("preferredAssigneeId?.trim()");

    const earlyUnassigned = fn.indexOf("if (!preferredAssigneeId)");
    const resolveCall = fn.indexOf("resolveAssignee");
    expect(earlyUnassigned).toBeGreaterThan(-1);
    expect(resolveCall).toBeGreaterThan(earlyUnassigned);
  });
});