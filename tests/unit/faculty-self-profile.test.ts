import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Faculty self-service personal profile", () => {
  it("exposes updateOwnFacultyProfile with self-only ownership checks", () => {
    const service = read("src/server/services/faculty-management/faculty.ts");
    expect(service).toContain("export async function updateOwnFacultyProfile");
    expect(service).toContain("assertOwnsFaculty");
    expect(service).toContain('.eq("user_id", session.user.id)');
    expect(service).toContain('self_service: true');
    // Institution-controlled fields must not be writable here.
    expect(service).not.toMatch(
      /updateOwnFacultyProfile[\s\S]*employee_id:\s*parsed/,
    );
  });

  it("wires server action and profile form", () => {
    const action = read("src/server/actions/faculty.ts");
    expect(action).toContain("updateOwnFacultyProfileAction");
    expect(action).toContain("revalidatePath(\"/faculty/profile\")");

    const page = read("src/app/(protected)/faculty/profile/page.tsx");
    expect(page).toContain("FacultySelfProfileForm");
    expect(page).toContain("initialFullName");
    expect(page).toContain("initialPhone");

    const form = read("src/components/people/faculty-self-profile-form.tsx");
    expect(form).toContain('name="fullName"');
    expect(form).toContain('name="phone"');
    expect(form).toMatch(/Save [Cc]hanges/);
  });

  it("migration adds own-update RLS and protects institution fields", () => {
    const migration = read(
      "supabase/migrations/20261116180000_data_class_and_faculty_self_profile.sql",
    );
    expect(migration).toContain("faculty_profiles_update_own");
    expect(migration).toContain("faculty_profiles_guard_self_update");
    expect(migration).toContain("users.data_class");
    expect(migration).toContain("student_profiles_update_own");
  });
});
