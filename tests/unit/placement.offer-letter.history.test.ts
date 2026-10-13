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

  it("clears the previous current row before inserting the new one", () => {
    const demote = attach.indexOf("is_current: false");
    const insert = attach.indexOf("is_current: true");
    expect(demote).toBeGreaterThan(0);
    expect(insert).toBeGreaterThan(demote);
  });
});
