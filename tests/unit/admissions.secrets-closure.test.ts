/**
 * Secret security closure: key validation, browser isolation and the
 * one-off plaintext → envelope migration script contract. No key material is
 * generated from real configuration and nothing is printed.
 */
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  decryptSecretPayload,
  encryptSecretPayload,
  integrationSecretsAad,
  parseSecretsEncryptionKey,
  secretsKeyId,
} from "@/lib/admissions/secret-encryption";

const root = process.cwd();
const read = (file: string) => readFileSync(path.resolve(root, file), "utf8").replace(/\r\n/g, "\n");

function walk(dir: string, out: string[] = []) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(entry)) out.push(full);
  }
  return out;
}

describe("encryption key validation", () => {
  it("accepts only a base64 32-byte key", () => {
    expect(parseSecretsEncryptionKey(randomBytes(32).toString("base64"))).not.toBeNull();
    for (const bad of ["", "   ", null, undefined, randomBytes(31).toString("base64"), randomBytes(48).toString("base64"), "not-base64!!"]) {
      expect(parseSecretsEncryptionKey(bad as string | null | undefined)).toBeNull();
    }
  });

  it("the envelope is bound to institution and integration", () => {
    const key = randomBytes(32);
    const envelope = encryptSecretPayload({ api_key: "x" }, key, integrationSecretsAad("i1", "g1"));
    expect(envelope.kid).toBe(secretsKeyId(key));
    expect(JSON.stringify(envelope)).not.toContain('"x"');
    expect(() => decryptSecretPayload(envelope, key, integrationSecretsAad("i2", "g1"))).toThrow();
    expect(() => decryptSecretPayload(envelope, key, integrationSecretsAad("i1", "g2"))).toThrow();
  });
});

describe("browser exposure", () => {
  it("the encryption key and service secrets are read only by server-only modules", () => {
    const offenders = walk(path.resolve(root, "src"))
      .filter((file) => {
        const text = readFileSync(file, "utf8");
        return /process\.env\.(ADMISSIONS_SECRETS_ENCRYPTION_KEY|SUPABASE_SECRET_KEY|CRON_SECRET)\b/.test(text);
      })
      .filter((file) => !readFileSync(file, "utf8").includes('import "server-only"'))
      .map((file) => path.relative(root, file));
    expect(offenders).toEqual([]);
  });

  it("client components never import the secret or crypto modules", () => {
    const clientFiles = walk(path.resolve(root, "src")).filter((file) =>
      /^\s*["']use client["']/.test(readFileSync(file, "utf8")),
    );
    expect(clientFiles.length).toBeGreaterThan(10);
    for (const file of clientFiles) {
      const text = readFileSync(file, "utf8");
      expect(text, file).not.toMatch(/secret-encryption|integration-crypto|lib\/env\/server|lib\/env\/cron-auth/);
    }
  });
});

describe("secret migration script", () => {
  const script = read("scripts/admissions-encrypt-integration-secrets.mjs");

  it("is a dry run unless --apply is given, and --apply needs the confirmed project ref", () => {
    expect(script).toContain('const apply = process.argv.includes("--apply");');
    expect(script).toContain("--confirm-project=");
    expect(script).toContain("if (apply && (!projectRef || confirmedRef !== projectRef))");
    expect(script).toContain("reason=APPLY_REQUIRES_CONFIRM_PROJECT");
    expect(script.indexOf("APPLY_REQUIRES_CONFIRM_PROJECT")).toBeLessThan(script.indexOf("createClient(url"));
  });

  it("verifies the key with a round trip and AAD rejection before reading any row", () => {
    expect(script).toContain("reason=ENCRYPTION_SELF_TEST_FAILED");
    expect(script.indexOf("if (!selfTestPasses())")).toBeLessThan(script.indexOf('.from("admission_integration_secrets")'));
    expect(script).toContain("ADMISSIONS_SECRETS_ENCRYPTION_KEY_MISSING_OR_INVALID");
  });

  it("never destroys plaintext on failure (verify-before-write, conditional update)", () => {
    const verify = script.indexOf("if (!samePayload(decrypt(envelope, aad), plain))");
    const update = script.indexOf(".update({ secret_payload: envelope })");
    expect(verify).toBeGreaterThan(-1);
    expect(verify).toBeLessThan(update);
    expect(script).toContain('.eq("updated_at", row.updated_at)');
    expect(script).toContain("SKIPPED_CONCURRENT_CHANGE");
    expect(script).not.toMatch(/\.delete\(/);
  });

  it("reports detected / eligible / already encrypted / would migrate / errors", () => {
    for (const count of ["rowsDetected", "eligible", "alreadyEncrypted", "wouldMigrate", "migrated", "errors"]) {
      expect(script).toContain(`${count}:`);
    }
    expect(script).toContain("process.exit(counts.errors > 0 ? 2 : 0)");
  });

  it("uses the same envelope format and AAD as the application", () => {
    expect(script).toContain('__issm_enc: "v1"');
    expect(script).toContain('createCipheriv("aes-256-gcm", key, iv)');
    expect(script).toContain('createHash("sha256").update(key).digest("hex").slice(0, 12)');
    expect(script).toContain("`admissions-integration-secrets:${institutionId}:${integrationId}`");
  });

  it("prints no secret material", () => {
    const logLines = script.split("\n").filter((line) => line.includes("console.log("));
    expect(logLines.length).toBeGreaterThan(5);
    for (const line of logLines) {
      expect(line).not.toMatch(/plain|secret_payload|envelope|rawKey|serviceKey|\bkey\b|probe/);
    }
  });
});
