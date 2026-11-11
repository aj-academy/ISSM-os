import { describe, expect, it } from "vitest";
import {
  admissionsTelHref,
  admissionsWhatsAppChatUrl,
  normalizePhoneForOutboundLink,
} from "@/lib/admissions/phone-links";

describe("admissions phone-links normalization", () => {
  it("maps Indian 10-digit mobiles to +91 for wa.me and tel", () => {
    const n = normalizePhoneForOutboundLink("9876543210");
    expect(n?.waMeDigits).toBe("919876543210");
    expect(n?.e164).toBe("+919876543210");
    expect(admissionsWhatsAppChatUrl("9876543210")).toBe("https://wa.me/919876543210");
    expect(admissionsTelHref("9876543210")).toBe("tel:+919876543210");
  });

  it("accepts +91 / 91 / trunk-zero Indian forms without duplicating country code", () => {
    expect(normalizePhoneForOutboundLink("+91 98765 43210")?.waMeDigits).toBe("919876543210");
    expect(normalizePhoneForOutboundLink("919876543210")?.waMeDigits).toBe("919876543210");
    expect(normalizePhoneForOutboundLink("09876543210")?.waMeDigits).toBe("919876543210");
    expect(normalizePhoneForOutboundLink("+91-9876543210")?.e164).toBe("+919876543210");
  });

  it("preserves explicit international numbers and does not force +91", () => {
    expect(normalizePhoneForOutboundLink("+14155552671")?.waMeDigits).toBe("14155552671");
    expect(admissionsWhatsAppChatUrl("+44 7700 900123")).toBe("https://wa.me/447700900123");
    expect(admissionsTelHref("+971501234567")).toBe("tel:+971501234567");
  });

  it("rejects ambiguous or invalid values instead of opening the wrong contact", () => {
    expect(normalizePhoneForOutboundLink("12345")).toBeNull();
    expect(normalizePhoneForOutboundLink("0123456789")).toBeNull(); // not Indian mobile pattern
    expect(normalizePhoneForOutboundLink("14155552671")).toBeNull(); // no +, ambiguous
    expect(normalizePhoneForOutboundLink("abc")).toBeNull();
    expect(normalizePhoneForOutboundLink("")).toBeNull();
    expect(normalizePhoneForOutboundLink(null)).toBeNull();
    expect(admissionsWhatsAppChatUrl("not-a-number")).toBeNull();
  });

  it("never mutates the input string (pure function)", () => {
    const raw = "9876543210";
    normalizePhoneForOutboundLink(raw);
    expect(raw).toBe("9876543210");
  });
});
