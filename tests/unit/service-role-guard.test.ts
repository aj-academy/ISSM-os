import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("AUTH-F10 service-role isolation", () => {
  it("marks the service-role client as server-only", () => {
    const source = readFileSync(
      path.resolve(process.cwd(), "src/server/db/service-role-client.ts"),
      "utf8",
    );
    expect(source).toContain('import "server-only"');
    expect(source).toContain("createServiceRoleClient");
  });

  it("does not read service-role secrets through public env helpers", () => {
    const source = readFileSync(
      path.resolve(process.cwd(), "src/lib/env/public.ts"),
      "utf8",
    );
    expect(source).not.toContain("process.env.SUPABASE_SECRET_KEY");
    expect(source).not.toContain("process.env.SUPABASE_SERVICE_ROLE_KEY");
    expect(source).not.toContain("process.env.RESEND_API_KEY");
    expect(source).not.toContain("SUPABASE_SECRET_KEY");
    const serverOnlyKeys = readFileSync(
      path.resolve(process.cwd(), "src/lib/env/server-only-keys.ts"),
      "utf8",
    );
    expect(serverOnlyKeys).toContain("SERVER_ONLY_ENV_KEYS");
  });
});
