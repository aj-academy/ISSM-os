import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const migrationsDir = path.resolve(root, "supabase/migrations");
const migrationName = "20261112153000_admissions_integrations_service_role_select.sql";
const foundationName = "20260926140100_admissions_lead_source_integrations.sql";
const secretsGrantName = "20261111120000_admissions_integration_secrets_service_role_grants.sql";

const read = (file: string) =>
  readFileSync(path.resolve(root, file), "utf8").replace(/\r\n/g, "\n");

const migration = readFileSync(path.join(migrationsDir, migrationName), "utf8").replace(
  /\r\n/g,
  "\n",
);

describe("admissions integrations service_role SELECT migration", () => {
  it("uses a unique version after the secrets grants migration", () => {
    const names = readdirSync(migrationsDir).filter((name) => name.endsWith(".sql"));
    expect(names).toContain(migrationName);
    const samePrefix = names.filter((name) => name.startsWith("20261112153000"));
    expect(samePrefix).toEqual([migrationName]);
    expect(migrationName > secretsGrantName).toBe(true);
  });

  it("grants only service_role SELECT on admission_integrations", () => {
    const sql = migration
      .split(/\r?\n/)
      .filter((line) => !line.trimStart().startsWith("--"))
      .join("\n");
    expect(sql).toContain(
      "grant select on table public.admission_integrations to service_role;",
    );
    expect(sql).not.toMatch(/grant\s+insert\b/i);
    expect(sql).not.toMatch(/grant\s+update\b/i);
    expect(sql).not.toMatch(/grant\s+delete\b/i);
    expect(sql).not.toMatch(/grant[\s\S]*\bto\s+anon\b/i);
    expect(sql).not.toMatch(/grant[\s\S]*\bto\s+authenticated\b/i);
    expect(sql).not.toMatch(/grant[\s\S]*\bto\s+public\b/i);
    expect(sql).not.toMatch(/\brevoke\b/i);
    expect(sql).not.toMatch(/admission_integration_secrets/i);
    expect(sql.trim().split(/;\s*/).filter(Boolean)).toHaveLength(1);
  });

  it("does not alter RLS, policies, encryption, or seed data", () => {
    expect(migration).not.toMatch(/create\s+policy/i);
    expect(migration).not.toMatch(/alter\s+table[\s\S]*row\s+level\s+security/i);
    expect(migration).not.toMatch(/create\s+table/i);
    expect(migration).not.toMatch(/insert\s+into/i);
    expect(migration).not.toContain("issm_wl_");
    expect(migration).not.toContain("wfjfqrhrvfxhtehipnwv");
    expect(migration).not.toContain("ulfpefapjpglqrqbmgxp");
    expect(migration).not.toContain("6131c818-b55b-4ca1-9c48-0d885c32bc8d");
  });

  it("preserves foundation FORCE RLS and browser revoke pattern", () => {
    const foundation = read(`supabase/migrations/${foundationName}`);
    expect(foundation).toContain(
      "alter table public.admission_integrations force row level security;",
    );
    expect(foundation).toContain(
      "revoke all on table public.admission_integrations from public, anon;",
    );
    expect(foundation).toContain(
      "grant select, insert, update on table public.admission_integrations to authenticated;",
    );
  });

  it("documents application authorization still required", () => {
    expect(migration).toMatch(/loadIntegrationForWebhook/);
    expect(migration).toMatch(/WEBSITE_API/);
    expect(migration).toMatch(/X-ISSM-Lead-Key|timing-safe/i);
    expect(migration).toMatch(/SUPABASE_SECRET_KEY/);
  });
});

describe("Website Lead API keeps institution + key authorization on the service path", () => {
  const websiteApi = read("src/server/services/admissions/providers/website-api.ts");
  const integrations = read("src/server/services/admissions/integrations.ts");
  const route = read("src/app/api/public/admissions/leads/[institutionId]/route.ts");

  it("loads the integration via service-role webhook helper scoped by path institution", () => {
    const start = integrations.indexOf("export async function loadIntegrationForWebhook");
    expect(start).toBeGreaterThan(-1);
    const body = integrations.slice(start, start + 900);
    expect(body).toContain("createServiceRoleClient()");
    expect(body).toContain('.from("admission_integrations")');
    expect(body).toContain('.eq("institution_id", input.institutionId)');
    expect(body).toContain('.eq("provider", input.provider)');
    expect(body).toContain('.eq("enabled", true)');
  });

  it("rejects missing integration before secret compare and binds the key to path institution", () => {
    expect(websiteApi).toContain('provider: "WEBSITE_API"');
    expect(websiteApi).toContain("loadIntegrationForWebhook({");
    expect(websiteApi).toContain('institutionId: input.institutionId');
    const notFound = websiteApi.indexOf('reason: "NOT_FOUND"');
    const secrets = websiteApi.indexOf("loadIntegrationSecrets(input.institutionId, integration.id)");
    const timing = websiteApi.indexOf("safeTimingEqual(input.apiKey, expected)");
    expect(notFound).toBeGreaterThan(-1);
    expect(secrets).toBeGreaterThan(notFound);
    expect(timing).toBeGreaterThan(secrets);
  });

  it("route derives institution from the path and API key from X-ISSM-Lead-Key / Bearer", () => {
    expect(route).toContain("x-issm-lead-key");
    expect(route).toContain("processWebsiteLeadApi({");
    expect(route).toContain("institutionId");
    expect(route).not.toContain("SUPABASE_SECRET_KEY");
  });
});
