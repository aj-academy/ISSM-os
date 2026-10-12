import { describe, expect, it } from "vitest";
import {
  PLACEMENT_OFFER_LETTER_MAX_BYTES,
  assertPlacementOfferLetterStorageTarget,
  buildPlacementOfferLetterVersionStoragePath,
  normalizePlacementOfferLetterMime,
  sanitizePlacementOfferLetterFileName,
  validatePlacementOfferLetterUpload,
  PLACEMENT_OFFER_LETTER_BUCKET,
} from "@/lib/placement/offer-letter";

const pdf = {
  fileName: "Offer Letter.pdf",
  mimeType: "application/pdf",
  byteSize: 1024,
};

describe("placement offer letter upload validation", () => {
  it("accepts a PDF up to 10 MB", () => {
    expect(validatePlacementOfferLetterUpload(pdf)).toEqual({ ok: true });
    expect(
      validatePlacementOfferLetterUpload({
        ...pdf,
        byteSize: PLACEMENT_OFFER_LETTER_MAX_BYTES,
      }),
    ).toEqual({ ok: true });
  });

  it("treats a PDF with a missing browser MIME type as application/pdf", () => {
    expect(normalizePlacementOfferLetterMime("letter.pdf", "")).toBe("application/pdf");
    expect(normalizePlacementOfferLetterMime("letter.pdf", "application/octet-stream")).toBe(
      "application/pdf",
    );
    expect(
      validatePlacementOfferLetterUpload({ ...pdf, mimeType: "" }),
    ).toEqual({ ok: true });
  });

  it("rejects images even when the extension is disguised", () => {
    expect(
      validatePlacementOfferLetterUpload({
        fileName: "letter.jpg",
        mimeType: "image/jpeg",
        byteSize: 1024,
      }).ok,
    ).toBe(false);
    expect(
      validatePlacementOfferLetterUpload({
        fileName: "letter.png",
        mimeType: "image/png",
        byteSize: 1024,
      }).ok,
    ).toBe(false);
    expect(
      validatePlacementOfferLetterUpload({
        fileName: "letter.pdf",
        mimeType: "image/jpeg",
        byteSize: 1024,
      }),
    ).toEqual({ ok: false, message: "Upload a PDF file only." });
  });

  it("rejects an empty file and a file over 10 MB", () => {
    expect(validatePlacementOfferLetterUpload({ ...pdf, byteSize: 0 }).ok).toBe(false);
    expect(
      validatePlacementOfferLetterUpload({
        ...pdf,
        byteSize: PLACEMENT_OFFER_LETTER_MAX_BYTES + 1,
      }),
    ).toEqual({ ok: false, message: "File must be 10 MB or smaller." });
  });

  it("stores image names with a pdf extension so they cannot bypass the bucket", () => {
    expect(sanitizePlacementOfferLetterFileName("scan.jpg")).toBe("scan.jpg.pdf");
  });

  it("keeps each replacement at a distinct private path", () => {
    const first = buildPlacementOfferLetterVersionStoragePath({
      institutionId: "11111111-1111-4111-8111-111111111111",
      offerId: "22222222-2222-4222-8222-222222222222",
      fileName: "Offer.pdf",
      versionId: "33333333-3333-4333-8333-333333333333",
    });
    const second = buildPlacementOfferLetterVersionStoragePath({
      institutionId: "11111111-1111-4111-8111-111111111111",
      offerId: "22222222-2222-4222-8222-222222222222",
      fileName: "Offer.pdf",
      versionId: "44444444-4444-4444-8444-444444444444",
    });
    expect(first).not.toBe(second);
    expect(first).toContain("/letters/33333333-3333-4333-8333-333333333333-Offer.pdf");
    expect(() =>
      assertPlacementOfferLetterStorageTarget({
        bucket: PLACEMENT_OFFER_LETTER_BUCKET,
        path: first,
        institutionId: "11111111-1111-4111-8111-111111111111",
        offerId: "22222222-2222-4222-8222-222222222222",
      }),
    ).not.toThrow();
  });
});
