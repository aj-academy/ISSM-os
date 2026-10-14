import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const servicePath = "src/server/services/placement/offer-letters.ts";

describe("offer letter replacement reliability", () => {
  const source = read(servicePath);
  const attach = source.slice(
    source.indexOf("export async function attachPlacementOfferLetter"),
    source.indexOf("export async function markPlacementOfferLetterReceived"),
  );

  it("requires Placement Admin and scopes the offer to the caller institution", () => {
    expect(attach).toContain("requireAdmin()");
    expect(attach).toContain('.eq("institution_id", session.user.institution_id)');
    expect(attach).toContain('.eq("institution_id", institutionId)');
  });

  it("stores a new object instead of upserting over the previous file", () => {
    expect(attach).toContain("buildPlacementOfferLetterVersionStoragePath");
    expect(attach).toContain("crypto.randomUUID()");
    expect(attach).toContain("upsert: false");
    expect(attach).not.toContain("upsert: true");
  });

  it("does not report success when history or offer metadata fails", () => {
    expect(source).toContain("Offer letter was not saved. The previous letter is unchanged.");
    expect(attach).toContain("OFFER_LETTER_NOT_SAVED");
    expect(attach).toContain("removeUploadedOfferLetter");
    expect(attach).toContain("restoreCurrentOfferLetters");
    expect(attach).not.toContain("could not write to letter documents table");
    const successReturn = attach.lastIndexOf("return { storagePath }");
    const historyInsert = attach.indexOf('.insert({');
    expect(historyInsert).toBeGreaterThan(0);
    expect(successReturn).toBeGreaterThan(historyInsert);
  });

  it("writes offer letter metadata with the service role because offers are select-only", () => {
    const offersSql = read("supabase/migrations/20260922140000_placement_offers.sql");
    expect(offersSql).toContain("grant select on table public.placement_offers to authenticated");
    expect(offersSql).not.toMatch(/grant (insert|update|delete) on table public\.placement_offers to authenticated/i);
    const pointer = attach.slice(attach.indexOf("offer_letter_storage_bucket"));
    expect(pointer).toContain("serviceSupabase");
    expect(pointer).not.toContain("await supabase");
    expect(attach).not.toContain('rpc("replace_placement_offer_letter"');
  });

  it("clears the previous current row before inserting the new one", () => {
    const demote = attach.indexOf("is_current: false");
    const insert = attach.indexOf("is_current: true");
    expect(demote).toBeGreaterThan(0);
    expect(insert).toBeGreaterThan(demote);
  });
});
