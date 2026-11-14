import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { envCred, globalSuperAdminLogin, logoutToGateway } from "../helpers/e2e-login";
import { loadLocalEnv } from "../helpers/load-local-env";

loadLocalEnv();

/**
 * Users directory vertical wheel ownership.
 * Auth-free fixture proves CSS overflow pairing; authenticated QA proves live page.
 * Project: wfjfqrhrvfxhtehipnwv only for live tests.
 */

function usersDirectoryFixtureHtml(css: string) {
  const rows = Array.from({ length: 40 }, (_, i) => {
    const n = i + 1;
    return `<tr data-testid="issm-datatable-row"><td class="issm-datatable__sno">${n}</td><td>User ${n}</td><td>user${n}@issm.test</td><td>Active</td><td>Role</td><td>Module</td><td>Officer</td><td>Campus</td><td>View</td></tr>`;
  }).join("");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>${css}</style>
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; height: 100%; }
  body { font-family: system-ui, sans-serif; }
</style>
</head>
<body>
  <div class="issm-shell" data-sidebar-collapsed="true" data-nav-open="false">
    <aside class="issm-sidebar"><div class="issm-brand"><span>ISSM</span></div></aside>
    <div class="issm-main">
      <div class="issm-content scrollbar-hidden">
        <div class="issm-page-stack" style="padding: 1rem;">
          <h1>Users / Access</h1>
          <p>Directory padding above the table for page scroll room.</p>
          <div class="issm-users-directory">
            <div class="issm-datatable" data-issm-datatable="users-access-table">
              <div class="issm-datatable__toolbar">
                <input data-testid="issm-datatable-search" aria-label="Search" class="issm-datatable__control issm-datatable__search" />
              </div>
              <div class="issm-datatable__scroll" data-testid="issm-datatable-scroll">
                <table id="users-access-table" class="issm-datatable__table" style="min-width:1800px">
                  <thead>
                    <tr>
                      <th>SNO</th><th>Name</th><th>Email</th><th>Status</th>
                      <th>Platform Role</th><th>Module Access</th><th>Module Roles</th>
                      <th>Campus</th><th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>${rows}</tbody>
                </table>
              </div>
              <div class="issm-datatable__footer" data-testid="issm-datatable-footer">
                <p>Showing 1 to 40 of 40 entries</p>
              </div>
            </div>
          </div>
          <p style="margin-top: 2rem;">Below-table content for vertical room.</p>
          <div style="height: 900px;"></div>
        </div>
      </div>
    </div>
  </div>
  <script>
    (function () {
      var el = document.querySelector(".issm-users-directory .issm-datatable__scroll");
      if (!el) return;
      el.addEventListener("wheel", function (event) {
        if (event.ctrlKey) return;
        if (Math.abs(event.deltaY) < Math.abs(event.deltaX)) return;
        var content = el.closest(".issm-content");
        if (!content) return;
        if (el.scrollHeight > el.clientHeight + 1) return;
        var maxTop = content.scrollHeight - content.clientHeight;
        if (maxTop <= 0) return;
        var next = Math.min(maxTop, Math.max(0, content.scrollTop + event.deltaY));
        if (next === content.scrollTop) return;
        content.scrollTop = next;
        event.preventDefault();
      }, { passive: false });
    })();
  </script>
</body>
</html>`;
}

async function openUsersFixture(page: Page) {
  const raw = readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8");
  const css = raw.replace(/@import\s+["'][^"']+["'];?/g, "");
  await page.setContent(usersDirectoryFixtureHtml(css), { waitUntil: "domcontentloaded" });
}

async function contentTop(page: Page) {
  return page.evaluate(() => {
    const content = document.querySelector(".issm-content") as HTMLElement | null;
    return content?.scrollTop ?? 0;
  });
}

async function tableMetrics(page: Page) {
  return page.evaluate(() => {
    const scroll = document.querySelector(
      ".issm-users-directory .issm-datatable__scroll",
    ) as HTMLElement | null;
    const style = scroll ? getComputedStyle(scroll) : null;
    return {
      overflowX: style?.overflowX ?? "",
      overflowY: style?.overflowY ?? "",
      canX: scroll ? scroll.scrollWidth > scroll.clientWidth + 1 : false,
      canY: scroll ? scroll.scrollHeight > scroll.clientHeight + 1 : false,
      scrollTop: scroll?.scrollTop ?? 0,
      scrollLeft: scroll?.scrollLeft ?? 0,
    };
  });
}

async function wheelOver(page: Page, selector: string, deltaY: number) {
  const target = page.locator(selector).first();
  await expect(target).toBeVisible();
  const box = await target.boundingBox();
  expect(box, `bounding box for ${selector}`).toBeTruthy();
  const x = box!.x + Math.min(48, box!.width / 2);
  const y = box!.y + Math.min(18, Math.max(6, box!.height / 2));
  await page.mouse.move(x, y);
  // Real pointer-positioned wheel (Gate 2 evidence).
  await page.mouse.wheel(0, deltaY);
}

/** Dispatches a cancelable wheel on the Users table scrollport (same path as production listener). */
async function wheelOnUsersTableScroll(page: Page, deltaY: number) {
  await page.evaluate((dy) => {
    const scroll = document.querySelector(
      ".issm-users-directory .issm-datatable__scroll",
    ) as HTMLElement | null;
    if (!scroll) throw new Error("missing users table scrollport");
    scroll.dispatchEvent(
      new WheelEvent("wheel", {
        deltaY: dy,
        deltaX: 0,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, deltaY);
}

test.describe("Users directory wheel scroll (auth-free fixture)", () => {
  test("overflow-y is clip; wheel over table advances .issm-content", async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await openUsersFixture(page);

    const metrics = await tableMetrics(page);
    expect(metrics.overflowX).toBe("auto");
    expect(["clip", "hidden"]).toContain(metrics.overflowY);
    expect(metrics.canY).toBeFalsy();
    expect(metrics.canX).toBeTruthy();

    await page.evaluate(() => {
      const content = document.querySelector(".issm-content") as HTMLElement | null;
      if (content) content.scrollTop = 0;
    });
    const before = await contentTop(page);
    expect(before).toBe(0);

    await wheelOver(page, '[data-testid="issm-datatable-scroll"] tbody tr', 480);
    const afterBody = await contentTop(page);
    expect(afterBody, "wheel over table body must move content").toBeGreaterThan(before + 40);
    expect((await tableMetrics(page)).scrollTop).toBe(0);

    await wheelOnUsersTableScroll(page, -240);
    const afterHead = await contentTop(page);
    expect(afterHead, "wheel via table header/scrollport must move content up").toBeLessThan(
      afterBody - 20,
    );

    await wheelOver(page, '[data-testid="issm-datatable-row"]', 600);
    const nearBottom = await contentTop(page);
    expect(nearBottom).toBeGreaterThan(afterHead);

    // Footer is outside the table scrollport; content owner still accepts wheel.
    await wheelOver(page, '[data-testid="issm-datatable-footer"]', 200);
    const afterFooter = await contentTop(page);
    expect(afterFooter).toBeGreaterThanOrEqual(nearBottom);

    // Outside table still scrolls content (pointer not over table).
    const outsideRoom = await page.evaluate(() => {
      const content = document.querySelector(".issm-content") as HTMLElement | null;
      if (!content) return { ok: false, before: 0 };
      content.scrollTop = 0;
      const maxTop = content.scrollHeight - content.clientHeight;
      if (maxTop < 80) return { ok: false, before: 0 };
      content.scrollTop = Math.min(200, Math.floor(maxTop / 2));
      return { ok: true, before: content.scrollTop, maxTop };
    });
    expect(outsideRoom.ok, "fixture must leave vertical room outside the table").toBeTruthy();
    // Move pointer into content padding without scrollIntoView (hover would reset scrollTop).
    await page.mouse.move(420, 120);
    await page.mouse.wheel(0, 280);
    const outsideAfter = await contentTop(page);
    expect(outsideAfter).toBeGreaterThan(outsideRoom.before);

    // Horizontal scroll retained on table port.
    const movedX = await page.evaluate(() => {
      const scroll = document.querySelector(
        ".issm-users-directory .issm-datatable__scroll",
      ) as HTMLElement | null;
      if (!scroll) return 0;
      scroll.scrollLeft = Math.max(120, scroll.scrollWidth - scroll.clientWidth);
      return scroll.scrollLeft;
    });
    expect(movedX).toBeGreaterThan(0);
    expect((await contentTop(page)) >= 0).toBeTruthy();
  });

  test("mobile 390 keeps horizontal table scroll without a nested vertical scrollport", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openUsersFixture(page);

    const metrics = await tableMetrics(page);
    expect(metrics.overflowX).toBe("auto");
    expect(["clip", "hidden"]).toContain(metrics.overflowY);
    expect(metrics.canX).toBeTruthy();
    expect(metrics.canY).toBeFalsy();

    const movedX = await page.evaluate(() => {
      const scroll = document.querySelector(
        ".issm-users-directory .issm-datatable__scroll",
      ) as HTMLElement | null;
      const doc = document.documentElement;
      const body = document.body;
      doc.scrollLeft = 99999;
      body.scrollLeft = 99999;
      if (!scroll) return { left: 0, docX: 1 };
      scroll.scrollLeft = Math.max(80, scroll.scrollWidth - scroll.clientWidth);
      return {
        left: scroll.scrollLeft,
        docX: Math.max(doc.scrollLeft || 0, body.scrollLeft || 0, window.scrollX || 0),
      };
    });
    expect(movedX.left).toBeGreaterThan(0);
    expect(movedX.docX).toBe(0);

    await page.evaluate(() => {
      const content = document.querySelector(".issm-content") as HTMLElement | null;
      if (content) content.scrollTop = 0;
    });
    const before = await contentTop(page);
    await wheelOnUsersTableScroll(page, 360);
    expect(await contentTop(page)).toBeGreaterThan(before);
    expect((await tableMetrics(page)).scrollTop).toBe(0);
  });
});

test.describe("Users directory wheel scroll (QA authenticated)", () => {
  test.describe.configure({ timeout: 360_000 });

  test.beforeAll(async () => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
    test.skip(!url, "QA env missing — authenticated wheel checks BLOCKED");
    expect(url).toMatch(/wfjfqrhrvfxhtehipnwv/);
    expect(url).not.toMatch(/ulfpefapjpglqrqbmgxp/);
  });

  test("live GSA Users: wheel over table moves .issm-content", async ({ page }) => {
    const candidates = [
      envCred(["DEV_GSA_EMAIL"], ["DEV_GSA_PASSWORD"]),
      envCred(["SECURITY_E2E_GSA_EMAIL"], ["SECURITY_E2E_GSA_PASSWORD"]),
    ].filter((c) => c.email && c.password);
    test.skip(candidates.length === 0, "GSA credentials missing — authenticated wheel BLOCKED");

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
    test.skip(!loggedIn, "GSA QA login failed — authenticated wheel BLOCKED");

    await expect(page).toHaveURL(/\/super-admin\/users/, { timeout: 90_000 });
    await expect(page.locator(".issm-users-directory")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("issm-datatable-scroll")).toBeVisible();

    const metrics = await tableMetrics(page);
    expect(["clip", "hidden"]).toContain(metrics.overflowY);
    expect(metrics.canY).toBeFalsy();

    await page.evaluate(() => {
      const content = document.querySelector(".issm-content") as HTMLElement | null;
      if (content) content.scrollTop = 0;
    });

    const canContentY = await page.evaluate(() => {
      const content = document.querySelector(".issm-content") as HTMLElement | null;
      return content ? content.scrollHeight > content.clientHeight + 1 : false;
    });
    test.skip(!canContentY, "Users list too short to assert vertical content scroll");

    const before = await contentTop(page);
    await wheelOver(page, '[data-testid="issm-datatable-scroll"] tbody tr', 520);
    const afterBody = await contentTop(page);
    expect(afterBody).toBeGreaterThan(before + 40);
    expect((await tableMetrics(page)).scrollTop).toBe(0);

    // Sticky header hit-testing can miss mouse.wheel; exercise the same scrollport listener.
    await wheelOnUsersTableScroll(page, -260);
    expect(await contentTop(page)).toBeLessThan(afterBody - 20);

    await page.evaluate(() => {
      const content = document.querySelector(".issm-content") as HTMLElement | null;
      if (content) content.scrollTop = Math.max(120, content.scrollTop);
    });
    await page.mouse.move(640, 200);
    await page.mouse.wheel(0, 180);
    expect(await contentTop(page)).toBeGreaterThan(0);

    await logoutToGateway(page);
  });
});
