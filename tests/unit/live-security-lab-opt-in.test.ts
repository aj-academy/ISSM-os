import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  liveIdentitiesConfigured,
  liveSecurityLabOptIn,
} from "../helpers/live-supabase";

const ROOT = path.resolve(__dirname, "../..");

describe("live security lab opt-in", () => {
  const previous = process.env.ISSM_LIVE_SECURITY_LAB;

  afterEach(() => {
    if (previous === undefined) delete process.env.ISSM_LIVE_SECURITY_LAB;
    else process.env.ISSM_LIVE_SECURITY_LAB = previous;
  });

  it("documents fail-closed targeting in the helper module", () => {
    const source = readFileSync(path.join(ROOT, "tests/helpers/live-supabase.ts"), "utf8");
    expect(source).toContain("ISSM_LIVE_SECURITY_LAB");
    expect(source).toContain("liveSecurityLabOptIn");
    expect(source).toContain("admissions QA alone is not the security lab");
  });

  it("refuses live identity suite without explicit lab opt-in", () => {
    delete process.env.ISSM_LIVE_SECURITY_LAB;
    expect(liveSecurityLabOptIn()).toBe(false);
    expect(liveIdentitiesConfigured()).toBe(false);
  });

  it("allows opt-in flag values 1/true/yes", () => {
    process.env.ISSM_LIVE_SECURITY_LAB = "1";
    expect(liveSecurityLabOptIn()).toBe(true);
    process.env.ISSM_LIVE_SECURITY_LAB = "true";
    expect(liveSecurityLabOptIn()).toBe(true);
    process.env.ISSM_LIVE_SECURITY_LAB = "yes";
    expect(liveSecurityLabOptIn()).toBe(true);
  });

  it("gsa.live fails closed instead of soft-passing missing identities", () => {
    const source = readFileSync(path.join(ROOT, "tests/integration/gsa.live.test.ts"), "utf8");
    expect(source).toContain("liveSecurityLabOptIn");
    expect(source).toContain("ctx.skip");
    expect(source).not.toMatch(/expect\(true\)\.toBe\(true\)/);
  });
});
