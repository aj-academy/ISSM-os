import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  path.resolve(
    process.cwd(),
    "supabase/migrations/20261029120000_academics_intake_unlinked_pending.sql",
  ),
  "utf8",
).replaceAll("\r\n", "\n");

describe("unlinked confirmed intake migration", () => {
  it("does not classify a missing user as an exception", () => {
    expect(migration).toContain(
      "A missing auth user does not make a confirmed admission an exception.",
    );
    expect(migration).not.toContain("trusted_user_id) is null");
    expect(migration).not.toContain(
      "Admissions identity resolution is required before activation",
    );
    expect(migration).not.toContain("a.user_id is not null");
  });

  it("preserves identity, email, authorization, and campus isolation", () => {
    expect(migration).toContain("p_identity_conflict");
    expect(migration).toContain("then 'EXCEPTIONS'");
    expect(migration).toContain("length(btrim(coalesce(p_email, ''))) = 0");
    expect(migration).toContain("is_academic_admin()");
    expect(migration).toContain("c.institution_id = v_inst");
    expect(migration).toContain("c.campus_id = p_campus_id");
    expect(migration).toContain("assert_current_app_user_campus_access");
    expect(migration).toContain("set search_path = public");
  });

  it("keeps activation available without a prelinked user or offering mapping", () => {
    const start = migration.indexOf("and c.awarding_university_id is not null");
    const end = migration.indexOf(") as can_activate", start);
    const activate = migration.slice(start, end);
    expect(activate).toContain("c.awarding_university_id is not null");
    expect(activate).toContain("h.id is null");
    expect(activate).toContain("h.status in ('PENDING', 'NEEDS_RETRY')");
    expect(activate).not.toContain("m.id is not null");
    expect(activate).not.toContain("a.user_id is not null");
    expect(migration).toContain(
      "Academics selects batch, semester, section and house during enrolment.",
    );
  });

  it("does not write student, applicant, or handover rows", () => {
    expect(migration).not.toMatch(/\b(insert|update|delete)\b/i);
    expect(migration).not.toMatch(/drop table|alter table/i);
  });
});
