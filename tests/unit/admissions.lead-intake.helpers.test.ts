import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  verifyMetaSignature,
  verifyMetaWebhookChallenge,
  generateWebsiteApiKey,
  hashVerifyToken,
  safeTimingEqual,
} from "@/lib/admissions/integration-crypto";
import {
  applyFieldMappings,
  canonicalIntakeMobile,
  isValidIntakeEmail,
  isValidIntakeSource,
  normalizeIntakeMobile,
} from "@/lib/admissions/lead-intake-helpers";

describe("intake field mapping + validation helpers", () => {
  it("maps external fields onto the normalized intake contract", () => {
    const mapped = applyFieldMappings(
      {
        Name: "Riya Shah",
        Phone: "98765-43210",
        "Email ID": "riya@example.com",
        Course: "MBA",
        "Source Name": "META_LEAD_ADS",
      },
      [
        { external_field: "Name", issm_field: "full_name" },
        { external_field: "Phone", issm_field: "mobile" },
        { external_field: "Email ID", issm_field: "email" },
        { external_field: "Course", issm_field: "programme_code" },
        { external_field: "Source Name", issm_field: "source" },
        { external_field: "Ignore Me", issm_field: "ignore" },
      ],
    );
    expect(mapped.firstName).toBe("Riya");
    expect(mapped.lastName).toBe("Shah");
    expect(mapped.mobile).toBe("98765-43210");
    expect(mapped.email).toBe("riya@example.com");
    expect(mapped.programmeCode).toBe("MBA");
    expect(mapped.source).toBe("META_LEAD_ADS");
  });

  it("normalizes mobile digits and validates email/source", () => {
    expect(normalizeIntakeMobile("+91 98765-43210")).toBe("919876543210");
    expect(canonicalIntakeMobile("+91 98765-43210")).toBe("9876543210");
    expect(canonicalIntakeMobile("919876543210")).toBe("9876543210");
    expect(canonicalIntakeMobile("09876543210")).toBe("9876543210");
    expect(canonicalIntakeMobile("9876543210")).toBe("9876543210");
    expect(normalizeIntakeMobile("+91 98765-43210")).not.toBe(
      canonicalIntakeMobile("+91 98765-43210"),
    );
    expect(isValidIntakeEmail("a@b.com")).toBe(true);
    expect(isValidIntakeEmail("not-an-email")).toBe(false);
    expect(isValidIntakeSource("META_LEAD_ADS")).toBe(true);
    expect(isValidIntakeSource("NOT_A_SOURCE")).toBe(false);
  });
});

describe("meta signature + challenge contracts", () => {
  it("accepts a valid hub challenge and rejects mismatched tokens", () => {
    expect(
      verifyMetaWebhookChallenge({
        mode: "subscribe",
        verifyToken: "tok",
        challenge: "12345",
        expectedToken: "tok",
      }),
    ).toBe("12345");
    expect(
      verifyMetaWebhookChallenge({
        mode: "subscribe",
        verifyToken: "wrong",
        challenge: "12345",
        expectedToken: "tok",
      }),
    ).toBeNull();
  });

  it("verifies X-Hub-Signature-256 and rejects tampering", () => {
    const secret = "app-secret";
    const body = '{"entry":[]}';
    const signature =
      "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
    expect(verifyMetaSignature(body, signature, secret)).toBe(true);
    expect(verifyMetaSignature(body, signature, "other")).toBe(false);
    expect(verifyMetaSignature(body + "x", signature, secret)).toBe(false);
  });
});

describe("integration secret helpers", () => {
  it("generates opaque website API keys and timing-safe compares", () => {
    const key = generateWebsiteApiKey();
    expect(key.startsWith("issm_wl_")).toBe(true);
    expect(safeTimingEqual(key, key)).toBe(true);
    expect(safeTimingEqual(key, key + "x")).toBe(false);
    expect(hashVerifyToken("abc")).toHaveLength(64);
  });
});
