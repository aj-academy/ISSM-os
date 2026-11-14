import { expect, test, type Page } from "@playwright/test";
import { envCred, globalSuperAdminLogin, logoutToGateway } from "../helpers/e2e-login";
import { loadLocalEnv } from "../helpers/load-local-env";

loadLocalEnv();

/**
 * Authenticated QA acceptance for GSA Users pagination + Admissions-like content scroll.
 * Project: wfjfqrhrvfxhtehipnwv only.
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
    const content = document.querySelector(".issm-content") as HTMLElement | null;
    const root = document.querySelector("[data-issm-datatable]") as HTMLElement | null;
    const scroll = document.querySelector(".issm-datatable__scroll") as HTMLElement | null;
    const footer = document.querySelector('[data-testid="issm-datatable-footer"]') as HTMLElement | null;
    const sidebar = document.querySelector(".issm-sidebar") as HTMLElement | null;
    const rows = document.querySelectorAll('[data-testid="issm-datatable-row"]');
    const lastRow = rows[rows.length - 1] as HTMLElement | undefined;

    window.scrollTo(99999, 99999);
    doc.scrollLeft = 99999;
    doc.scrollTop = 99999;
    body.scrollLeft = 99999;
    body.scrollTop = 99999;

    return {
      docX: Math.max(doc.scrollLeft || 0, body.scrollLeft || 0, window.scrollX || 0),
      docY: Math.max(doc.scrollTop || 0, body.scrollTop || 0, window.scrollY || 0),
      contentScrollTop: content?.scrollTop ?? 0,
      contentCanY: content ? content.scrollHeight > content.clientHeight + 1 : false,
      pageRowCount: root ? Number(root.getAttribute("data-page-row-count") || 0) : 0,
      pageSize: root ? Number(root.getAttribute("data-page-size") || 0) : 0,
      total: root ? Number(root.getAttribute("data-total") || 0) : 0,
      page: root ? Number(root.getAttribute("data-page") || 0) : 0,
      renderedRows: rows.length,
      tableScrollTop: scroll?.scrollTop ?? 0,
      tableScrollLeft: scroll?.scrollLeft ?? 0,
      tableCanX: scroll ? scroll.scrollWidth > scroll.clientWidth + 1 : false,
      tableCanY: scroll ? scroll.scrollHeight > scroll.clientHeight + 1 : false,
      tableClientH: scroll ? Math.round(scroll.clientHeight) : 0,
      tableScrollH: scroll ? Math.round(scroll.scrollHeight) : 0,
      lastRowBottom: lastRow ? Math.round(lastRow.getBoundingClientRect().bottom) : null,
      footerTop: footer ? Math.round(footer.getBoundingClientRect().top) : null,
      footerVisible:
        footer != null &&
        footer.getBoundingClientRect().top < window.innerHeight &&
        footer.getBoundingClientRect().bottom > 0,
      sidebarTop: sidebar ? Math.round(sidebar.getBoundingClientRect().top) : null,
      options: Array.from(
        document.querySelectorAll('[data-testid="issm-datatable-page-size"] option'),
      ).map((option) => Number((option as HTMLOptionElement).value)),
      usesUsersDirectory: Boolean(document.querySelector(".issm-users-directory")),
      usesNestedWorkspace: Boolean(document.querySelector(".issm-table-workspace")),
    };
  });
}

async function setPageSize(page: Page, size: number) {
  const root = page.locator("[data-issm-datatable]");
  await expect(root).not.toHaveAttribute("aria-busy", "true", { timeout: 60_000 });
  await page.getByTestId("issm-datatable-page-size").selectOption(String(size));
  await expect
    .poll(async () => (await probe(page)).pageSize, { timeout: 60_000 })
    .toBe(size);
}

async function scrollContent(page: Page, top: number) {
  return page.evaluate((nextTop) => {
    const content = document.querySelector(".issm-content") as HTMLElement | null;
    if (!content) return 0;
    content.scrollTop = nextTop;
    return content.scrollTop;
  }, top);
}

async function rowKeys(page: Page) {
  return page.locator('[data-testid="issm-datatable-row"]').evaluateAll((rows) =>
    rows.map((row) => row.getAttribute("data-row-key") ?? ""),
  );
}

function labeledSelect(page: Page, name: string) {
  return page.locator("label").filter({
    has: page.locator("span", { hasText: new RegExp(`^${name}$`) }),
  }).locator("select");
}

async function directorySettled(page: Page) {
  await expect
    .poll(async () => {
      const state = await probe(page);
      return state.renderedRows === state.pageRowCount;
    }, { timeout: 90_000 })
    .toBe(true);
}

test.describe("GSA Users pagination acceptance (QA)", () => {
  test.describe.configure({ timeout: 480_000 });

  test.beforeAll(async () => {
    await assertQaProject();
  });

  test("content scroll; page sizes; filters; sort; no nested table Y", async ({ page }) => {
    const candidates = [
      envCred(["DEV_GSA_EMAIL"], ["DEV_GSA_PASSWORD"]),
      envCred(["SECURITY_E2E_GSA_EMAIL"], ["SECURITY_E2E_GSA_PASSWORD"]),
    ].filter((c) => c.email && c.password);
    test.skip(candidates.length === 0, "GSA credentials missing");

    await page.setViewportSize({ width: 1648, height: 900 });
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
    expect(baseline.usesUsersDirectory).toBeTruthy();
    expect(baseline.usesNestedWorkspace).toBeFalsy();
    expect(baseline.docX).toBe(0);
    expect(baseline.docY).toBe(0);
    expect(baseline.pageSize).toBe(25);
    expect(baseline.options).toEqual([10, 20, 25, 50, 100]);
    expect(baseline.total).toBeGreaterThan(0);
    expect(baseline.renderedRows).toBe(baseline.pageRowCount);
    if (baseline.total >= 25) expect(baseline.pageRowCount).toBe(25);
    else expect(baseline.pageRowCount).toBe(baseline.total);
    // Natural height: scrollport grows with rows (no tiny nested viewport).
    expect(baseline.tableScrollH).toBeGreaterThanOrEqual(baseline.tableClientH);
    expect(baseline.tableCanY).toBeFalsy();
    if (baseline.pageRowCount >= 10) {
      expect(baseline.contentCanY).toBeTruthy();
    }

    const fullTotal = baseline.total;
    const sidebarBefore = baseline.sidebarTop;

    // Mid-scroll through rows via main content owner.
    const mid = await scrollContent(page, Math.min(420, Math.max(180, baseline.tableClientH / 3)));
    expect(mid).toBeGreaterThan(0);
    const midProbe = await probe(page);
    expect(midProbe.contentScrollTop).toBeGreaterThan(0);
    expect(midProbe.docX).toBe(0);
    expect(midProbe.sidebarTop).toBe(sidebarBefore);

    // Bottom: last row reachable and pagination after it.
    await scrollContent(page, 99999);
    const bottom = await probe(page);
    expect(bottom.footerVisible).toBeTruthy();
    expect(bottom.footerTop).not.toBeNull();
    expect(bottom.lastRowBottom).not.toBeNull();
    expect((bottom.footerTop as number) + 1).toBeGreaterThanOrEqual(bottom.lastRowBottom as number);
    expect(bottom.tableCanY).toBeFalsy();
    expect(bottom.docX).toBe(0);

    for (const size of [10, 20, 25, 50, 100] as const) {
      await setPageSize(page, size);
      const afterSize = await probe(page);
      expect(afterSize.page).toBe(1);
      expect(afterSize.pageSize).toBe(size);
      expect(afterSize.total).toBe(fullTotal);
      expect(afterSize.renderedRows).toBe(afterSize.pageRowCount);
      expect(afterSize.contentScrollTop).toBe(0);
      expect(afterSize.tableCanY).toBeFalsy();
      if (fullTotal >= size) expect(afterSize.pageRowCount).toBe(size);
      else expect(afterSize.pageRowCount).toBe(fullTotal);
      expect(afterSize.docX).toBe(0);
      expect(afterSize.docY).toBe(0);
    }

    await setPageSize(page, 10);
    await page.getByTestId("issm-datatable-search").fill("zzz-no-match-issm-qa");
    await expect
      .poll(async () => (await probe(page)).total, { timeout: 30_000 })
      .toBe(0);
    await expect(page.locator(".issm-datatable__empty")).toBeVisible();
    await page.getByTestId("issm-datatable-search").fill("");
    await expect
      .poll(async () => (await probe(page)).total, { timeout: 30_000 })
      .toBe(fullTotal);

    await page.locator("label", { hasText: "Status" }).locator("select").selectOption("ACTIVE");
    await expect(page.getByTestId("issm-datatable-scroll")).toBeVisible({ timeout: 60_000 });
    const filtered = await probe(page);
    expect(filtered.docX).toBe(0);
    expect(filtered.pageSize).toBe(10);
    expect(filtered.page).toBe(1);
    expect(filtered.tableCanY).toBeFalsy();
    expect(filtered.renderedRows).toBe(filtered.pageRowCount);
    if (filtered.total >= 10) expect(filtered.pageRowCount).toBe(10);
    else expect(filtered.pageRowCount).toBe(filtered.total);

    await page.getByRole("button", { name: /Name/i }).first().click();
    await expect
      .poll(async () => (await probe(page)).page, { timeout: 30_000 })
      .toBe(1);

    await setPageSize(page, 10);
    const sized = await probe(page);
    test.skip(sized.total <= 10, "Need more than one page of users for page-change checks");

    await scrollContent(page, 280);
    if (sized.tableCanX) {
      await page.evaluate(() => {
        const scroll = document.querySelector(".issm-datatable__scroll") as HTMLElement | null;
        if (scroll) scroll.scrollLeft = Math.max(80, scroll.scrollWidth);
      });
    }

    const page1Keys = await rowKeys(page);
    await page.getByTestId("issm-datatable-next").click();
    await expect
      .poll(async () => (await probe(page)).page, { timeout: 45_000 })
      .toBe(2);
    await expect(page).toHaveURL(/[?&]page=2(?:&|$)/);

    const page2 = await probe(page);
    const page2Keys = await rowKeys(page);
    expect(page2.contentScrollTop).toBe(0);
    expect(page2.tableScrollLeft).toBe(0);
    expect(page2.tableScrollTop).toBe(0);
    expect(page2.pageRowCount).toBeGreaterThan(0);
    expect(page2.pageRowCount).toBeLessThanOrEqual(10);
    expect(page2.docX).toBe(0);
    expect(page2.sidebarTop).toBe(sidebarBefore);
    expect(page2.tableCanY).toBeFalsy();
    expect(new Set(page2Keys).size).toBe(page2Keys.length);
    for (const key of page2Keys) {
      expect(key.length).toBeGreaterThan(0);
      expect(page1Keys).not.toContain(key);
    }

    const lastPage = Math.ceil(page2.total / 10);
    let currentPage = page2.page;
    while (currentPage < lastPage) {
      await page.getByTestId("issm-datatable-next").click();
      const nextPage = currentPage + 1;
      await expect
        .poll(async () => (await probe(page)).page, { timeout: 45_000 })
        .toBe(nextPage);
      currentPage = nextPage;
    }
    const finalPage = await probe(page);
    const expectedRemainder = page2.total % 10 === 0 ? 10 : page2.total % 10;
    expect(finalPage.page).toBe(lastPage);
    expect(finalPage.pageRowCount).toBe(expectedRemainder);
    expect(finalPage.renderedRows).toBe(expectedRemainder);

    if (finalPage.tableCanX) {
      const moved = await page.evaluate(() => {
        const scroll = document.querySelector(".issm-datatable__scroll") as HTMLElement | null;
        if (!scroll) return { ok: false, left: 0 };
        scroll.scrollLeft = Math.max(0, scroll.scrollWidth - scroll.clientWidth);
        return { ok: true, left: scroll.scrollLeft };
      });
      expect(moved.ok).toBeTruthy();
      expect(moved.left).toBeGreaterThan(0);
      const afterMove = await probe(page);
      expect(afterMove.docX).toBe(0);
      expect(afterMove.tableCanY).toBeFalsy();
      expect(afterMove.sidebarTop).toBe(sidebarBefore);
    }

    await labeledSelect(page, "Module").selectOption("ACADEMICS");
    await directorySettled(page);
    await expect(page).toHaveURL(/module=ACADEMICS/);

    const roleSelect = labeledSelect(page, "Role");
    const roleValue = await roleSelect.locator("option").nth(1).getAttribute("value");
    expect(roleValue).toBeTruthy();
    await roleSelect.selectOption(roleValue ?? "");
    await directorySettled(page);
    await expect(page).toHaveURL(new RegExp(`[?&]role=${roleValue}(?:&|$)`));
    await expect(page).toHaveURL(/module=ACADEMICS/);

    const campusSelect = page.getByTestId("campus-selector").locator("select");
    if ((await campusSelect.count()) > 0) {
      const selectedCampus = await campusSelect.inputValue();
      if (!selectedCampus) {
        const firstCampus = await campusSelect.locator("option").nth(1).getAttribute("value");
        if (firstCampus) {
          await campusSelect.selectOption(firstCampus);
          await expect(page.getByTestId("campus-viewing-badge")).toBeVisible({ timeout: 30_000 });
          await directorySettled(page);
        }
      }
    }
    const combined = await probe(page);
    expect(combined.renderedRows).toBe(combined.pageRowCount);
    expect(combined.page).toBeGreaterThanOrEqual(1);
    expect(combined.tableCanY).toBeFalsy();
    expect(combined.docX).toBe(0);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/super-admin/users", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".issm-shell")).toBeVisible({ timeout: 60_000 });
    const mobile = await probe(page);
    expect(mobile.docX).toBe(0);
    expect(mobile.usesUsersDirectory).toBeTruthy();

    await logoutToGateway(page);
  });
});
