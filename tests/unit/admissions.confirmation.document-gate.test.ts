import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read(
  "supabase/migrations/20260925180000_admissions_confirmation.sql",
);

describe("admissions confirmation document gate regression", () => {
  it("defines admission_application_required_documents_complete", () => {
    expect(migration).toContain(
      "admission_application_required_documents_complete",
    );
  });

  it("confirm_admission calls required documents complete", () => {
    const confirmFn = migration.slice(
      migration.indexOf("create or replace function public.confirm_admission("),
    );
    expect(confirmFn).toContain(
      "admission_application_required_documents_complete",
    );
  });

  it("selection_gate_ok also calls required documents complete (Phase 7 P3)", () => {
    const selectionFn = migration.slice(
      migration.indexOf(
        "create or replace function public.admission_application_selection_gate_ok",
      ),
    );
    expect(selectionFn).toContain(
      "admission_application_required_documents_complete",
    );
  });
});
