import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");

function read(rel: string) {
  return readFileSync(path.join(ROOT, rel), "utf8");
}

describe("Lead Desk page client + keyset list path", () => {
  it("ships AbortSignal-capable JSON page fetch helper", () => {
    const client = read("src/lib/admissions/lead-desk-page-client.ts");
    expect(client).toContain("fetchLeadDeskPageClient");
    expect(client).toContain("/api/admissions/leads/desk-page");
    expect(client).toContain("fetchLeadDeskDrawerClient");
    expect(client).toContain("/api/admissions/leads/desk");
    expect(client).toContain("signal");
    expect(client).toContain("leadDeskCursorFromRows");
    expect(client).toContain('code: "UNAUTHENTICATED"');
    expect(client).toContain("isLeadDeskAuthFailure");
    expect(client).toContain("response.status === 401");
    // 401 must not fall through to the server-action fallback.
    const authBranch = client.slice(
      client.indexOf("response.status === 401"),
      client.indexOf("Fallback: server action"),
    );
    expect(authBranch).toContain("UNAUTHENTICATED");
    expect(authBranch).not.toContain("fetchLeadDeskPageAction");
  });

  it("desk-page and desk-bootstrap APIs return safe error codes", () => {
    const page = read("src/app/api/admissions/leads/desk-page/route.ts");
    const boot = read("src/app/api/admissions/leads/desk-bootstrap/route.ts");
    expect(page).toContain("code: safe.code");
    expect(boot).toContain("code: safe.code");
    expect(page).toContain('safe.code === "UNAUTHENTICATED" ? 401');
  });

  it("Lead Desk surfaces Retry vs Sign in and defers bootstrap", () => {
    const workspace = read("src/components/admissions/leads-workspace.tsx");
    expect(workspace).toContain("skipAttribution: true");
    expect(workspace).toContain("setClientListError");
    expect(workspace).toContain("signInHref");
    expect(workspace).toContain("requestIdleCallback");
    expect(workspace).toContain("isLeadDeskAuthFailure");
  });

  it("listLeads supports keyset cursor and stable id order", () => {
    const service = read("src/server/services/admissions/leads.ts");
    expect(service).toContain("useKeyset");
    expect(service).toContain('.order("id"');
    expect(service).toContain("afterCreatedAt");
    expect(service).toContain("skipAttribution");
    expect(service).toContain("skipCount");
    const schema = read("src/lib/validation/admissions.ts");
    expect(schema).toContain("afterCreatedAt");
    expect(schema).toContain("afterId");
    expect(schema).toContain("skipAttribution");
    expect(schema).toContain("skipCount");
    const css = read("src/app/globals.css");
    expect(css).toContain(".lead-desk-datatable .issm-datatable__search");
    expect(css).toContain("max-width: 12rem");
  });
});
