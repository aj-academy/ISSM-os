import { describe, expect, it } from "vitest";
import {
  PLACEMENT_OFFER_LETTER_MAX_BYTES,
  normalizePlacementOfferLetterMime,
  sanitizePlacementOfferLetterFileName,
  validatePlacementOfferLetterUpload,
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
});
