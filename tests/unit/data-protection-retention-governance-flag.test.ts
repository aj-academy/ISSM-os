import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  RETENTION_GOVERNANCE_FLAG_ENV,
  parseRetentionGovernanceEnabledFlag,
} from "@/lib/data-protection/retention-governance-flag";
import { SERVER_ONLY_ENV_KEYS } from "@/lib/env/server-only-keys";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("retention governance feature gate", () => {
  it("defaults off for absent, empty, and non-true values", () => {
    expect(parseRetentionGovernanceEnabledFlag(undefined)).toBe(false);
    expect(parseRetentionGovernanceEnabledFlag(null)).toBe(false);
    expect(parseRetentionGovernanceEnabledFlag("")).toBe(false);
    expect(parseRetentionGovernanceEnabledFlag("false")).toBe(false);
    expect(parseRetentionGovernanceEnabledFlag("0")).toBe(false);
    expect(parseRetentionGovernanceEnabledFlag("TRUE ")).toBe(true);
    expect(parseRetentionGovernanceEnabledFlag("true")).toBe(true);
    expect(parseRetentionGovernanceEnabledFlag("1")).toBe(true);
    expect(parseRetentionGovernanceEnabledFlag("yes")).toBe(true);
  });

  it("keeps the flag server-only and gates nav, route, and actions", () => {
    expect(RETENTION_GOVERNANCE_FLAG_ENV).toBe("ISSM_RETENTION_GOVERNANCE_ENABLED");
    expect(SERVER_ONLY_ENV_KEYS).toContain("ISSM_RETENTION_GOVERNANCE_ENABLED");

    const gate = read("src/server/services/data-protection/retention-governance-gate.ts");
    expect(gate).toContain('import "server-only"');
    expect(gate).toContain("assertRetentionGovernanceEnabled");
    expect(gate).toContain("FORBIDDEN");

    const service = read("src/server/services/data-protection/retention-governance.ts");
    expect(service).toContain("assertRetentionGovernanceEnabled");
    expect(service).toContain("requireRetentionGovernanceAccess");

    const actions = read("src/server/actions/data-protection-retention.ts");
    expect(actions).toContain("assertRetentionGovernanceEnabled");

    const page = read("src/app/(protected)/super-admin/data-protection/retention/page.tsx");
    expect(page).toContain("isRetentionGovernanceEnabled");
    expect(page).toContain("enabled={enabled}");

    const ui = read("src/components/super-admin/data-protection-retention-workspace.tsx");
    expect(ui).toContain("Retention governance not yet enabled");
    expect(ui).toContain("enabled = false");

    const shell = read("src/components/layout/dashboard-shell.tsx");
    expect(shell).toContain("data-protection-retention");
    expect(shell).toContain("isRetentionGovernanceEnabled");

    const envExample = read(".env.example");
    expect(envExample).toContain("ISSM_RETENTION_GOVERNANCE_ENABLED=false");
    expect(envExample).not.toMatch(/NEXT_PUBLIC_.*RETENTION_GOVERNANCE/);
  });
});
