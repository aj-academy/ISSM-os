import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PUBLIC_ENV_KEYS } from "@/lib/env/public";
import { SERVER_ONLY_ENV_KEYS } from "@/lib/env/server-only-keys";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Phase 8B publishable/secret key model", () => {
  it("uses publishable and secret key names, not legacy anon/service_role env vars", () => {
    expect(PUBLIC_ENV_KEYS).toContain("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
    expect(PUBLIC_ENV_KEYS).not.toContain("NEXT_PUBLIC_SUPABASE_ANON_KEY");
    expect(SERVER_ONLY_ENV_KEYS).toContain("SUPABASE_SECRET_KEY");
    expect(SERVER_ONLY_ENV_KEYS).not.toContain("SUPABASE_SERVICE_ROLE_KEY");

    const example = read(".env.example");
    expect(example).toContain("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=");
    expect(example).toContain("SUPABASE_SECRET_KEY=");
    expect(example).not.toContain("NEXT_PUBLIC_SUPABASE_ANON_KEY=");
    expect(example).not.toContain("SUPABASE_SERVICE_ROLE_KEY=");
    expect(example).not.toMatch(/sb_secret_/);
    expect(example).not.toMatch(/eyJ/);
  });

  it("wires browser and authenticated clients to the publishable key", () => {
    expect(read("src/lib/supabase/browser-client.ts")).toContain("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
    expect(read("src/server/db/authenticated-client.ts")).toContain("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
    expect(read("src/server/db/middleware-client.ts")).toContain("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
    expect(read("src/server/db/service-role-client.ts")).toContain("SUPABASE_SECRET_KEY");
    expect(read("src/server/db/service-role-client.ts")).toContain('import "server-only"');
  });

  it("hardens inactive sessions in a new migration without rewriting history", () => {
    const migration = read("supabase/migrations/20260915120000_phase08b_inactive_session_rls.sql");
    expect(migration).toContain("current_app_user_is_active()");
    expect(migration).toContain("create or replace function public.current_student_profile_id()");
    expect(migration).toContain("create or replace function public.current_faculty_profile_id()");
    expect(read("supabase/migrations/20260912100000_phase02_foundation.sql")).not.toContain("phase08b");
  });
});
