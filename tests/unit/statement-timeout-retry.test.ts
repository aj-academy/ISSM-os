import { describe, expect, it } from "vitest";
import {
  isStatementTimeoutError,
  shouldRetryTransientRead,
} from "@/lib/network/statement-timeout";

describe("statement timeout retry boundary", () => {
  it("recognises SQLSTATE 57014 and the PostgreSQL cancellation message", () => {
    expect(isStatementTimeoutError({ code: "57014", message: "canceling statement due to statement timeout" })).toBe(true);
    expect(isStatementTimeoutError({ code: "PGRST202", message: "function not found" })).toBe(false);
    expect(isStatementTimeoutError({ message: "fetch failed" })).toBe(false);
  });

  it("retries a dropped connection and does not retry a statement timeout", () => {
    expect(shouldRetryTransientRead({ code: "57014", message: "canceling statement due to statement timeout" })).toBe(false);
    expect(shouldRetryTransientRead(Object.assign(new Error("timeout"), { code: "57014" }))).toBe(false);
    expect(shouldRetryTransientRead(new Error("fetch failed"))).toBe(true);
    expect(shouldRetryTransientRead({ code: "503", message: "upstream unavailable" })).toBe(true);
  });
});
