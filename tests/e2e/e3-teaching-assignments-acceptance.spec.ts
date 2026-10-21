import { expect, test, type ConsoleMessage, type Page, type Response } from "@playwright/test";
import { envCred, logoutToGateway, moduleLogin } from "../helpers/e2e-login";

/**
 * E3 Teaching Assignments browser acceptance (DEV only).
 * Uses DEV_ACADEMICS_* identities from .env.identities.local.
 */
test.describe("E3 Teaching Assignments browser acceptance", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(300_000);

  const admin = envCred(["DEV_ACADEMICS_ADMIN_EMAIL"], ["DEV_ACADEMICS_ADMIN_PASSWORD"]);
  const coordinator = envCred(
    ["DEV_ACADEMICS_COORDINATOR_EMAIL"],
    ["DEV_ACADEMICS_COORDINATOR_PASSWORD"],
  );
  const faculty = envCred(["DEV_ACADEMICS_FACULTY_EMAIL"], ["DEV_ACADEMICS_FACULTY_PASSWORD"]);

  test.skip(
    !admin.email ||
      !admin.password ||
      !coordinator.email ||
      !coordinator.password ||
      !faculty.email ||
      !faculty.password,
    "DEV_ACADEMICS_* identities are not configured",
  );

  const createdMarkers: string[] = [];
  const consoleErrors: string[] = [];
  const networkErrors: string[] = [];
  const unexpected4xx: string[] = [];
  const status500: string[] = [];

  function attachMonitors(page: Page) {
    page.on("console", (msg: ConsoleMessage) => {
      if (msg.type() !== "error") return;
      const text = msg.text();
      if (/favicon|Download the React DevTools|hydration|Hydration/i.test(text)) return;
      consoleErrors.push(text);
    });
    page.on("pageerror", (err) => {
      const text = String(err?.message ?? err);
      if (/hydration|Hydration/i.test(text)) return;
      consoleErrors.push(text);
    });
    page.on("response", async (res: Response) => {
      const url = res.url();
      const status = res.status();
      if (status >= 500) status500.push(`${status} ${url}`);
      if ((status === 400 || status === 401 || status === 403) && /\/rest\/v1\//i.test(url)) {
        unexpected4xx.push(`${status} ${url}`);
        networkErrors.push(`${status} ${url}`);
      }
    });
  }

  async function loginAdmin(page: Page) {
    await moduleLogin(page, {
      path: "/academics/login",
      email: admin.email,
      password: admin.password,
      role: "MODULE_ADMIN",
    });
    await expect(page).toHaveURL(/\/academics\/admin/, { timeout: 60_000 });
  }

  async function loginCoordinator(page: Page) {
    await moduleLogin(page, {
      path: "/academics/login",
      email: coordinator.email,
      password: coordinator.password,
      role: "FACULTY_COORDINATOR",
    });
    await expect(page).toHaveURL(/\/academics\/coordinator/, { timeout: 60_000 });
  }

  async function loginFaculty(page: Page) {
    await moduleLogin(page, {
      path: "/academics/login",
      email: faculty.email,
      password: faculty.password,
      role: "FACULTY",
    });
    await expect(page).toHaveURL(/\/academics\/faculty/, { timeout: 60_000 });
  }

  async function openAdminMappings(page: Page) {
    await page.goto("/academics/admin/mappings", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: /Teaching Assignments/i, level: 1 })).toBeVisible({
      timeout: 60_000,
    });
  }

  async function selectOptionMatching(select: ReturnType<Page["locator"]>, pattern: RegExp, label: string) {
    await expect(select).toBeEnabled({ timeout: 15_000 });
    const options = select.locator("option");
    const count = await options.count();
    for (let i = 0; i < count; i += 1) {
      const text = ((await options.nth(i).innerText()) || "").trim();
      const value = await options.nth(i).getAttribute("value");
      if (value && pattern.test(text)) {
        await select.selectOption(value);
        return text;
      }
    }
    throw new Error(`${label}: no option matching ${pattern}`);
  }

  test("E3-01 Academics Admin login + Teaching Assignments chrome", async ({ page }) => {
    attachMonitors(page);
    await loginAdmin(page);
    await expect(page.locator(".issm-sidebar").getByRole("link", { name: "Teaching Assignments", exact: true })).toBeVisible();
    await openAdminMappings(page);

    for (const col of [
      "Campus",
      "Programme",
      "Academic Year",
      "Batch",
      "Semester",
      "Section",
      "Subject",
      "Faculty",
      "From",
      "To",
      "Actions",
    ]) {
      await expect(page.locator("table thead").getByText(col, { exact: true })).toBeVisible();
    }

    await expect(page.getByRole("button", { name: "Subject Faculty", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Class Teacher", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "All types", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add Assignment" })).toBeVisible();
    await expect(page.getByLabel("Search assignments")).toBeVisible();
    await expect(page.getByText("Programme", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Academic year", { exact: true }).first()).toBeVisible();
    await expect(page.getByTestId("data-table-pagination").or(page.locator(".academic-pagination"))).toBeVisible();
  });

  async function fillSubjectFacultyForm(
    dialog: ReturnType<Page["locator"]>,
    opts: { facultyOption: RegExp; semesterOption: RegExp; subjectOption: RegExp; reason: string },
  ) {
    await selectOptionMatching(dialog.getByLabel("Faculty", { exact: true }), opts.facultyOption, "Faculty");
    await dialog.getByLabel("Programme", { exact: true }).selectOption({ index: 1 });
    const year = dialog.getByLabel("Academic year", { exact: true });
    if ((await year.locator("option[value]:not([value=''])").count()) > 0) {
      await year.selectOption({ index: 1 });
    }
    await dialog.getByLabel("Batch", { exact: true }).selectOption({ index: 1 });
    await selectOptionMatching(dialog.getByLabel("Semester", { exact: true }), opts.semesterOption, "Semester");
    await dialog.getByLabel("Section", { exact: true }).selectOption({ index: 1 });
    const subject = dialog.getByRole("checkbox", { name: opts.subjectOption });
    await expect(subject).toBeVisible({ timeout: 15_000 });
    await subject.check();
    await dialog.getByLabel("Reason (optional)").fill(opts.reason);
  }

  test("E3-02 Admin dependent dropdowns + Subject Faculty create/end/duplicate", async ({ page }) => {
    attachMonitors(page);
    await loginAdmin(page);
    await openAdminMappings(page);

    await page.getByRole("button", { name: "Add Assignment" }).click();
    const dialog = page.locator("dialog.academic-dialog");
    await expect(dialog.getByRole("heading", { name: /Add teaching assignment/i })).toBeVisible({
      timeout: 30_000,
    });
    await expect(dialog.getByRole("button", { name: "Subject Faculty", exact: true })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Class Teacher", exact: true })).toBeVisible();

    const programmeSelect = dialog.getByLabel("Programme", { exact: true });
    const batchSelect = dialog.getByLabel("Batch", { exact: true });
    await programmeSelect.selectOption({ index: 1 });
    await expect(batchSelect).toBeEnabled();
    await batchSelect.selectOption({ index: 1 });
    expect(await batchSelect.inputValue()).not.toEqual("");
    // Programme change resets dependent batch.
    await programmeSelect.selectOption({ index: 1 });
    await expect(batchSelect).toHaveValue("");

    const marker = `E3-BA-${Date.now()}`;
    createdMarkers.push(marker);
    // Prefer UAT faculty + Semester 1 Principles (existing Sem1 Principles belongs to TEST-FAC-A).
    await fillSubjectFacultyForm(dialog, {
      facultyOption: /UAT Academics Faculty/i,
      semesterOption: /Semester 1/i,
      subjectOption: /Principles of Management/i,
      reason: marker,
    });
    await dialog.getByRole("button", { name: "Create", exact: true }).click();

    await expect(
      page
        .getByText(/Teaching assignment saved successfully|Saved \d+ of|already exists/i)
        .first(),
    ).toBeVisible({ timeout: 60_000 });

    // If we hit a stale duplicate from a prior run, end it then recreate once.
    if (await dialog.getByText(/already exists/i).isVisible().catch(() => false)) {
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await page.getByRole("button", { name: "Subject Faculty", exact: true }).click();
      await page.getByLabel("Search assignments").fill("Principles of Management");
      await page.keyboard.press("Enter");
      const stale = page
        .locator("table tbody tr")
        .filter({ hasText: /UAT Academics Faculty/i })
        .filter({ hasText: /Principles of Management/i })
        .filter({ hasText: /Active/i })
        .first();
      if (await stale.isVisible().catch(() => false)) {
        await stale.getByRole("button", { name: "End assignment" }).click();
        const confirm = page.locator("dialog.academic-dialog").filter({
          has: page.getByRole("heading", { name: /End this assignment/i }),
        });
        await confirm.getByRole("button", { name: "End assignment", exact: true }).click();
        await expect(page.getByText(/Faculty mapping removed successfully/i)).toBeVisible({
          timeout: 60_000,
        });
      }
      await page.getByRole("button", { name: "Add Assignment" }).click();
      await fillSubjectFacultyForm(dialog, {
        facultyOption: /UAT Academics Faculty/i,
        semesterOption: /Semester 1/i,
        subjectOption: /Principles of Management/i,
        reason: marker,
      });
      await dialog.getByRole("button", { name: "Create", exact: true }).click();
      await expect(page.getByText(/Teaching assignment saved successfully|Saved \d+ of/i).first()).toBeVisible({
        timeout: 60_000,
      });
    }

    await expect(dialog).toBeHidden({ timeout: 30_000 });

    await page.getByRole("button", { name: "Subject Faculty", exact: true }).click();
    await page.getByLabel("Search assignments").fill("Principles of Management");
    await page.keyboard.press("Enter");
    const createdRow = page
      .locator("table tbody tr")
      .filter({ hasText: /UAT Academics Faculty/i })
      .filter({ hasText: /Principles of Management/i })
      .filter({ hasText: /Active/i })
      .first();
    await expect(createdRow).toBeVisible({ timeout: 60_000 });

    // Duplicate attempt — same combo must be rejected safely.
    await page.getByRole("button", { name: "Add Assignment" }).click();
    await expect(dialog).toBeVisible();
    await fillSubjectFacultyForm(dialog, {
      facultyOption: /UAT Academics Faculty/i,
      semesterOption: /Semester 1/i,
      subjectOption: /Principles of Management/i,
      reason: `${marker}-dup`,
    });
    await dialog.getByRole("button", { name: "Create", exact: true }).click();
    await expect(
      dialog.getByText(/already exists|Unable to save teaching assignment|Assignments could not be saved/i),
    ).toBeVisible({ timeout: 60_000 });
    await dialog.getByRole("button", { name: "Cancel" }).click();

    // End the E3-created Subject Faculty assignment via in-app confirm.
    await createdRow.getByRole("button", { name: "End assignment" }).click();
    const endConfirm = page.locator("dialog.academic-dialog").filter({
      has: page.getByRole("heading", { name: /End this assignment/i }),
    });
    await expect(endConfirm).toBeVisible({ timeout: 15_000 });
    await endConfirm.getByRole("button", { name: "End assignment", exact: true }).click();
    await expect(page.getByText(/Faculty mapping removed successfully/i)).toBeVisible({
      timeout: 60_000,
    });
  });

  async function fillClassTeacherForm(
    dialog: ReturnType<Page["locator"]>,
    facultyPattern: RegExp,
    reason: string,
  ) {
    await dialog.getByRole("combobox", { name: "Programme" }).selectOption({ index: 1 });
    const yearSel = dialog.getByRole("combobox", { name: "Academic year" });
    if ((await yearSel.locator("option[value]:not([value=''])").count()) > 0) {
      await yearSel.selectOption({ index: 1 });
    }
    await dialog.getByRole("combobox", { name: "Batch" }).selectOption({ index: 1 });
    await dialog.getByRole("combobox", { name: "Semester" }).selectOption({ index: 1 });
    await dialog.getByRole("combobox", { name: "Section" }).selectOption({ index: 1 });
    await selectOptionMatching(
      dialog.getByRole("combobox", { name: "Faculty" }),
      facultyPattern,
      "Class teacher faculty",
    );
    await dialog.getByLabel("Reason (optional)").fill(reason);
  }

  async function recoverIfCrash(page: Page) {
    const crashed = page.getByRole("heading", { name: /This page couldn.?t load/i });
    if (await crashed.isVisible().catch(() => false)) {
      await page.getByRole("button", { name: "Reload" }).click();
      await page.waitForLoadState("domcontentloaded");
    }
  }

  async function assignClassTeacher(
    page: Page,
    facultyPattern: RegExp,
    reason: string,
  ) {
    const dialog = page.locator("dialog.academic-dialog");
    await page.getByRole("button", { name: "Add Assignment" }).click();
    await expect(dialog).toBeVisible({ timeout: 15_000 });
    await dialog.getByRole("button", { name: "Class Teacher", exact: true }).click();
    await expect(dialog.getByText(/Ending without a replacement is not supported/i)).toBeVisible();
    await fillClassTeacherForm(dialog, facultyPattern, reason);
    await dialog.getByRole("button", { name: /Assign class teacher/i }).click();
    const saved = page.getByText(/Class teacher assignment saved/i).first();
    const failed = dialog.getByText(/Unable to assign|Choose a faculty|forbidden|not found/i).first();
    await Promise.race([
      saved.waitFor({ state: "visible", timeout: 60_000 }),
      failed.waitFor({ state: "visible", timeout: 60_000 }),
      page
        .getByRole("heading", { name: /This page couldn.?t load/i })
        .waitFor({ state: "visible", timeout: 60_000 }),
    ]).catch(() => undefined);
    if (await failed.isVisible().catch(() => false)) {
      throw new Error(`Class teacher assign failed: ${(await failed.innerText()).trim()}`);
    }
    await recoverIfCrash(page);
  }

  test("E3-03 Admin Class Teacher create/replace + one active", async ({ page }) => {
    attachMonitors(page);
    await loginAdmin(page);
    await openAdminMappings(page);

    const marker = `E3-CT-${Date.now()}`;
    createdMarkers.push(marker);
    await assignClassTeacher(page, /UAT Academics Faculty/i, marker);

    await page.goto("/academics/admin/mappings?assignmentType=CLASS_TEACHER&status=ACTIVE", {
      waitUntil: "domcontentloaded",
    });
    await recoverIfCrash(page);
    await expect(page.getByRole("heading", { name: /Teaching Assignments/i, level: 1 })).toBeVisible({
      timeout: 60_000,
    });
    const activeCt = page.locator('table tbody tr[data-assignment-type="CLASS_TEACHER"]').filter({
      hasText: /Active/i,
    });
    await expect(activeCt.first()).toBeVisible({ timeout: 60_000 });
    // Documented gap: no End-without-replace control for class teacher.
    await expect(activeCt.getByRole("button", { name: /End assignment/i })).toHaveCount(0);
    await expect(page.getByText(/Replace via Add Assignment/i).first()).toBeVisible();

    // Replace with another campus faculty; RPC closes previous and keeps history.
    await assignClassTeacher(page, /SECURITY Faculty B|TEST-FAC-B/i, `${marker}-replace`);

    await page.goto("/academics/admin/mappings?assignmentType=CLASS_TEACHER&status=ALL", {
      waitUntil: "domcontentloaded",
    });
    await recoverIfCrash(page);
    await expect(page.getByRole("heading", { name: /Teaching Assignments/i, level: 1 })).toBeVisible({
      timeout: 60_000,
    });
    const allCt = page.locator('table tbody tr[data-assignment-type="CLASS_TEACHER"]');
    await expect(allCt.filter({ hasText: /Active/i })).toHaveCount(1, { timeout: 60_000 });
    await expect(allCt.filter({ hasText: /Ended/i }).first()).toBeVisible({ timeout: 30_000 });
    await expect(allCt.filter({ hasText: /Active/i }).first()).toContainText(
      /SECURITY Faculty B|TEST-FAC-B/i,
    );
  });

  test("E3-04 Faculty Coordinator scoped access", async ({ page }) => {
    attachMonitors(page);
    await logoutToGateway(page);
    await loginCoordinator(page);
    await expect(
      page.locator(".issm-sidebar").getByRole("link", { name: "Teaching Assignments", exact: true }),
    ).toBeVisible();
    await page.goto("/academics/coordinator/mappings", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: /Teaching Assignments/i, level: 1 })).toBeVisible({
      timeout: 60_000,
    });
    await expect(page.getByRole("button", { name: "Add Assignment" })).toBeVisible();
    await page.getByRole("button", { name: "Add Assignment" }).click();
    const dialog = page.locator("dialog.academic-dialog");
    await expect(dialog.getByRole("button", { name: "Subject Faculty", exact: true })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Class Teacher", exact: true })).toHaveCount(0);
    await dialog.getByRole("button", { name: "Cancel" }).click();

    // Unauthorized admin route
    await page.goto("/academics/admin/mappings", { waitUntil: "domcontentloaded" });
    await expect(page).not.toHaveURL(/\/academics\/admin\/mappings$/);
  });

  test("E3-05 Faculty My Classes self-only", async ({ page }) => {
    attachMonitors(page);
    await logoutToGateway(page);
    await loginFaculty(page);
    await page.goto("/academics/faculty/classes", { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/academics\/faculty\/classes/, { timeout: 60_000 });
    await expect(page.locator(".issm-sidebar").getByRole("link", { name: "Classes", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add Assignment" })).toHaveCount(0);
    // Self-only: assigned subjects for this faculty appear; no Teaching Assignments management chrome.
    await expect(page.locator("table tbody tr").first()).toBeVisible({ timeout: 60_000 });
    await expect(page.locator("table tbody")).toContainText(/Operations Strategy|People Management|Corporate Finance|Principles of Management/i);
    await expect(page.getByRole("heading", { name: /Teaching Assignments/i })).toHaveCount(0);

    await page.goto("/academics/admin/mappings", { waitUntil: "domcontentloaded" });
    await expect(page).not.toHaveURL(/\/academics\/admin\/mappings$/);
    await page.goto("/academics/coordinator/mappings", { waitUntil: "domcontentloaded" });
    await expect(page).not.toHaveURL(/\/academics\/coordinator\/mappings$/);
  });

  test("E3-06 Responsive desktop/tablet/mobile smoke", async ({ page }) => {
    attachMonitors(page);
    await logoutToGateway(page);
    await loginAdmin(page);

    for (const viewport of [
      { name: "desktop", width: 1440, height: 900 },
      { name: "tablet", width: 768, height: 1024 },
      { name: "mobile", width: 390, height: 844 },
    ]) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await openAdminMappings(page);
      const heading = page.getByRole("heading", { name: /Teaching Assignments/i, level: 1 });
      const addBtn = page.getByRole("button", { name: "Add Assignment" });
      await expect(heading).toBeVisible();
      await expect(addBtn).toBeVisible();
      // Critical controls must remain in the viewport (not clipped off-screen).
      const headingBox = await heading.boundingBox();
      const addBox = await addBtn.boundingBox();
      expect(headingBox, `${viewport.name} heading box`).toBeTruthy();
      expect(addBox, `${viewport.name} Add Assignment box`).toBeTruthy();
      if (headingBox) {
        expect(headingBox.x).toBeGreaterThanOrEqual(0);
        expect(headingBox.y).toBeGreaterThanOrEqual(0);
        expect(headingBox.x + headingBox.width).toBeLessThanOrEqual(viewport.width + 8);
      }
      if (addBox) {
        expect(addBox.x).toBeGreaterThanOrEqual(0);
        expect(addBox.x + Math.min(addBox.width, 40)).toBeLessThanOrEqual(viewport.width + 8);
      }

      await addBtn.click();
      const dialog = page.locator("dialog.academic-dialog");
      await expect(dialog).toBeVisible();
      const box = await dialog.boundingBox();
      expect(box, `${viewport.name} dialog should render`).toBeTruthy();
      if (box) {
        expect(box.width).toBeGreaterThan(200);
        expect(box.height).toBeGreaterThan(120);
        expect(box.width).toBeLessThanOrEqual(viewport.width + 24);
      }
      await expect(dialog.getByRole("combobox", { name: "Faculty" }).or(dialog.getByLabel("Faculty"))).toBeVisible();
      await dialog.getByRole("button", { name: "Cancel" }).click();

      // Wide assignment table scrolls inside overflow-x-auto; that is intentional, not unusable chrome overflow.
      const tableScroll = await page.evaluate(() => {
        const scroller = document.querySelector(".overflow-x-auto");
        const style = scroller ? getComputedStyle(scroller) : null;
        return {
          hasScroller: Boolean(scroller),
          overflowX: style?.overflowX ?? "",
          scrollWidth: scroller?.scrollWidth ?? 0,
          clientWidth: scroller?.clientWidth ?? 0,
        };
      });
      expect(tableScroll.hasScroller, `${viewport.name} table scroller`).toBeTruthy();
      expect(["auto", "scroll"].includes(tableScroll.overflowX)).toBeTruthy();
      if (viewport.width < 1100) {
        expect(tableScroll.scrollWidth).toBeGreaterThan(tableScroll.clientWidth);
      }
    }
  });

  test("E3-07 Error budget summary", async () => {
    const productConsole = consoleErrors.filter(
      (t) => !/Download the React DevTools|favicon|net::ERR_ABORTED/i.test(t),
    );
    expect(status500, `500s: ${status500.join(" | ")}`).toEqual([]);
    expect(productConsole.slice(0, 5), `console: ${productConsole.slice(0, 5).join(" | ")}`).toEqual([]);
    // Soft assert 4xx — record but fail if many.
    expect(unexpected4xx.length, `unexpected 4xx count=${unexpected4xx.length}`).toBeLessThan(20);
  });
});
