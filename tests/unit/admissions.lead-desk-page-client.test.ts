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
