import { describe, expect, it } from "vitest";
import {
  assertCommunicationTestTargetRefused,
  projectRefFromSupabaseUrl,
} from "../../scripts/lib/refuse-production-migration-writer.mjs";

describe("communication test target guard", () => {
  it("reads a project ref from a Supabase URL", () => {
    expect(projectRefFromSupabaseUrl("https://devprojectrefexample.supabase.co")).toBe(
      "devprojectrefexample",
    );
  });

  it("refuses the production project with no override", () => {
    expect(() => assertCommunicationTestTargetRefused("ulfpefapjpglqrqbmgxp")).toThrow(/refused/);
    expect(() =>
      assertCommunicationTestTargetRefused("https://ulfpefapjpglqrqbmgxp.supabase.co"),
    ).toThrow(/refused/);
    expect(() => assertCommunicationTestTargetRefused("")).toThrow(/refused/);
  });

  it("accepts a different project ref", () => {
    expect(() => assertCommunicationTestTargetRefused("devprojectrefexample")).not.toThrow();
  });
});