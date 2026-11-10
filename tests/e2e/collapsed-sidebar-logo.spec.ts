import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Auth-free layout fixture: proves collapsed sidebars keep the institutional
 * crest visible and centered without expanding the page horizontally.
 */
const DESKTOP_VIEWPORTS = [
  { name: "1920x1080", width: 1920, height: 1080 },
  { name: "1366x768", width: 1366, height: 768 },
  { name: "1280x720", width: 1280, height: 720 },
] as const;

const MOBILE_VIEWPORTS = [
  { name: "768x1024", width: 768, height: 1024 },
  { name: "390x844", width: 390, height: 844 },
] as const;

const SHELLS = ["admissions", "academics", "placements"] as const;

function fixtureHtml(css: string, shell: (typeof SHELLS)[number], collapsed: boolean, navOpen: boolean) {
  const shellClass =
    shell === "admissions"
      ? "issm-shell issm-shell-admissions"
      : shell === "academics"
        ? "issm-shell issm-shell-academics"
        : "issm-shell issm-shell-placements";

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>${css}</style>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, sans-serif; }
  .issm-sidebar { background: #fff; }
  .issm-nav-btn { display: flex; align-items: center; justify-content: center; }
  .issm-nav-ico { width: 16px; height: 16px; background: #283068; border-radius: 2px; }
</style>
</head>
<body>
  <div class="${shellClass}" data-sidebar-collapsed="${collapsed ? "true" : "false"}" data-nav-open="${navOpen ? "true" : "false"}">
    <aside class="issm-sidebar">
      <div class="issm-brand issm-brand-logo-only" data-issm-brand="institution">
        <div class="issm-brand-main min-w-0">
          <span class="issm-brand-logo-frame">
            <img
              class="issm-brand-logo"
              src="/issm-logo.png"
              alt="ISSM Business School logo"
              width="148"
              height="93"
            />
          </span>
        </div>
      </div>
      <div class="min-h-0">
        <a class="issm-nav-btn issm-nav-btn-active" href="#dashboard"><span class="issm-nav-ico"></span><span class="sr-only">Dashboard</span></a>
        <a class="issm-nav-btn" href="#users"><span class="issm-nav-ico"></span><span class="sr-only">Users</span></a>
      </div>
    </aside>
    <div class="issm-main">
      <div class="issm-content">
        <h1>Collapsed logo fixture</h1>
        <div class="issm-datatable">
          <div class="issm-datatable__scroll">
            <table class="issm-datatable__table" style="min-width:1400px">
              <thead><tr><th>A</th><th>B</th><th>C</th><th>D</th><th>E</th></tr></thead>
              <tbody><tr><td>1</td><td>2</td><td>3</td><td>4</td><td>5</td></tr></tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

async function openFixture(
  page: import("@playwright/test").Page,
  shell: (typeof SHELLS)[number],
  collapsed: boolean,
  navOpen: boolean,
) {
  const css = readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8");
  await page.setContent(fixtureHtml(css, shell, collapsed, navOpen), {
    waitUntil: "domcontentloaded",
  });
}

test.describe("collapsed sidebar institution logo (auth-free)", () => {
  for (const vp of DESKTOP_VIEWPORTS) {
    for (const shell of SHELLS) {
      test(`${shell} collapsed logo proportional @ ${vp.name}`, async ({ page }) => {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await openFixture(page, shell, true, false);

        const metrics = await page.evaluate(() => {
          const frame = document.querySelector(".issm-brand-logo-frame") as HTMLElement | null;
          const logo = document.querySelector(".issm-brand-logo") as HTMLImageElement | null;
          const brand = document.querySelector(".issm-brand") as HTMLElement | null;
          const nav = document.querySelector(".issm-nav-btn") as HTMLElement | null;
          const frameRect = frame?.getBoundingClientRect();
          const logoRect = logo?.getBoundingClientRect();
          const brandRect = brand?.getBoundingClientRect();
          const navRect = nav?.getBoundingClientRect();
          const logoStyle = logo ? getComputedStyle(logo) : null;
          return {
            frameWidth: frameRect ? Math.round(frameRect.width) : 0,
            logoWidth: logoRect ? Math.round(logoRect.width) : 0,
            logoHeight: logoRect ? Math.round(logoRect.height) : 0,
            objectFit: logoStyle?.objectFit ?? "",
            logoObjectPosition: logoStyle?.objectPosition ?? "",
            brandCentered:
              Boolean(brandRect && frameRect) &&
              Math.abs(brandRect!.left + brandRect!.width / 2 - (frameRect!.left + frameRect!.width / 2)) < 8,
            gapBelowLogo:
              brandRect && navRect ? Math.round(navRect.top - brandRect.bottom) : -1,
            pageOverflowX:
              document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
            alt: logo?.getAttribute("alt") ?? "",
          };
        });

        expect(metrics.frameWidth).toBeGreaterThanOrEqual(48);
        expect(metrics.frameWidth).toBeLessThanOrEqual(56);
        expect(metrics.logoWidth).toBeGreaterThanOrEqual(48);
        expect(metrics.logoWidth).toBeLessThanOrEqual(56);
        // Official lockup aspect ~800x500 → height ≈ width * 0.625
        expect(metrics.logoHeight).toBeGreaterThanOrEqual(28);
        expect(metrics.objectFit).toBe("contain");
        expect(
          metrics.logoObjectPosition.includes("center") ||
            metrics.logoObjectPosition === "50% 50%",
        ).toBe(true);
        expect(metrics.brandCentered).toBe(true);
        expect(metrics.gapBelowLogo).toBeGreaterThanOrEqual(0);
        expect(metrics.pageOverflowX).toBe(false);
        expect(metrics.alt).toContain("ISSM Business School");
      });
    }
  }

  for (const vp of MOBILE_VIEWPORTS) {
    test(`mobile drawer restores full lockup @ ${vp.name}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await openFixture(page, "academics", true, true);

      const metrics = await page.evaluate(() => {
        const frame = document.querySelector(".issm-brand-logo-frame") as HTMLElement | null;
        const logo = document.querySelector(".issm-brand-logo") as HTMLImageElement | null;
        const frameRect = frame?.getBoundingClientRect();
        const logoRect = logo?.getBoundingClientRect();
        return {
          frameWidth: frameRect ? Math.round(frameRect.width) : 0,
          logoWidth: logoRect ? Math.round(logoRect.width) : 0,
        };
      });

      expect(metrics.frameWidth).toBeGreaterThan(80);
      expect(metrics.logoWidth).toBeGreaterThan(80);
    });
  }

  test("expanded desktop lockup stays wide", async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await openFixture(page, "admissions", false, false);

    const width = await page.evaluate(() => {
      const logo = document.querySelector(".issm-brand-logo") as HTMLElement | null;
      return logo ? Math.round(logo.getBoundingClientRect().width) : 0;
    });
    expect(width).toBeGreaterThan(100);
  });
});
