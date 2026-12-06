import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SERVER_ONLY_ENV_KEYS } from "@/lib/env/server-only-keys";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("document recovery Gate B executor wiring", () => {
  it("keeps the executor database URL server-only and default-empty", () => {
    expect(SERVER_ONLY_ENV_KEYS).toContain("ISSM_DOCUMENT_RECOVERY_DATABASE_URL");

    const envExample = read(".env.example");
    expect(envExample).toContain("ISSM_DOCUMENT_RECOVERY_DATABASE_URL=");
    expect(envExample).not.toMatch(/NEXT_PUBLIC_.*DOCUMENT_RECOVERY_DATABASE/);

    const serverEnv = read("src/lib/env/server.ts");
    expect(serverEnv).toContain(
      'ISSM_DOCUMENT_RECOVERY_DATABASE_URL: z.string().optional().default("")',
    );

    const executor = read("src/server/db/document-recovery-executor.ts");
    expect(executor).toContain('DOCUMENT_RECOVERY_DATABASE_URL_ENV = "ISSM_DOCUMENT_RECOVERY_DATABASE_URL"');
    expect(executor).toContain(
      'DOCUMENT_RECOVERY_EXECUTOR_ROLE = "issm_document_recovery_executor"',
    );
  });

  it("uses SET LOCAL ROLE + JWT sub and never grants authenticated PostgREST EXECUTE", () => {
    const executor = read("src/server/db/document-recovery-executor.ts");
    expect(executor).toContain('import "server-only"');
    expect(executor).toContain("set local role");
    expect(executor).toContain("issm_document_recovery_executor");
    expect(executor).toContain("request.jwt.claim.sub");
    expect(executor).toContain("request.jwt.claims");
    expect(executor).not.toContain("createServiceRoleClient");
    expect(executor).not.toContain("createAuthenticatedServerClient");

    const gateB = read("supabase/migrations/20261019140000_data_protection_gate_b_latch.sql");
    expect(gateB).toContain("document_recovery_mutations_enabled boolean not null default false");
    expect(gateB).toMatch(
      /revoke all on function public\.data_protection_begin_document_quarantine[\s\S]*?from public, anon, authenticated, service_role/i,
    );
    const beginGrants = gateB.match(
      /grant execute on function public\.data_protection_begin_document_quarantine\([^)]*\)\s+to\s+(\w+)/gi,
    );
    expect(beginGrants?.length).toBe(1);
    expect(beginGrants?.[0]).toMatch(/to issm_document_recovery_executor/i);
    expect(gateB).not.toMatch(
      /grant execute on function public\.data_protection_\w+\([^)]*\)\s+to\s+authenticated/i,
    );
  });

  it("routes all mutating RPCs through the executor helper", () => {
    const service = read("src/server/services/data-protection/document-recovery.ts");
    expect(service).toContain("callDocumentRecoveryRpc");
    for (const name of [
      "data_protection_begin_document_quarantine",
      "data_protection_finalize_document_quarantine",
      "data_protection_finalize_document_restore",
      "data_protection_mark_document_recovery_failed",
    ]) {
      expect(service).toContain(name);
    }
    expect(service).not.toMatch(/\.rpc\(\s*["']data_protection_/);
  });

  it("scopes JWT GUCs to the transaction and fails closed without a DB URL", () => {
    const executor = read("src/server/db/document-recovery-executor.ts");
    expect(executor).toContain('await client.query("begin")');
    expect(executor).toContain('await client.query("commit")');
    expect(executor).toContain('await client.query("rollback")');
    expect(executor).toContain("set_config('request.jwt.claim.sub', $1, true)");
    expect(executor).toContain("set_config('request.jwt.claims', $1, true)");
    expect(executor).toContain("escapeIdentifier(DOCUMENT_RECOVERY_EXECUTOR_ROLE)");
    expect(executor).toContain("Document recovery executor is not configured");
    expect(executor).not.toContain("createServiceRoleClient().rpc");
    expect(executor).not.toMatch(/supabase\.rpc/);
  });

  it("binds actorUserId from verified session helpers only", () => {
    const service = read("src/server/services/data-protection/document-recovery.ts");
    expect(service).toContain("access.session.user.id");
    expect(service).toContain("session.user.id");
    expect(service).toContain("requireAdmissionsDocumentsUploader");
    expect(service).toContain("requireCanonicalGlobalSuperAdmin");
    // Mutating entry points must assert the app flag before any executor call.
    const quarantine = service.indexOf("export async function quarantineAdmissionApplicationDocument");
    const restore = service.indexOf("export async function restoreDocumentRecovery");
    expect(service.indexOf("assertDocumentRecoveryEnabled()", quarantine)).toBeGreaterThan(quarantine);
    expect(service.indexOf("assertDocumentRecoveryEnabled()", quarantine)).toBeLessThan(
      service.indexOf("callDocumentRecoveryRpc", quarantine),
    );
    expect(service.indexOf("assertDocumentRecoveryEnabled()", restore)).toBeGreaterThan(restore);
    expect(service.indexOf("assertDocumentRecoveryEnabled()", restore)).toBeLessThan(
      service.indexOf("callDocumentRecoveryRpc", restore),
    );
  });
});
