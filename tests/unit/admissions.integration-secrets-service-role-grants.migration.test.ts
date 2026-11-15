import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const migrationsDir = path.resolve(root, "supabase/migrations");
const migrationName = "20261111120000_admissions_integration_secrets_service_role_grants.sql";
const foundationName = "20260926140100_admissions_lead_source_integrations.sql";
const communicationsName = "20260927180000_admissions_communications_automation.sql";

const read = (file: string) =>
  readFileSync(path.resolve(root, file), "utf8").replace(/\r\n/g, "\n");

const migration = readFileSync(path.join(migrationsDir, migrationName), "utf8").replace(
  /\r\n/g,
  "\n",
);

describe("admissions integration secrets service_role grants migration", () => {
  it("uses a unique version after the current migration tip", () => {
    const names = readdirSync(migrationsDir).filter((name) => name.endsWith(".sql"));
    expect(names).toContain(migrationName);
    const samePrefix = names.filter((name) => name.startsWith("20261111120000"));
    expect(samePrefix).toEqual([migrationName]);
    expect(migrationName > "20261110143000_hr_foundation_employee_biometric.sql").toBe(true);
  });

  it("grants only the demonstrated secret-table service_role privileges", () => {
    const sql = migration
      .split(/\r?\n/)
      .filter((line) => !line.trimStart().startsWith("--"))
      .join("\n");
    expect(sql).toContain(
      "grant select, insert, update on table public.admission_integration_secrets to service_role;",
    );
    expect(sql).toContain(
      "grant select, insert, update on table public.admission_communication_channel_secrets to service_role;",
    );
    expect(sql).not.toMatch(/grant\s+delete\b/i);
    expect(sql).not.toMatch(/grant[\s\S]*\bto\s+anon\b/i);
    expect(sql).not.toMatch(/grant[\s\S]*\bto\s+authenticated\b/i);
    expect(sql).not.toMatch(/grant[\s\S]*\bto\s+public\b/i);
    expect(sql).not.toMatch(/\brevoke\b/i);
    expect(sql.trim().split(/;\s*/).filter(Boolean)).toHaveLength(2);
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

  it("preserves the foundation revoke of browser roles on both secret tables", () => {
    const foundation = read(`supabase/migrations/${foundationName}`);
    const communications = read(`supabase/migrations/${communicationsName}`);
    expect(foundation).toContain(
      "revoke all on table public.admission_integration_secrets from public, anon, authenticated;",
    );
    expect(communications).toContain(
      "revoke all on table public.admission_communication_channel_secrets from public, anon, authenticated;",
    );
    expect(foundation).toContain("force row level security");
    expect(communications).toContain(
      "alter table public.admission_communication_channel_secrets force row level security",
    );
  });

  it("documents that privileges still depend on application authorization", () => {
    expect(migration).toMatch(/requireAdmissionsLeadOpsManager/);
    expect(migration).toMatch(/SUPABASE_SECRET_KEY/);
    expect(migration).toMatch(/ADMISSIONS_SECRETS_ENCRYPTION_KEY/);
  });
});

describe("website API key path keeps privileged role separate from the session JWT", () => {
  const integrations = read("src/server/services/admissions/integrations.ts");
  const actions = read("src/server/actions/admissions-integrations.ts");
  const serviceClient = read("src/server/db/service-role-client.ts");

  it("generateWebsiteApiKeyAction stores via upsertIntegrationSecrets only", () => {
    expect(actions).toContain("export async function generateWebsiteApiKeyAction");
    expect(actions).toContain("upsertIntegrationSecrets({");
    expect(actions).toContain("secrets: { api_key: apiKey }");
  });

  it("upsertIntegrationSecrets authorizes, verifies ownership, then uses service_role", () => {
    const start = integrations.indexOf("export async function upsertIntegrationSecrets");
    const end = integrations.indexOf("function getSecretsEncryptionKey");
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const body = integrations.slice(start, end);
    const authz = body.indexOf("await requireAdmissionsLeadOpsManager()");
    const ownership = body.indexOf('from("admission_integrations")');
    const service = body.indexOf("const service = createServiceRoleClient();");
    const secretsUpsert = body.indexOf('.from("admission_integration_secrets").upsert');
    expect(authz).toBeGreaterThan(-1);
    expect(ownership).toBeGreaterThan(authz);
    expect(service).toBeGreaterThan(ownership);
    expect(secretsUpsert).toBeGreaterThan(service);
    expect(body).toContain("createAuthenticatedServerClient()");
    expect(body).toContain("encryptSecretPayload");
  });

  it("service client forces the secret bearer when Authorization is absent", () => {
    expect(serviceClient).toContain("SUPABASE_SECRET_KEY");
    expect(serviceClient).toContain('headers.set("apikey", secret)');
    expect(serviceClient).toContain('headers.set("Authorization", `Bearer ${secret}`)');
    expect(serviceClient).toContain('if (!headers.get("Authorization"))');
    expect(serviceClient).toContain("persistSession: false");
  });
});
