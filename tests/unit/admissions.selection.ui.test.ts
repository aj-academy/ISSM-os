import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

function resolve(file: string) {
  return path.resolve(process.cwd(), file);
}

const selectionPanelPath = "src/components/admissions/application-selection-panel.tsx";
const offerPanelPath = "src/components/admissions/application-offer-panel.tsx";
const offersPagePath = "src/app/(protected)/admissions/offers/page.tsx";
const offerDetailPath = "src/app/(protected)/admissions/offers/[offerId]/page.tsx";
const letterPagePath = "src/app/(protected)/admissions/offers/[offerId]/letter/page.tsx";
const workspacePath = "src/components/admissions/offers-workspace.tsx";

describe("admissions selection + offers UI contracts", () => {
  it("ships selection and offer panels with readiness and offer number signals", () => {
    expect(existsSync(resolve(selectionPanelPath))).toBe(true);
    expect(existsSync(resolve(offerPanelPath))).toBe(true);

    const selectionPanel = read(selectionPanelPath);
    const offerPanel = read(offerPanelPath);

    expect(selectionPanel).toContain("ApplicationSelectionPanel");
    expect(selectionPanel).toMatch(/Selection/);
    expect(selectionPanel).toMatch(/readiness/i);
    expect(selectionPanel).toContain("ready for a selection decision");

    expect(offerPanel).toContain("ApplicationOfferPanel");
    expect(offerPanel).toContain("offer_number");
    expect(offerPanel).toMatch(/[Ll]etter/);
  });

  it("lists offers via OffersWorkspace and exposes letter pages", () => {
    expect(existsSync(resolve(offersPagePath))).toBe(true);
    expect(existsSync(resolve(offerDetailPath))).toBe(true);
    expect(existsSync(resolve(letterPagePath))).toBe(true);
    expect(existsSync(resolve(workspacePath))).toBe(true);

    const offersPage = read(offersPagePath);
    const workspace = read(workspacePath);
    const letterPage = read(letterPagePath);
    const offerDetail = read(offerDetailPath);

    expect(offersPage).toContain("OffersWorkspace");
    expect(workspace).toContain("export function OffersWorkspace");
    expect(workspace).toContain("offer_number");
    expect(letterPage).toMatch(/letter/i);
    expect(offerDetail).toContain("offer_number");
  });
});
