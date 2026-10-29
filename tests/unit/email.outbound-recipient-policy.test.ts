import { describe, expect, it } from "vitest";
import {
  filterDeliverableOutboundRecipients,
  isDeliverableOutboundEmail,
  isNonDeliverableOutboundEmail,
} from "@/lib/email/outbound-recipient-policy";

describe("outbound recipient policy", () => {
  it("blocks RFC special-use and synthetic fixture domains", () => {
    expect(isNonDeliverableOutboundEmail("admissions-officer-ui@issm.test")).toBe(true);
    expect(isNonDeliverableOutboundEmail("user@example.com")).toBe(true);
    expect(isNonDeliverableOutboundEmail("x@y.invalid")).toBe(true);
    expect(isNonDeliverableOutboundEmail("a@b.localhost")).toBe(true);
    expect(isNonDeliverableOutboundEmail("lead@pending-email.issm.invalid")).toBe(true);
  });

  it("allows real institutional and QA mailboxes", () => {
    expect(isDeliverableOutboundEmail("admission@issm.in")).toBe(true);
    expect(isDeliverableOutboundEmail("ops@ajacademy.edu")).toBe(true);
  });

  it("filters lists without rewriting to other recipients", () => {
    const { allowed, skipped } = filterDeliverableOutboundRecipients([
      "admission@issm.in",
      "admissions-officer-ui@issm.test",
      "admission@issm.in",
      "manager@example.com",
    ]);
    expect(allowed).toEqual(["admission@issm.in"]);
    expect(skipped).toEqual(["admissions-officer-ui@issm.test", "manager@example.com"]);
  });
});
