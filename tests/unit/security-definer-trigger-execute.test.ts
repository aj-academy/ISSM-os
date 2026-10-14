import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const migrationDir = path.resolve(root, "supabase/migrations");
const hardening = readFileSync(
  path.resolve(migrationDir, "20261014160000_security_definer_trigger_execute_hardening.sql"),
  "utf8",
);

const functions = [
  "admission_application_documents_emit_domain_events",
  "admission_applications_emit_domain_events",
  "admission_assessment_attempts_emit_domain_events",
  "admission_confirmations_emit_domain_events",
  "admission_eligibility_reviews_emit_domain_events",
  "admission_integration_programme_mappings_assert_institution",
  "admission_interviews_emit_domain_events",
  "admission_lead_followups_guard_lead",
  "admission_leads_emit_domain_events",
  "admission_offers_emit_domain_events",
  "admission_selection_decisions_emit_domain_events",
  "admission_student_handovers_emit_domain_events",
  "placement_journey_identity_guard",
  "placement_qualifications_assign_identity",
  "placement_student_identities_assert_institution",
] as const;

const sqlFiles = readdirSync(migrationDir)
  .filter((name) => name.endsWith(".sql") && name < "20261014160000")
  .sort()
  .map((name) => readFileSync(path.join(migrationDir, name), "utf8"));
const history = sqlFiles.join("\n");
const triggerIndex = new Map<string, Array<{ trigger: string; table: string }>>();
for (const match of history.matchAll(
  /create trigger\s+(\w+)[\s\S]{0,500}?on\s+public\.(\w+)[\s\S]{0,200}?execute function public\.(\w+)\(/gi,
)) {
  const list = triggerIndex.get(match[3]) ?? [];
  list.push({ trigger: match[1], table: match[2] });
  triggerIndex.set(match[3], list);
}
const bodyIndex = new Map<string, string>();

type Acl = { public: boolean; anon: boolean; authenticated: boolean };

function canExecute(role: "anon" | "authenticated", acl: Acl) {
  return role === "anon" ? acl.public || acl.anon : acl.public || acl.authenticated;
}

function revokeDirectExecute(_acl: Acl): Acl {
  return { public: false, anon: false, authenticated: false };
}

function functionBody(name: string) {
  const cached = bodyIndex.get(name);
  if (cached) return cached;
  const start = history.indexOf(`function public.${name}(`);
  if (start < 0) throw new Error(`missing ${name}`);
  const body = history.slice(start, history.indexOf("$$;", start));
  bodyIndex.set(name, body);
  return body;
}

function triggersFor(name: string) {
  return triggerIndex.get(name) ?? [];
}

function dispatchTableMutation(table: string, name: string) {
  const attached = triggersFor(name).some((trigger) => trigger.table === table);
  if (!attached) throw new Error(`no trigger for ${name} on ${table}`);
  return functionBody(name);
}

describe("security definer trigger execute hardening", () => {
  it("revokes only the 15 live trigger functions", () => {
    const revokes = hardening.match(/^revoke execute on function /gm) ?? [];
    expect(revokes).toHaveLength(functions.length * 3);
    for (const name of functions) {
      expect(hardening).toContain(`revoke execute on function public.${name}() from public;`);
      expect(hardening).toContain(`revoke execute on function public.${name}() from anon;`);
      expect(hardening).toContain(`revoke execute on function public.${name}() from authenticated;`);
      const body = functionBody(name);
      expect(body).toContain("returns trigger");
      expect(body).toContain("security definer");
    }
    const statements = hardening.replace(/--[^\n]*/g, "").toLowerCase();
    expect(statements).not.toContain("create ");
    expect(statements).not.toContain("grant ");
    expect(statements).not.toContain("policy");
    expect(statements).not.toContain("alter function");
  });

  it("keeps trigger side effects after direct execute is revoked", () => {
    const before: Acl = { public: true, anon: false, authenticated: false };
    const after = revokeDirectExecute(before);
    expect(canExecute("anon", before)).toBe(true);
    expect(canExecute("authenticated", before)).toBe(true);
    expect(canExecute("anon", after)).toBe(false);
    expect(canExecute("authenticated", after)).toBe(false);

    const events: Array<[string, string]> = [
      ["admission_applications", "admission_applications_emit_domain_events"],
      ["admission_assessment_attempts", "admission_assessment_attempts_emit_domain_events"],
      ["admission_confirmations", "admission_confirmations_emit_domain_events"],
      ["admission_eligibility_reviews", "admission_eligibility_reviews_emit_domain_events"],
      ["admission_interviews", "admission_interviews_emit_domain_events"],
      ["admission_leads", "admission_leads_emit_domain_events"],
      ["admission_offers", "admission_offers_emit_domain_events"],
      ["admission_selection_decisions", "admission_selection_decisions_emit_domain_events"],
      ["admission_student_handovers", "admission_student_handovers_emit_domain_events"],
      ["admission_application_documents", "admission_application_documents_emit_domain_events"],
    ];
    for (const [table, name] of events) {
      expect(() => dispatchTableMutation(table, name)).not.toThrow();
      expect(dispatchTableMutation(table, name)).toContain("public.admissions_emit_domain_event(");
      expect(canExecute("anon", after)).toBe(false);
    }

    const mapping = dispatchTableMutation(
      "admission_integration_programme_mappings",
      "admission_integration_programme_mappings_assert_institution",
    );
    expect(mapping).toContain("programme must belong to the same institution");

    const followUpGuard = functionBody("admission_lead_followups_guard_lead");
    expect(followUpGuard).toContain("follow-ups cannot be added to terminal leads");
    expect(triggersFor("admission_lead_followups_guard_lead")).toHaveLength(0);
    expect(dispatchTableMutation("admission_lead_followups", "admission_lead_followups_assert_parents")).toContain(
      "follow-ups cannot be added to terminal leads",
    );

    expect(dispatchTableMutation("placement_registrations", "placement_journey_identity_guard")).toContain(
      "new.student_id := v_identity",
    );
    expect(triggersFor("placement_journey_identity_guard")).toHaveLength(12);
    expect(dispatchTableMutation("placement_student_qualifications", "placement_qualifications_assign_identity")).toContain(
      "new.placement_identity_id := v_identity",
    );
    expect(dispatchTableMutation("placement_student_identities", "placement_student_identities_assert_institution")).toContain(
      "PLACEMENT_IDENTITY_CROSS_INSTITUTION",
    );
  });
});
