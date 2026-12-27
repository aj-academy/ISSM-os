import { describe, expect, it } from "vitest";
import { isUuid, parseUuid, parseUuidList } from "@/lib/ids/uuid";

describe("UUID guards", () => {
  it("accepts canonical UUIDs and rejects blank or malformed values", () => {
    expect(isUuid("11111111-1111-4111-8111-111111111111")).toBe(true);
    expect(isUuid("")).toBe(false);
    expect(isUuid("   ")).toBe(false);
    expect(isUuid("not-a-uuid")).toBe(false);
    expect(isUuid("11111111-1111-4111-8111-11111111111")).toBe(false);
    expect(parseUuid("")).toBeNull();
    expect(parseUuid("11111111-1111-4111-8111-111111111111")).toBe(
      "11111111-1111-4111-8111-111111111111",
    );
    expect(parseUuidList(["", "nope", "11111111-1111-4111-8111-111111111111"])).toEqual([
      "11111111-1111-4111-8111-111111111111",
    ]);
  });
});
