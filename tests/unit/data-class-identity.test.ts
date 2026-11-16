import { describe, expect, it } from "vitest";
import {
  applyExcludeSyntheticEmails,
  isRealDataClass,
  isSyntheticIdentityEmail,
  isTestDataClass,
  resolveDataClass,
} from "@/lib/identity/data-class";

describe("data-class identity helpers", () => {
  it("classifies @issm.test emails as synthetic", () => {
    expect(isSyntheticIdentityEmail("dev.gsa@issm.test")).toBe(true);
    expect(isSyntheticIdentityEmail("student@college.edu")).toBe(false);
    expect(isSyntheticIdentityEmail("x@sub.issm.test")).toBe(true);
  });

  it("prefers stored data_class over email heuristic", () => {
    expect(resolveDataClass({ dataClass: "REAL", email: "dev@issm.test" })).toBe("REAL");
    expect(resolveDataClass({ dataClass: "TEST", email: "real@college.edu" })).toBe("TEST");
    expect(resolveDataClass({ email: "dev@issm.test" })).toBe("TEST");
    expect(isRealDataClass({ email: "dean@college.edu" })).toBe(true);
    expect(isTestDataClass({ email: "qa@issm.test" })).toBe(true);
  });

  it("applyExcludeSyntheticEmails chains .not for @issm.test", () => {
    const calls: Array<[string, string, string]> = [];
    const query = {
      not(column: string, operator: string, value: string) {
        calls.push([column, operator, value]);
        return this;
      },
    };
    applyExcludeSyntheticEmails(query);
    expect(calls).toEqual([
      ["email", "ilike", "%@issm.test"],
      ["email", "ilike", "%.issm.test"],
      ["email", "ilike", "%@issm.example"],
      ["email", "ilike", "%@pending-email.issm.invalid"],
    ]);
  });
});
