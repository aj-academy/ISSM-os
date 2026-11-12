import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (rel: string) =>
  readFileSync(path.resolve(process.cwd(), rel), "utf8").replace(/\r\n/g, "\n");

const root = "integrations/wordpress-issm-forminator-connector";

describe("WordPress Forminator connector (install package)", () => {
  const plugin = read(`${root}/issm-forminator-connector.php`);
  const settings = read(`${root}/includes/class-issm-fc-settings.php`);
  const mapper = read(`${root}/includes/class-issm-fc-mapper.php`);
  const client = read(`${root}/includes/class-issm-fc-client.php`);
  const hooks = read(`${root}/includes/class-issm-fc-hooks.php`);
  const outbox = read(`${root}/includes/class-issm-fc-outbox.php`);
  const readme = read(`${root}/README.md`);

  it("keeps API key server-side only (admin password field, no frontend echo)", () => {
    expect(settings).toContain('type="password"');
    expect(settings).toContain("autocomplete=\"new-password\"");
    expect(settings).toContain("'show_in_rest' => false");
    expect(settings).toMatch(/autoload['\"]?\s*=>\s*false/);
    expect(settings).toContain("never exposed to page HTML or JavaScript");
    expect(plugin).toContain("Does not embed API keys in frontend HTML/JS");
    expect(client).toContain("'X-ISSM-Lead-Key' => $api_key");
    expect(client).not.toMatch(/echo\s+\$api_key/);
    expect(hooks).not.toMatch(/wp_localize_script[\s\S]*api_key/);
  });

  it("maps Forminator 2313/2255 fields into Website Lead contract", () => {
    expect(mapper).toContain("'name-1'");
    expect(mapper).toContain("'email-1'");
    expect(mapper).toContain("'phone-2'");
    expect(mapper).toContain("'phone-1'");
    expect(mapper).toContain("'select-1'");
    expect(mapper).toContain("'textarea-1'");
    expect(mapper).toContain("'checkbox-1'");
    expect(mapper).toContain("home_enquiry");
    expect(mapper).toContain("brochure_request");
    expect(mapper).toContain("forminator-%d-%s");
    expect(settings).toContain("'form_ids' => '2313,2255'");
  });

  it("requires HTTPS, posts Idempotency-Key, and bounds retries", () => {
    expect(client).toContain("HTTPS_REQUIRED");
    expect(client).toContain("'Idempotency-Key' => $request_id");
    expect(client).toContain("/api/public/admissions/leads/");
    expect(outbox).toContain("ISSM_FC_MAX_ATTEMPTS");
    expect(plugin).toContain("define('ISSM_FC_MAX_ATTEMPTS', 8)");
    expect(outbox).toContain("issm_fc_process_outbox");
    expect(client).toContain("400, 401, 403, 404, 413");
  });

  it("does not alter Forminator student success UX when CRM delivery fails", () => {
    expect(hooks).toContain("ISSM_FC_Outbox::enqueue");
    expect(hooks).toContain("ISSM_FC_Client::post_lead");
    expect(hooks).toContain("mark_failure");
    expect(hooks).toContain("mark_held");
    expect(outbox).toContain("held_mapping");
    expect(outbox).toContain("release_held_mappings");
    // No wp_send_json_error / response mutation on CRM failure.
    expect(hooks).not.toMatch(/wp_send_json_error|WP_Error|die\(/);
    expect(hooks).toContain("noop_keep_mail");
  });

  it("captures programme interest without inventing CRM programme codes", () => {
    expect(settings).toContain("require_programme_code");
    expect(settings).toContain("'require_programme_code' => 0");
    expect(settings).toContain("default_programme_code");
    expect(mapper).toContain("Programme interest: ");
    expect(mapper).toContain("programmeInterest");
    expect(mapper).toContain("Brochure / general enquiry");
    expect(hooks).toContain("HELD_UNMAPPED_PROGRAMME");
    expect(client).toContain("str_starts_with($key, '_')");
  });

  it("documents not installed on production and staging-only activation", () => {
    expect(readme).toContain("not** installed on issm.in");
    expect(readme).toContain("staging/QA");
    expect(readme).toContain("2313");
    expect(readme).toContain("2255");
  });
});
