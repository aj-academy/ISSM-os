import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isAdmissionOfferLogicallyExpired } from "@/types/admissions";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const selection = read("src/server/services/admissions/selection.ts");
const offers = read("src/server/services/admissions/offers.ts");

describe("admissions selection + offers service contracts", () => {
  it("treats only past-valid ISSUED offers as logically expired", () => {
    const now = Date.parse("2026-09-25T12:00:00.000Z");
    expect(
      isAdmissionOfferLogicallyExpired(
        { status: "ISSUED", valid_until: "2026-09-24T12:00:00.000Z" },
        now,
      ),
    ).toBe(true);
    expect(
      isAdmissionOfferLogicallyExpired(
        { status: "ISSUED", valid_until: "2026-09-26T12:00:00.000Z" },
        now,
      ),
    ).toBe(false);
    expect(
      isAdmissionOfferLogicallyExpired(
        { status: "DRAFT", valid_until: "2026-09-24T12:00:00.000Z" },
        now,
      ),
    ).toBe(false);
    expect(
      isAdmissionOfferLogicallyExpired({ status: "ISSUED", valid_until: null }, now),
    ).toBe(false);
    expect(
      isAdmissionOfferLogicallyExpired(
        { status: "ACCEPTED", valid_until: "2026-09-24T12:00:00.000Z" },
        now,
      ),
    ).toBe(false);
  });

  it("exports key selection and offer service functions", () => {
    expect(selection).toContain("export async function getSelectionReadiness");
    expect(selection).toContain("export async function getSelectionDecision");
    expect(selection).toContain("export async function makeSelectionDecision");
    expect(selection).toContain("export async function getApplicationSelectionPanel");
    expect(offers).toContain("export async function listOffers");
    expect(offers).toContain("export async function createOffer");
    expect(offers).toContain("export async function issueOffer");
    expect(offers).toContain("export async function acceptOffer");
    expect(offers).toContain("export async function declineOffer");
    expect(offers).toContain("export async function withdrawOffer");
    expect(offers).toContain("export async function reissueOffer");
    expect(offers).toContain("export async function getApplicationOfferPanel");
  });

  it("builds offer letters and confirmation readiness without student profiles", () => {
    expect(offers).toContain("export function buildOfferLetterHtml");
    expect(offers).toContain("export async function getAdmissionConfirmationReadiness");
    expect(offers).toContain("Offer number:");
    expect(selection).not.toMatch(/student_profiles/);
    expect(offers).not.toMatch(/student_profiles/);
    expect(selection).not.toMatch(/\.from\(["']student_profiles["']\)/);
    expect(offers).not.toMatch(/\.from\(["']student_profiles["']\)/);
  });
});
