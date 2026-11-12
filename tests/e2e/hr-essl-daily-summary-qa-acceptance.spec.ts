import { expect, test } from "@playwright/test";
import path from "node:path";
import { envCred, globalSuperAdminLogin } from "../helpers/e2e-login";
import { loadLocalEnv } from "../helpers/load-local-env";

loadLocalEnv();

const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";
const FIXTURE = path.resolve(
  process.cwd(),
  "fixtures/hr/qa-essl-daily-summary-acceptance.csv",
);
const RAW_FIXTURE = path.resolve(
  process.cwd(),
  "fixtures/hr/synthetic-essl-attendance-sample.csv",
);

test.describe.configure({ mode: "serial" });

async function approveCompanyMap(
  page: import("@playwright/test").Page,
  companyLabel: string,
  campusLabel: string,
) {
  await page.getByRole("button", { name: "Refresh maps" }).click();
  await expect(page.getByText("Working…")).toHaveCount(0, { timeout: 30_000 });
  const already = page.locator("li").filter({ hasText: companyLabel }).filter({ hasText: /APPROVED/i });
  if ((await already.count()) > 0) return;

  await page.getByLabel("Vendor company label").selectOption({ label: companyLabel });
  await page.getByLabel("Campus for company map").selectOption({ label: campusLabel });
  const confirm = page.locator("label", { hasText: "Confirm mapping" }).getByRole("checkbox");
  if (!(await confirm.isChecked())) await confirm.check();
  await expect(confirm).toBeChecked();
  const save = page.getByRole("button", { name: "Save approved map" });
  await expect(save).toBeEnabled({ timeout: 15_000 });
  await save.click();
  await expect(page.getByText("Working…")).toHaveCount(0, { timeout: 45_000 });
  await expect(
    page.getByText(new RegExp(`Approved mapping for '${companyLabel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}'`, "i")),
  ).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Refresh maps" }).click();
  await expect(page.getByText("Working…")).toHaveCount(0, { timeout: 30_000 });
  await expect(already).toBeVisible({ timeout: 30_000 });
}

test.describe("QA eSSL daily-summary acceptance", () => {
  test.setTimeout(180_000);

  test.beforeAll(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
    expect(url).toMatch(new RegExp(QA));
    expect(url).not.toMatch(new RegExp(PROD));
  });

  test("GSA login, map C1/C2, import synthetic CSV, duplicate + filters", async ({
    page,
  }) => {
    const gsa = envCred(["DEV_GSA_EMAIL", "SECURITY_E2E_GSA_EMAIL"], [
      "DEV_GSA_PASSWORD",
      "SECURITY_E2E_GSA_PASSWORD",
    ]);
    test.skip(!gsa.email || !gsa.password, "Authorized QA GSA credentials unavailable");

    await globalSuperAdminLogin(page, gsa.email!, gsa.password!, "/super-admin/hr");
    await expect(page).toHaveURL((url) => url.pathname === "/super-admin/hr", {
      timeout: 60_000,
    });
    await expect(page.getByRole("heading", { name: "Attendance CSV import" })).toBeVisible({
      timeout: 60_000,
    });

    // Campus options must not include foreign-institution campuses by label XINST
    const campusSelect = page.getByLabel("Campus for company map");
    // Upload first so company labels populate
    await page.getByLabel("Attendance CSV file").setInputFiles(FIXTURE);
    await expect(page.getByText("DAILY_SUMMARY")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("Mapping blocked", { exact: false })).toBeVisible();

    const blockedCard = page.locator("dl").getByText("Mapping blocked").locator("..");
    await expect(blockedCard.getByText(/^[1-9]/)).toBeVisible();

    await approveCompanyMap(page, "ISSM C1", "Alagappa");
    await approveCompanyMap(page, "ISSM- C2", "Malaysian");

    // Default must remain available as label but we never approve it
    const companyOptions = await page.getByLabel("Vendor company label").locator("option").allTextContents();
    expect(companyOptions.some((t) => t.trim() === "Default")).toBeTruthy();

    // Ensure XINST campus is not offered
    const campusOptions = await campusSelect.locator("option").allTextContents();
    expect(campusOptions.join(" ")).not.toMatch(/XINST/i);

    // Re-upload / re-preview
    await page.getByLabel("Attendance CSV file").setInputFiles(FIXTURE);
    await expect(page.getByText("DAILY_SUMMARY")).toBeVisible({ timeout: 60_000 });

    // Mapping blocked should drop (Default row(s) may remain blocked)
    const mappingBlockedText = await page
      .locator("dt", { hasText: "Mapping blocked" })
      .locator("..")
      .locator("dd")
      .innerText();
    expect(Number(mappingBlockedText.trim())).toBeGreaterThanOrEqual(1); // Default
    expect(Number(mappingBlockedText.trim())).toBeLessThan(10);

    await expect(page.getByText("SE markers", { exact: true })).toBeVisible();
    await expect(page.getByText("Missing OUT records", { exact: true })).toBeVisible();

    // Filters: SE marker
    await page.getByLabel("Review flag filter").selectOption("SE_MARKER");
    await expect(page.locator("td", { hasText: "SE_MARKER" }).first()).toBeVisible();
    await page.getByLabel("Review flag filter").selectOption("ALL");
    await page.getByLabel("Validation state filter").selectOption("BLOCKED_MAPPING");
    await expect(page.locator("td", { hasText: "BLOCKED_MAPPING" }).first()).toBeVisible();
    await page.getByLabel("Validation state filter").selectOption("ALL");

    // Import (or already imported from prior QA run — then expect 0 importable)
    const importBtn = page.getByRole("button", { name: /Confirm import/i });
    const importLabel = await importBtn.innerText();
    if (/Confirm import \(0 record/.test(importLabel)) {
      await expect(importBtn).toBeDisabled();
    } else {
      await expect(importBtn).toBeEnabled({ timeout: 15_000 });
      await importBtn.click();
      await expect(page.getByText("Working…")).toHaveCount(0, { timeout: 90_000 });
    }

    // Duplicate re-import: stored hashes force DUPLICATE / 0 importable
    await page.getByLabel("Attendance CSV file").setInputFiles(FIXTURE);
    await expect(page.getByText("DAILY_SUMMARY")).toBeVisible({ timeout: 60_000 });
    await page.getByLabel("Validation state filter").selectOption("DUPLICATE");
    await expect(page.locator("td", { hasText: "DUPLICATE" }).first()).toBeVisible({
      timeout: 30_000,
    });
    const reimportBtn = page.getByRole("button", { name: /Confirm import/i });
    await expect(reimportBtn).toBeDisabled();
    await expect(reimportBtn).toContainText(/Confirm import \(0 record/);

    // Attendance history section present + filterable
    await expect(page.getByRole("heading", { name: "Attendance records" })).toBeVisible();
    const campusFilter = page.getByLabel(/campus/i).first();
    if (await campusFilter.isVisible().catch(() => false)) {
      await campusFilter.selectOption({ label: /Alagappa|All/i }).catch(() => undefined);
    }

    // Mobile viewport smoke
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole("heading", { name: "Attendance CSV import" })).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 800 });

    // Raw-punch regression
    await page.getByLabel("Attendance CSV file").setInputFiles(RAW_FIXTURE);
    await expect(page.getByText("RAW_PUNCH")).toBeVisible({ timeout: 60_000 });
  });
});
