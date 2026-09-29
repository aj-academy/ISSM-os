import { describe, expect, it } from "vitest";
import {
  ADMISSION_TEMPLATE_VARIABLE_ALLOWLIST,
  automationConditionsMatch,
  escapeHtml,
  findUnknownTemplateVariables,
  findUnresolvedTemplateVariables,
  formatTemplateDateTime,
  isValidCommunicationEmail,
  normalizeAutomationRuleConditions,
  plainTextToHtmlTemplate,
  reminderRuleConfig,
  renderTemplate,
  renderTemplateHtml,
} from "@/lib/admissions/communications/policy";

describe("email HTML escaping", () => {
  it("escapes < > & \" ' in substituted values", () => {
    const html = renderTemplateHtml("<p>Hi {{lead_name}}</p>", { lead_name: `A<b>&"'` });
    expect(html).toBe("<p>Hi A&lt;b&gt;&amp;&quot;&#39;</p>");
  });

  it("neutralises script-like values", () => {
    const html = renderTemplateHtml("<p>{{lead_name}}</p>", {
      lead_name: `<script>alert("x")</script><img src=x onerror=alert(1)>`,
    });
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;script&gt;");
  });

  it("keeps trusted template markup and escapes each value exactly once", () => {
    const html = renderTemplateHtml('<a href="https://issm.test">{{programme_name}}</a>', {
      programme_name: "MBA & PGDM",
    });
    expect(html).toBe('<a href="https://issm.test">MBA &amp; PGDM</a>');
    expect(html).not.toContain("&amp;amp;");
  });

  it("plain-text bodies are escaped once, then values escaped once (no double escaping)", () => {
    const template = plainTextToHtmlTemplate("Tom & Jerry <3\nDear {{lead_name}}");
    expect(template).toBe("<p>Tom &amp; Jerry &lt;3<br />Dear {{lead_name}}</p>");
    const html = renderTemplateHtml(template, { lead_name: "R&D" });
    expect(html).toBe("<p>Tom &amp; Jerry &lt;3<br />Dear R&amp;D</p>");
  });

  it("plain-text rendering is not HTML-escaped", () => {
    expect(renderTemplate("Hi {{lead_name}}", { lead_name: "A & B" })).toBe("Hi A & B");
  });

  it("escapeHtml is total", () => {
    expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;");
  });

  it("unknown tokens are left untouched and never evaluated", () => {
    expect(renderTemplateHtml("{{constructor}} {{__proto__}}", {})).toBe("{{constructor}} {{__proto__}}");
  });
});

describe("template variable completeness", () => {
  it("allowlist covers the 12 business variables plus status / event_type", () => {
    for (const key of [
      "lead_name",
      "applicant_name",
      "programme_name",
      "intake_name",
      "cycle_name",
      "application_number",
      "offer_number",
      "admission_number",
      "interview_at",
      "assessment_at",
      "counsellor_name",
      "institution_name",
      "status",
      "event_type",
    ]) {
      expect(ADMISSION_TEMPLATE_VARIABLE_ALLOWLIST).toContain(key);
    }
  });

  it("flags unknown variables for rejection at template save", () => {
    expect(findUnknownTemplateVariables(["Hi {{lead_name}} {{password}}", "{{ secret_token }}"])).toEqual([
      "password",
      "secret_token",
    ]);
  });

  it("flags allowlisted variables with no value so the job fails instead of rendering blanks", () => {
    expect(
      findUnresolvedTemplateVariables(["{{lead_name}} {{offer_number}} {{interview_at}}"], {
        lead_name: "Asha",
        offer_number: " ",
        interview_at: null,
      }),
    ).toEqual(["interview_at", "offer_number"]);
  });

  it("formats interview / assessment times in the institution timezone", () => {
    expect(formatTemplateDateTime("2026-10-01T04:30:00.000Z", "Asia/Kolkata")).toContain("10:00");
    expect(formatTemplateDateTime("not-a-date", "Asia/Kolkata")).toBeNull();
    expect(formatTemplateDateTime("2026-10-01T04:30:00.000Z", "Invalid/Zone")).toBeTruthy();
  });
});

describe("custom email rules", () => {
  it("validates email addresses", () => {
    expect(isValidCommunicationEmail("office@issm.edu.in")).toBe(true);
    for (const bad of ["", "no-at", "a@b", "a b@c.d", "a@b.c<script>", `${"a".repeat(250)}@b.cd`]) {
      expect(isValidCommunicationEmail(bad)).toBe(false);
    }
  });

  it("CUSTOM_EMAIL requires the email channel and a valid address, stored lowercased", () => {
    expect(
      normalizeAutomationRuleConditions({
        eventType: "LEAD_CREATED",
        channel: "WHATSAPP",
        recipientType: "CUSTOM_EMAIL",
        conditions: { custom_email: "a@b.cd" },
      }).ok,
    ).toBe(false);
    expect(
      normalizeAutomationRuleConditions({
        eventType: "LEAD_CREATED",
        channel: "EMAIL",
        recipientType: "CUSTOM_EMAIL",
        conditions: { custom_email: "bad" },
      }).ok,
    ).toBe(false);
    expect(
      normalizeAutomationRuleConditions({
        eventType: "LEAD_CREATED",
        channel: "EMAIL",
        recipientType: "CUSTOM_EMAIL",
        conditions: { custom_email: " Office@ISSM.test " },
      }),
    ).toEqual({ ok: true, conditions: { custom_email: "office@issm.test" } });
  });

  it("custom_email / reminder config keys never filter events", () => {
    const conditions = { custom_email: "office@issm.test", reminder_kind: "INTERVIEW", status: "SUBMITTED" };
    expect(automationConditionsMatch(conditions, { aggregate_type: "X", payload: { status: "SUBMITTED" } })).toBe(true);
    expect(automationConditionsMatch(conditions, { aggregate_type: "X", payload: { status: "DRAFT" } })).toBe(false);
  });

  it("strips custom_email from non-custom recipients", () => {
    expect(
      normalizeAutomationRuleConditions({
        eventType: "LEAD_CREATED",
        channel: "EMAIL",
        recipientType: "LEAD",
        conditions: { custom_email: "x@y.zz" },
      }),
    ).toEqual({ ok: true, conditions: {} });
  });
});

describe("reminder rule configuration (no hardcoded timing)", () => {
  it("requires a kind and an integer lead time within bounds", () => {
    expect(reminderRuleConfig({ reminder_kind: "INTERVIEW", reminder_offset_minutes: 1440 })).toEqual({
      kind: "INTERVIEW",
      offsetMinutes: 1440,
    });
    expect(reminderRuleConfig({ reminder_kind: "INTERVIEW" })).toBeNull();
    expect(reminderRuleConfig({ reminder_kind: "NOPE", reminder_offset_minutes: 10 })).toBeNull();
    expect(reminderRuleConfig({ reminder_kind: "OFFER_EXPIRY", reminder_offset_minutes: -1 })).toBeNull();
    expect(reminderRuleConfig({ reminder_kind: "OFFER_EXPIRY", reminder_offset_minutes: 10081 })).toBeNull();
    expect(reminderRuleConfig({ reminder_kind: "FOLLOW_UP", reminder_offset_minutes: 1.5 })).toBeNull();
  });

  it("REMINDER_DUE rules must be configured; other events drop reminder keys", () => {
    expect(
      normalizeAutomationRuleConditions({
        eventType: "REMINDER_DUE",
        channel: "EMAIL",
        recipientType: "LEAD",
        conditions: {},
      }).ok,
    ).toBe(false);
    expect(
      normalizeAutomationRuleConditions({
        eventType: "LEAD_CREATED",
        channel: "EMAIL",
        recipientType: "LEAD",
        conditions: { reminder_kind: "INTERVIEW", reminder_offset_minutes: 60 },
      }),
    ).toEqual({ ok: true, conditions: {} });
  });
});
