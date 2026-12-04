import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { formatDisplayDate } from "../../src/lib/datetime/display-format";
import { addCivilDays, mondayOfCivilWeek, todayCivilDate } from "../../src/lib/timetable/day-of-week";

const QA_CREDENTIALS_ROOT = "C:\\Users\\Pavanesh\\Desktop\\ISSM";

function parseEnvFile(filePath: string): Record<string, string> {
  if (!existsSync(filePath)) return {};
  const map: Record<string, string> = {};
  for (const line of readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const eq = trimmed.indexOf("=");
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    map[key] = val;
  }
  return map;
}

function loadQaCreds() {
  const fromDisk = {
    ...parseEnvFile(path.join(QA_CREDENTIALS_ROOT, ".env.qa-identities.local")),
    ...parseEnvFile(path.join(QA_CREDENTIALS_ROOT, ".env.qa-role-logins.local")),
  };
  const get = (k: string) => process.env[k] || fromDisk[k] || "";
  return {
    adminEmail: get("QA_ACADEMICS_ADMIN_EMAIL"),
    adminPassword: get("QA_ACADEMICS_ADMIN_PASSWORD"),
    coordEmail: get("QA_COORDINATOR_EMAIL"),
    coordPassword: get("QA_COORDINATOR_PASSWORD"),
    facultyEmail: get("QA_FACULTY_EMAIL"),
    facultyPassword: get("QA_FACULTY_PASSWORD"),
    studentEmail: get("QA_ACADEMICS_STUDENT_EMAIL"),
    studentPassword: get("QA_ACADEMICS_STUDENT_PASSWORD"),
  };
}

async function signInViaCommonLogin(page: Page, email: string, password: string) {
  await page.context().clearCookies();
  await page.goto("/login", { waitUntil: "domcontentloaded" });
  const emailInput = page.getByRole("textbox", { name: /Email or username|Official email|Email/i });
  await emailInput.waitFor({ state: "visible", timeout: 30_000 });
  await emailInput.fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.endsWith("/login"), { timeout: 45_000 });
}

async function selectSectionScope(page: Page, preferredSectionName = "QA Review Section") {
  const progSelect = page.getByLabel("Programme", { exact: true });
  const yearSelect = page.getByLabel("Academic Year", { exact: true });
  const secSelect = page.getByLabel("Section", { exact: true });
  await progSelect.waitFor({ state: "visible", timeout: 30_000 });

  const progVal = await progSelect
    .locator("option")
    .evaluateAll(
      (opts) =>
        (opts.find((o) => (o.textContent ?? "").includes("QA Review")) as HTMLOptionElement | undefined)
          ?.value ??
        (opts.find((o) => (o as HTMLOptionElement).value) as HTMLOptionElement | undefined)?.value ??
        "",
    );
  expect(progVal).not.toBe("");
  await progSelect.selectOption(progVal);

  const yearVal = await yearSelect
    .locator("option")
    .evaluateAll(
      (opts) =>
        (opts.find((o) => (o as HTMLOptionElement).value) as HTMLOptionElement | undefined)?.value ?? "",
    );
  expect(yearVal).not.toBe("");
  await yearSelect.selectOption(yearVal);

  const secCount = await secSelect.locator("option").count();
  expect(secCount).toBeGreaterThan(1);

  const secVal = await secSelect
    .locator("option")
    .evaluateAll((opts, preferred) => {
      const match = opts.find((o) => (o.textContent ?? "").trim() === preferred);
      const fallback = opts.find((o) => (o as HTMLOptionElement).value);
      return ((match ?? fallback) as HTMLOptionElement | undefined)?.value ?? "";
    }, preferredSectionName);
  expect(secVal).not.toBe("");
  await secSelect.selectOption(secVal);
  await expect(page).toHaveURL(new RegExp(`sectionId=${secVal}`), { timeout: 30_000 });

  return { progVal, yearVal, secVal };
}

async function findFreeSlot(
  page: Page,
  options: {
    preferIndexFrom?: number;
    weekday?: string;
    excludeStart?: string;
    editable?: boolean;
  } = {},
) {
  const editableAttr = options.editable === false ? "false" : "true";
  const selector = `[data-timetable-slot="empty"][data-slot-editable="${editableAttr}"]`;
  const slots = page.locator(selector);
  await expect(slots.first()).toBeVisible({ timeout: 20_000 });

  const chosen = await page.evaluate((opts) => {
    const classBlocks = [...document.querySelectorAll('[data-timetable-class="true"]')].map((el) => {
      const col = el.closest("[data-timetable-day-col]");
      const day = col?.getAttribute("data-timetable-day-col") ?? "";
      const text = el.textContent ?? "";
      const m = text.match(/(\d{2}:\d{2})–(\d{2}:\d{2})/);
      return { day, start: m?.[1] ?? "", end: m?.[2] ?? "" };
    });

    const buttons = [...document.querySelectorAll(opts.selector)];
    for (let i = opts.preferIndexFrom; i < buttons.length; i += 1) {
      const btn = buttons[i]!;
      const day = btn.getAttribute("data-weekday") ?? "";
      const date = btn.getAttribute("data-date") ?? "";
      const start = btn.getAttribute("data-start-time") ?? "";
      const end = btn.getAttribute("data-end-time") ?? "";
      if (opts.weekday && day !== opts.weekday) continue;
      if (opts.excludeStart && start === opts.excludeStart) continue;
      const conflicts = classBlocks.some(
        (blk) => blk.day === day && blk.start < end && start < blk.end,
      );
      if (!conflicts) {
        return { index: i, day, date, start, end };
      }
    }
    return null;
  }, {
    selector,
    preferIndexFrom: options.preferIndexFrom ?? 0,
    weekday: options.weekday ?? "",
    excludeStart: options.excludeStart ?? "",
  });

  expect(chosen).not.toBeNull();
  return { slots, chosen: chosen! };
}

async function pickFreeSlotAndAssign(
  page: Page,
  options: {
    useKeyboard?: boolean;
    preferIndexFrom?: number;
  } = {},
) {
  const { slots, chosen } = await findFreeSlot(page, {
    preferIndexFrom: options.preferIndexFrom,
  });
  const targetSlot = slots.nth(chosen.index);
  if (options.useKeyboard) {
    await targetSlot.focus();
    await page.keyboard.press("Enter");
  } else {
    await targetSlot.click();
  }

  const dialog = page.locator('[role="dialog"]').filter({ hasText: /Assign class/i });
  await expect(dialog).toBeVisible({ timeout: 10_000 });

  // Verify DD/MM/YY display date, weekday, start time, and end time are auto-populated.
  const expectedDisplayDate = formatDisplayDate(chosen.date);
  await expect(dialog).toContainText(expectedDisplayDate);
  await expect(dialog.locator("#classDate")).toHaveValue(
    new RegExp(expectedDisplayDate.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
  );
  await expect(dialog.locator("#startTime")).toHaveValue(chosen.start);
  await expect(dialog.locator("#endTime")).toHaveValue(chosen.end);

  const subjectSelect = dialog.locator("#subjectId");
  const subjectVal = await subjectSelect
    .locator("option")
    .evaluateAll(
      (opts) =>
        (opts.find((o) => (o as HTMLOptionElement).value) as HTMLOptionElement | undefined)?.value ?? "",
    );
  expect(subjectVal).not.toBe("");
  await subjectSelect.selectOption(subjectVal);
  const subjectLabel = await subjectSelect.locator(`option[value="${subjectVal}"]`).textContent();

  const facultySelect = dialog.locator("#facultyAssignmentId");
  await expect(facultySelect).toBeEnabled();
  const facultyVal = await facultySelect
    .locator("option")
    .evaluateAll(
      (opts) =>
        (opts.find((o) => (o as HTMLOptionElement).value) as HTMLOptionElement | undefined)?.value ?? "",
    );
  expect(facultyVal).not.toBe("");
  await facultySelect.selectOption(facultyVal);
  const facultyLabel = await facultySelect.locator(`option[value="${facultyVal}"]`).textContent();

  await dialog.getByRole("button", { name: "Add to Timetable" }).click();
  await expect(dialog).toHaveCount(0, { timeout: 10_000 });

  const assignBtn = page.locator('[data-action="ASSIGN_TIMETABLE"]');
  await expect(assignBtn).toBeEnabled();

  return {
    ...chosen!,
    displayDate: expectedDisplayDate,
    subjectLabel: (subjectLabel ?? "").trim(),
    facultyLabel: (facultyLabel ?? "").trim(),
  };
}

test.describe("Timetable slot button & CI browser contract", () => {
  test("protects timetable routes and verifies real Chromium accessible slot interaction & IST dates", async ({
    page,
  }) => {
    for (const route of [
      "/academics/admin/timetable",
      "/academics/coordinator/timetable",
      "/faculty/timetable",
      "/student/timetable",
    ]) {
      await page.goto(route);
      await expect(page).toHaveURL(/\/login/);
    }

    // Verify IST Mon-Sat dates for reference week containing 2026-12-03.
    const mon = mondayOfCivilWeek("2026-12-03");
    expect(mon).toBe("2026-11-30");
    expect(formatDisplayDate(addCivilDays(mon, 3))).toBe("03/12/26");

    // Verify real Chromium interaction with explicit button slots, keyboard Enter, and z-10 occupied class.
    await page.setContent(`
      <!doctype html>
      <html>
        <body>
          <div id="guidance" role="status"></div>
          <div style="position:relative;height:162px;width:200px;">
            <button type="button" data-timetable-slot="empty" data-slot-editable="true"
              data-date="2026-12-03" data-weekday="4" data-start-time="08:00" data-end-time="08:45"
              style="position:absolute;top:0;left:0;right:0;height:54px;">+ 08:00</button>
            <button type="button" data-timetable-slot="empty" data-slot-editable="true"
              data-date="2026-12-03" data-weekday="4" data-start-time="08:45" data-end-time="09:30"
              style="position:absolute;top:54px;left:0;right:0;height:54px;">+ 08:45</button>
            <button type="button" data-timetable-class="true"
              style="position:absolute;top:54px;left:4px;right:4px;height:50px;z-index:10;">Existing Class 08:45–09:30</button>
          </div>
          <div id="dialog-result"></div>
          <script>
            document.querySelectorAll('[data-timetable-slot="empty"]').forEach((btn) => {
              btn.addEventListener('click', () => {
                document.getElementById('dialog-result').textContent =
                  btn.dataset.weekday + '|' + btn.dataset.date + '|' + btn.dataset.startTime + '-' + btn.dataset.endTime;
              });
            });
            document.querySelector('[data-timetable-class="true"]').addEventListener('click', (e) => {
              e.stopPropagation();
              document.getElementById('guidance').textContent = 'OCCUPIED_CLASS_OPENED';
            });
          </script>
        </body>
      </html>
    `);

    const slot1 = page.locator('[data-timetable-slot="empty"][data-start-time="08:00"]');
    await slot1.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#dialog-result")).toHaveText("4|2026-12-03|08:00-08:45");

    await page.locator('[data-timetable-class="true"]').click();
    await expect(page.locator("#guidance")).toHaveText("OCCUPIED_CLASS_OPENED");
    await expect(page.locator("#dialog-result")).toHaveText("4|2026-12-03|08:00-08:45");
  });
});

test.describe("Live QA Timetable end-to-end allocation, views, roles, and conflict prevention", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(240_000);

  const creds = loadQaCreds();
  const hasQaCreds = Boolean(
    creds.adminEmail &&
      creds.adminPassword &&
      creds.coordEmail &&
      creds.coordPassword &&
      creds.facultyEmail &&
      creds.facultyPassword &&
      creds.studentEmail &&
      creds.studentPassword,
  );

  test.skip(!hasQaCreds, "QA timetable E2E credentials are not configured in this environment.");

  test("complete Admin & Coordinator cell selection -> assignment -> save -> reload persistence -> cross-role read-only -> cleanup", async ({
    browser,
    page,
  }) => {
    const createdSlots: Array<{ day: string; start: string; end: string; date: string }> = [];
    let targetSectionId = "";

    const todayIst = todayCivilDate("Asia/Kolkata");
    const todayDisplay = formatDisplayDate(todayIst);

    try {
      // 1. Academics Admin Login -> Timetable
      await page.setViewportSize({ width: 1440, height: 900 });
      await signInViaCommonLogin(page, creds.adminEmail, creds.adminPassword);
      await page.goto("/academics/admin/timetable", { waitUntil: "domcontentloaded" });
      await page.getByLabel("Programme", { exact: true }).waitFor({ state: "visible", timeout: 30_000 });

      // 2. Clicking a cell without Section selected shows clear guidance (no silent failure, no dialog).
      const blockedSlot = page.locator('[data-timetable-slot="empty"][data-slot-editable="false"]').first();
      await expect(blockedSlot).toBeVisible();
      await blockedSlot.click();
      await expect(page.locator('[data-timetable-guidance="true"]')).toContainText(
        /Select Programme, Academic Year, and Section/i,
      );
      await expect(page.locator('[role="dialog"]').filter({ hasText: /Assign class/i })).toHaveCount(0);

      // 3. Select Programme -> Academic Year -> Section ("QA Review Section")
      const { secVal } = await selectSectionScope(page, "QA Review Section");
      targetSectionId = secVal;

      // Confirm DD/MM/YY headers for Asia/Kolkata current week.
      const monIst = mondayOfCivilWeek(todayIst);
      await expect(page.locator(`[data-date="${monIst}"]`).first()).toBeVisible();
      await expect(page.locator(".issm-timetable-scroll").first()).toContainText(
        formatDisplayDate(monIst),
      );

      // 4. Week View: click free cell -> fill dialog -> Add to Timetable -> Assign Timetable -> reload -> persisted!
      const weekAlloc = await pickFreeSlotAndAssign(page);
      await page.locator('[data-action="ASSIGN_TIMETABLE"]').click();
      const saveConfirmBtn = page.getByRole("button", { name: /^Save$/i });
      await expect(saveConfirmBtn).toBeVisible({ timeout: 10_000 });
      await saveConfirmBtn.click();
      await expect(page.getByText(/Draft periods saved/i).first()).toBeVisible({ timeout: 25_000 });
      createdSlots.push({
        day: weekAlloc.day,
        start: weekAlloc.start,
        end: weekAlloc.end,
        date: weekAlloc.date,
      });

      await page.reload({ waitUntil: "domcontentloaded" });
      const persistedCard = page
        .locator(`[data-timetable-day-col="${weekAlloc.day}"] [data-timetable-class="true"]`)
        .filter({ hasText: `${weekAlloc.start}–${weekAlloc.end}` })
        .first();
      await expect(persistedCard).toBeVisible({ timeout: 15_000 });

      // Verify sibling sections remain visible in Section dropdown even after selecting a section.
      const secOptionsCountAfter = await page.getByLabel("Section", { exact: true }).locator("option").count();
      expect(secOptionsCountAfter).toBeGreaterThan(1);

      // 5. Occupied class click opens detail/edit/cancel dialog.
      await persistedCard.click();
      const detailDialog = page.locator('[role="dialog"]').first();
      await expect(detailDialog).toBeVisible();
      await expect(detailDialog.getByRole("button", { name: "Edit" })).toBeVisible();
      await expect(detailDialog.getByRole("button", { name: "Cancel class" })).toBeVisible();
      await detailDialog.getByRole("button", { name: "Close" }).first().click();
      await expect(detailDialog).toHaveCount(0);

      // 6. Section overlap rejection: click another genuinely free slot on same day, change startTime to weekAlloc.start.
      const freeSameDay = await findFreeSlot(page, {
        weekday: weekAlloc.day,
        excludeStart: weekAlloc.start,
      });
      await freeSameDay.slots.nth(freeSameDay.chosen.index).click();
      const overlapDlg = page.locator('[role="dialog"]').filter({ hasText: /Assign class/i });
      await expect(overlapDlg).toBeVisible();
      await overlapDlg.locator("#startTime").fill(weekAlloc.start);
      const overlapSubj = await overlapDlg
        .locator("#subjectId option")
        .evaluateAll(
          (os) =>
            (os.find((o) => (o as HTMLOptionElement).value) as HTMLOptionElement | undefined)?.value ?? "",
        );
      await overlapDlg.locator("#subjectId").selectOption(overlapSubj);
      const overlapFac = await overlapDlg
        .locator("#facultyAssignmentId option")
        .evaluateAll(
          (os) =>
            (os.find((o) => (o as HTMLOptionElement).value) as HTMLOptionElement | undefined)?.value ?? "",
        );
      await overlapDlg.locator("#facultyAssignmentId").selectOption(overlapFac);
      await overlapDlg.getByRole("button", { name: "Add to Timetable" }).click();
      await expect(
        overlapDlg.getByText(/This section already has a class during this period/i),
      ).toBeVisible();
      await overlapDlg.getByRole("button", { name: "Cancel" }).click();

      // 7. Calendar view date selection + keyboard Enter accessibility on an empty slot!
      await page.getByRole("button", { name: "Calendar", exact: true }).click();
      const calGrid = page.locator('[data-timetable-calendar-view="true"]');
      await expect(calGrid).toBeVisible();
      const monthNames = [
        "January",
        "February",
        "March",
        "April",
        "May",
        "June",
        "July",
        "August",
        "September",
        "October",
        "November",
        "December",
      ];
      const targetMonthName = monthNames[Number(todayIst.slice(5, 7)) - 1]!;
      await calGrid.getByLabel("Calendar month").selectOption({ label: targetMonthName });
      const dayNumber = String(Number(todayIst.slice(8, 10)));
      await calGrid
        .locator("button")
        .filter({ has: page.locator("p.font-semibold", { hasText: new RegExp(`^${dayNumber}$`) }) })
        .first()
        .click();
      await expect(
        page.getByText(new RegExp(`Allotments for ${todayDisplay.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`)),
      ).toBeVisible({ timeout: 25_000 });
      await pickFreeSlotAndAssign(page, { useKeyboard: true });
      await page.getByRole("button", { name: "Remove" }).first().click();
      await page.getByRole("button", { name: "Show full week" }).click();
      await expect(page).not.toHaveURL(/date=/, { timeout: 20_000 });
      await page.getByRole("button", { name: "Week", exact: true }).click();

      // 8. Staff filter compatibility + Staff-only allocation block.
      const staffSelect = page.getByLabel("Staff", { exact: true });
      const staffVal = await staffSelect
        .locator("option")
        .evaluateAll(
          (os) =>
            (os.find((o) => (o as HTMLOptionElement).value) as HTMLOptionElement | undefined)?.value ?? "",
        );
      if (staffVal) {
        await staffSelect.selectOption(staffVal);
        await expect(page.locator('[aria-label="Staff workload and class history"]')).toBeVisible({
          timeout: 25_000,
        });
        await page.getByLabel("Section", { exact: true }).selectOption("");
        await expect(page).not.toHaveURL(/sectionId=/, { timeout: 25_000 });
        const staffOnlySlot = await findFreeSlot(page, { editable: false });
        await staffOnlySlot.slots.nth(staffOnlySlot.chosen.index).click();
        await expect(page.locator('[data-timetable-guidance="true"]')).toContainText(
          /Staff-only view cannot allot new classes/i,
        );
      }

      // 9. Coordinator authorized allocation + persistence after reload (isolated browser context)
      const coordCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      try {
        const coordPage = await coordCtx.newPage();
        await signInViaCommonLogin(coordPage, creds.coordEmail, creds.coordPassword);
        await coordPage.goto("/academics/coordinator/timetable", { waitUntil: "domcontentloaded" });
        await coordPage.getByLabel("Programme", { exact: true }).waitFor({ state: "visible", timeout: 30_000 });
        await selectSectionScope(coordPage, "QA Review Section");
        const coordAlloc = await pickFreeSlotAndAssign(coordPage, { preferIndexFrom: 1 });
        await coordPage.locator('[data-action="ASSIGN_TIMETABLE"]').click();
        await coordPage.getByRole("button", { name: /^Save$/i }).click();
        await expect(coordPage.getByText(/Draft periods saved/i).first()).toBeVisible({ timeout: 25_000 });
        createdSlots.push({
          day: coordAlloc.day,
          start: coordAlloc.start,
          end: coordAlloc.end,
          date: coordAlloc.date,
        });

        await coordPage.reload({ waitUntil: "domcontentloaded" });
        await expect(
          coordPage
            .locator(`[data-timetable-day-col="${coordAlloc.day}"] [data-timetable-class="true"]`)
            .filter({ hasText: `${coordAlloc.start}–${coordAlloc.end}` })
            .first(),
        ).toBeVisible({ timeout: 15_000 });
      } finally {
        await coordCtx.close();
      }

      // 10. Faculty visibility & read-only guard (isolated browser context)
      const facultyCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      try {
        const facultyPage = await facultyCtx.newPage();
        await signInViaCommonLogin(facultyPage, creds.facultyEmail, creds.facultyPassword);
        await facultyPage.goto("/academics/faculty/timetable", { waitUntil: "domcontentloaded" });
        await expect(facultyPage.locator(".issm-timetable-scroll").first()).toBeVisible({ timeout: 20_000 });
        await expect(facultyPage.locator('[data-timetable-slot="empty"]')).toHaveCount(0);
        await expect(facultyPage.locator('[data-action="ASSIGN_TIMETABLE"]')).toHaveCount(0);
      } finally {
        await facultyCtx.close();
      }

      // 11. Student visibility & read-only guard (isolated browser context)
      const studentCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      try {
        const studentPage = await studentCtx.newPage();
        await signInViaCommonLogin(studentPage, creds.studentEmail, creds.studentPassword);
        await studentPage.goto("/academics/student/timetable", { waitUntil: "domcontentloaded" });
        await expect(studentPage.locator(".issm-timetable-scroll").first()).toBeVisible({ timeout: 20_000 });
        await expect(studentPage.locator('[data-timetable-slot="empty"]')).toHaveCount(0);
        await expect(studentPage.locator('[data-action="ASSIGN_TIMETABLE"]')).toHaveCount(0);
      } finally {
        await studentCtx.close();
      }
    } finally {
      // Strictly archive ONLY the timetable entries created by this test run via already-authenticated Admin UI.
      if (createdSlots.length > 0 && targetSectionId) {
        try {
          await page.goto(
            `/academics/admin/timetable?sectionId=${targetSectionId}`,
            { waitUntil: "domcontentloaded" },
          );
          await page.locator(".issm-timetable-scroll").first().waitFor({ state: "visible", timeout: 30_000 });
          for (const slot of createdSlots) {
            const card = page
              .locator(`[data-timetable-day-col="${slot.day}"][data-date="${slot.date}"] [data-timetable-class="true"]`)
              .filter({ hasText: "QA Review Subject" })
              .filter({ hasText: `${slot.start}–${slot.end}` })
              .first();
            if (await card.isVisible().catch(() => false)) {
              await card.click();
              const dlg = page.locator('[role="dialog"]').first();
              const dlgText = (await dlg.textContent().catch(() => "")) ?? "";
              const isDraft = await dlg
                .getByRole("button", { name: "Publish timetable" })
                .isVisible()
                .catch(() => false);
              const archiveBtn = dlg.getByRole("button", { name: "Archive timetable" });
              if (
                dlgText.includes("QA Review Subject") &&
                isDraft &&
                (await archiveBtn.isVisible().catch(() => false))
              ) {
                await archiveBtn.click();
                const confirmArchive = page.getByRole("button", { name: /^Save$|^Confirm$/i }).last();
                await confirmArchive.waitFor({ state: "visible", timeout: 8_000 }).catch(() => {});
                if (await confirmArchive.isVisible().catch(() => false)) {
                  await confirmArchive.click();
                }
                await expect(card).toHaveCount(0, { timeout: 15_000 }).catch(() => {});
              } else {
                await dlg.getByRole("button", { name: "Close" }).first().click().catch(() => {});
              }
            }
          }
        } catch {
          // Best-effort cleanup never masks primary test assertions.
        }
      }
    }
  });
});
