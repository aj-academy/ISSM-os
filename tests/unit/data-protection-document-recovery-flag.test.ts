import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DOCUMENT_RECOVERY_FLAG_ENV,
  parseDocumentRecoveryEnabledFlag,
} from "@/lib/data-protection/document-recovery-flag";
import { SERVER_ONLY_ENV_KEYS } from "@/lib/env/server-only-keys";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("document recovery feature gate", () => {
  it("defaults off for absent, empty, and non-true values", () => {
    expect(parseDocumentRecoveryEnabledFlag(undefined)).toBe(false);
    expect(parseDocumentRecoveryEnabledFlag(null)).toBe(false);
    expect(parseDocumentRecoveryEnabledFlag("")).toBe(false);
    expect(parseDocumentRecoveryEnabledFlag("false")).toBe(false);
    expect(parseDocumentRecoveryEnabledFlag("0")).toBe(false);
    expect(parseDocumentRecoveryEnabledFlag("no")).toBe(false);
    expect(parseDocumentRecoveryEnabledFlag("enabled")).toBe(false);
    expect(parseDocumentRecoveryEnabledFlag("TRUE ")).toBe(true);
    expect(parseDocumentRecoveryEnabledFlag("true")).toBe(true);
    expect(parseDocumentRecoveryEnabledFlag("1")).toBe(true);
    expect(parseDocumentRecoveryEnabledFlag("yes")).toBe(true);
  });

  it("keeps the flag server-only and gates mutation entry points", () => {
    expect(DOCUMENT_RECOVERY_FLAG_ENV).toBe("ISSM_DOCUMENT_RECOVERY_ENABLED");
    expect(SERVER_ONLY_ENV_KEYS).toContain("ISSM_DOCUMENT_RECOVERY_ENABLED");

    const gate = read("src/server/services/data-protection/document-recovery-gate.ts");
    expect(gate).toContain('import "server-only"');
    expect(gate).toContain("assertDocumentRecoveryEnabled");
    expect(gate).toContain("FORBIDDEN");

    const service = read("src/server/services/data-protection/document-recovery.ts");
    const quarantine = service.indexOf("export async function quarantineAdmissionApplicationDocument");
    const restore = service.indexOf("export async function restoreDocumentRecovery");
    const gateCall = "assertDocumentRecoveryEnabled()";
    expect(service.indexOf(gateCall, quarantine)).toBeGreaterThan(quarantine);
    expect(service.indexOf(gateCall, quarantine)).toBeLessThan(
      service.indexOf("data_protection_begin_document_quarantine", quarantine),
    );
    expect(service.indexOf(gateCall, restore)).toBeGreaterThan(restore);
    expect(service.indexOf(gateCall, restore)).toBeLessThan(
      service.indexOf("data_protection_finalize_document_restore", restore),
    );

    const storage = read("src/server/services/data-protection/document-quarantine-storage.ts");
    expect(storage).toContain("assertDocumentRecoveryEnabled()");
    expect(storage.indexOf("assertDocumentRecoveryEnabled()")).toBeLessThan(
      storage.indexOf("createServiceRoleClient()", storage.indexOf("copyAdmissionDocumentToQuarantine")),
    );

    const page = read("src/app/(protected)/super-admin/data-protection/documents/page.tsx");
    expect(page).toContain("isDocumentRecoveryEnabled");
    expect(page).toContain("enabled={recoveryEnabled}");

    const ui = read("src/components/super-admin/data-protection-documents-workspace.tsx");
    expect(ui).toContain("Document Recovery not yet enabled");
    expect(ui).toContain("enabled = false");

    const panel = read("src/components/admissions/application-documents-panel.tsx");
    expect(panel).toContain("documentRecoveryEnabled");
    expect(panel).toContain("documentRecoveryEnabled &&");

    const envExample = read(".env.example");
    expect(envExample).toContain("ISSM_DOCUMENT_RECOVERY_ENABLED=false");
    expect(envExample).toContain("ISSM_DOCUMENT_RECOVERY_DATABASE_URL=");
    expect(envExample).not.toMatch(/NEXT_PUBLIC_.*DOCUMENT_RECOVERY/);
  });
});
