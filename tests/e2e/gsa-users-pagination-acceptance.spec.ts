import { expect, test, type Page } from "@playwright/test";
import { envCred, globalSuperAdminLogin, logoutToGateway } from "../helpers/e2e-login";
import { loadLocalEnv } from "../helpers/load-local-env";

loadLocalEnv();

/**
 * Authenticated QA acceptance for GSA Users IssmDataTable pagination.
 * Project: wfjfqrhrvfxhtehipnwv only. Do not overlay Desktop Production identities.
 */

async function assertQaProject() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  expect(url, "QA Supabase URL required").toMatch(/wfjfqrhrvfxhtehipnwv/);
  expect(url, "Production project forbidden").not.toMatch(/ulfpefapjpglqrqbmgxp/);
}

async function probe(page: Page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const body = document.body;
    const root = document.querySelector("[data-issm-datatable]") as HTMLElement | null;
    const scroll = document.querySelector(
      ".issm-table-workspace .issm-datatable__scroll, .issm-datatable__scroll",
    ) as HTMLElement | null;
    const sidebar = document.querySelector(".issm-sidebar") as HTMLElement | null;
    const rows = document.querySelectorAll('[data-testid="issm-datatable-row"]').length;
    window.scrollTo(99999, 99999);
    doc.scrollLeft = 99999;
    doc.scrollTop = 99999;
    body.scrollLeft = 99999;
    body.scrollTop = 99999;
    return {
      docX: Math.max(doc.scrollLeft || 0, body.scrollLeft || 0, window.scrollX || 0),
      docY: Math.max(doc.scrollTop || 0, body.scrollTop || 0, window.scrollY || 0),
      pageRowCount: root ? Number(root.getAttribute("data-page-row-count") || 0) : 0,
      pageSize: root ? Number(root.getAttribute("data-page-size") || 0) : 0,
      total: root ? Number(root.getAttribute("data-total") || 0) : 0,
      page: root ? Number(root.getAttribute("data-page") || 0) : 0,
      renderedRows: rows,
      tableScrollTop: scroll?.scrollTop ?? 0,
      tableScrollLeft: scroll?.scrollLeft ?? 0,
      tableCanX: scroll ? scroll.scrollWidth > scroll.clientWidth + 1 : false,
      tableCanY: scroll ? scroll.scrollHeight > scroll.clientHeight + 1 : false,
      sidebarTop: sidebar ? Math.round(sidebar.getBoundingClientRect().top) : null,
      options: Array.from(
        document.querySelectorAll('[data-testid="issm-datatable-page-size"] option'),
      ).map((option) => Number((option as HTMLOptionElement).value)),
    };
  });
}

async function setPageSize(page: Page, size: number) {
  await page.getByTestId("issm-datatable-page-size").selectOption(String(size));
  await expect
    .poll(async () => (await probe(page)).pageSize, { timeout: 15_000 })
    .toBe(size);
}

async function forceTableScroll(page: Page) {
  return page.evaluate(() => {
    const scroll = document.querySelector(".issm-datatable__scroll") as HTMLElement | null;
    if (!scroll) return { top: 0, left: 0 };
    scroll.scrollTop = Math.max(160, scroll.scrollHeight);
    scroll.scrollLeft = Math.max(80, scroll.scrollWidth);
    return { top: scroll.scrollTop, left: scroll.scrollLeft };
  });
}

test.describe("GSA Users pagination acceptance (QA)", () => {
  test.describe.configure({ timeout: 360_000 });

  test.beforeAll(async () => {
    await assertQaProject();
  });

  test("default 25; page sizes; filters; sort; scroll reset; document lock", async ({ page }) => {
    const candidates = [
      envCred(["DEV_GSA_EMAIL"], ["DEV_GSA_PASSWORD"]),
      envCred(["SECURITY_E2E_GSA_EMAIL"], ["SECURITY_E2E_GSA_PASSWORD"]),
    ].filter((c) => c.email && c.password);
    test.skip(candidates.length === 0, "GSA credentials missing");

    await page.setViewportSize({ width: 1366, height: 768 });
    let loggedIn = false;
    for (const gsa of candidates) {
      try {
        await globalSuperAdminLogin(page, gsa.email, gsa.password, "/super-admin/users");
        loggedIn = true;
        break;
      } catch {
        await page.context().clearCookies();
      }
    }
    test.skip(
      !loggedIn,
      "GSA QA credentials currently invalid — password reset requires separate approval",
    );

    await expect(page).toHaveURL(/\/super-admin\/users/, { timeout: 90_000 });
    await expect(page.getByTestId("issm-datatable-scroll")).toBeVisible({ timeout: 60_000 });

    const baseline = await probe(page);
    expect(baseline.docX).toBe(0);
    expect(baseline.docY).toBe(0);
    expect(baseline.pageSize).toBe(25);
    expect(baseline.options).toEqual([10, 20, 25, 50, 100]);
    expect(baseline.total).toBeGreaterThan(0);
    expect(baseline.renderedRows).toBe(baseline.pageRowCount);
    if (baseline.total >= 25) expect(baseline.pageRowCount).toBe(25);
    else expect(baseline.pageRowCount).toBe(baseline.total);

    const fullTotal = baseline.total;

    for (const size of [10, 20, 25, 50, 100] as const) {
      await setPageSize(page, size);
      const afterSize = await probe(page);
      expect(afterSize.page).toBe(1);
      expect(afterSize.pageSize).toBe(size);
      expect(afterSize.total).toBe(fullTotal);
      expect(afterSize.renderedRows).toBe(afterSize.pageRowCount);
      if (fullTotal >= size) expect(afterSize.pageRowCount).toBe(size);
      else expect(afterSize.pageRowCount).toBe(fullTotal);
      expect(afterSize.docX).toBe(0);
      expect(afterSize.docY).toBe(0);
    }

    // Search recalculates total from the loaded directory.
    await setPageSize(page, 10);
    await page.getByTestId("issm-datatable-search").fill("zzz-no-match-issm-qa");
    await expect
      .poll(async () => (await probe(page)).total, { timeout: 10_000 })
      .toBe(0);
    await expect(page.locator(".issm-datatable__empty")).toBeVisible();
    await page.getByTestId("issm-datatable-search").fill("");
    await expect
      .poll(async () => (await probe(page)).total, { timeout: 10_000 })
      .toBe(fullTotal);

    // Status filter (URL) reloads server directory; client page-size state is retained.
    await page.locator("label", { hasText: "Status" }).locator("select").selectOption("ACTIVE");
    await expect(page.getByTestId("issm-datatable-scroll")).toBeVisible({ timeout: 60_000 });
    const filtered = await probe(page);
    expect(filtered.docX).toBe(0);
    expect(filtered.docY).toBe(0);
    expect(filtered.pageSize).toBe(10);
    expect(filtered.page).toBe(1);
    expect(filtered.renderedRows).toBe(filtered.pageRowCount);
    if (filtered.total >= 10) expect(filtered.pageRowCount).toBe(10);
    else expect(filtered.pageRowCount).toBe(filtered.total);

    // Sort by Name keeps windowing.
    await page.getByRole("button", { name: /Name/i }).first().click();
    await expect
      .poll(async () => (await probe(page)).page, { timeout: 10_000 })
      .toBe(1);
    const sorted = await probe(page);
    expect(sorted.renderedRows).toBe(sorted.pageRowCount);

    await setPageSize(page, 10);
    const sized = await probe(page);
    test.skip(sized.total <= 10, "Need more than one page of users for page-change checks");

    const scrolled = await forceTableScroll(page);
    expect(scrolled.top + scrolled.left).toBeGreaterThan(0);

    const sidebarBefore = (await probe(page)).sidebarTop;
    await page.getByTestId("issm-datatable-next").click();
    await expect
      .poll(async () => (await probe(page)).page, { timeout: 15_000 })
      .toBe(2);

    const page2 = await probe(page);
    expect(page2.tableScrollTop).toBe(0);
    expect(page2.tableScrollLeft).toBe(0);
    expect(page2.page).toBe(2);
    expect(page2.pageRowCount).toBeGreaterThan(0);
    expect(page2.pageRowCount).toBeLessThanOrEqual(10);
    expect(page2.docX).toBe(0);
    expect(page2.docY).toBe(0);
    expect(page2.sidebarTop).toBe(sidebarBefore);

    // Final page remainder.
    const lastPage = Math.ceil(page2.total / 10);
    while ((await probe(page)).page < lastPage) {
      await page.getByTestId("issm-datatable-next").click();
      await page.waitForTimeout(120);
    }
    const finalPage = await probe(page);
    const expectedRemainder = page2.total % 10 === 0 ? 10 : page2.total % 10;
    expect(finalPage.page).toBe(lastPage);
    expect(finalPage.pageRowCount).toBe(expectedRemainder);
    expect(finalPage.renderedRows).toBe(expectedRemainder);

    if (finalPage.tableCanX || finalPage.tableCanY) {
      const moved = await page.evaluate(() => {
        const scroll = document.querySelector(".issm-datatable__scroll") as HTMLElement | null;
        if (!scroll) return { ok: false, left: 0, top: 0 };
        scroll.scrollLeft = Math.max(0, scroll.scrollWidth - scroll.clientWidth);
        scroll.scrollTop = Math.max(0, scroll.scrollHeight - scroll.clientHeight);
        return { ok: true, left: scroll.scrollLeft, top: scroll.scrollTop };
      });
      expect(moved.ok).toBeTruthy();
      if (finalPage.tableCanX) expect(moved.left).toBeGreaterThan(0);
      if (finalPage.tableCanY) expect(moved.top).toBeGreaterThan(0);
      const afterMove = await probe(page);
      expect(afterMove.docX).toBe(0);
      expect(afterMove.docY).toBe(0);
      expect(afterMove.sidebarTop).toBe(sidebarBefore);
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/super-admin/users", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".issm-shell")).toBeVisible({ timeout: 60_000 });
    const mobile = await probe(page);
    expect(mobile.docX).toBe(0);

    await logoutToGateway(page);
  });
});
