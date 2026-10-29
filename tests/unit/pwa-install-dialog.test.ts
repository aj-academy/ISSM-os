import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  cycleDialogFocus,
  initialInstallUiState,
  INSTALL_DISMISS_COOLDOWN_MS,
  isInstallationConfirmed,
  isStandaloneDisplay,
  readDismissedUntil,
  receiveBeforeInstallPrompt,
  reduceInstallUi,
  runInstallPrompt,
  writeDismissedUntil,
  type InstallUiState,
} from "@/components/pwa/install-prompt";

const NOW = 1_700_000_000_000;

function read(relativePath: string) {
  return readFileSync(path.join(process.cwd(), relativePath), "utf8");
}

function eligibleEvent() {
  return {
    preventDefault: vi.fn(),
    prompt: vi.fn(() => Promise.resolve()),
  };
}

function openFromEligible(state: InstallUiState = initialInstallUiState()) {
  const event = eligibleEvent();
  const received = receiveBeforeInstallPrompt({
    event,
    standalone: false,
    state,
    now: NOW,
  });
  return { event, received };
}

describe("install dialog policy", () => {
  it("shows the dialog when an eligible browser offers installation", () => {
    const { event, received } = openFromEligible();
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(received.retainEvent).toBe(true);
    expect(received.next.open).toBe(true);
    expect(received.next.holdingPrompt).toBe(true);
    expect(received.next.installed).toBe(false);
  });

  it("hides the dialog inside an installed standalone app", () => {
    expect(
      isStandaloneDisplay({
        matchesDisplayMode: (mode) => mode === "standalone",
        navigatorStandalone: false,
      }),
    ).toBe(true);

    const event = eligibleEvent();
    const received = receiveBeforeInstallPrompt({
      event,
      standalone: true,
      state: initialInstallUiState(),
      now: NOW,
    });
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(received.retainEvent).toBe(false);
    expect(received.next.open).toBe(false);

    const installed = reduceInstallUi(initialInstallUiState(), { type: "appinstalled" }, NOW);
    const again = receiveBeforeInstallPrompt({
      event: eligibleEvent(),
      standalone: false,
      state: installed,
      now: NOW,
    });
    expect(again.next.open).toBe(false);
    expect(again.retainEvent).toBe(false);
  });

  it("invokes the retained native prompt from the install action", async () => {
    const prompt = vi.fn(() => Promise.resolve());
    const outcome = await runInstallPrompt({
      prompt,
      userChoice: Promise.resolve({ outcome: "accepted" }),
    });
    expect(prompt).toHaveBeenCalledOnce();
    expect(outcome).toBe("accepted");
    expect(isInstallationConfirmed(false)).toBe(false);

    const closed = reduceInstallUi(
      { ...initialInstallUiState(), open: true, holdingPrompt: true },
      { type: "native-choice", outcome },
      NOW,
    );
    expect(closed.open).toBe(false);
    expect(closed.holdingPrompt).toBe(false);
    expect(closed.installed).toBe(false);
  });

  it("dismisses on Not Now and stays hidden until the cooldown ends", () => {
    const opened = openFromEligible().received.next;
    const dismissed = reduceInstallUi(opened, { type: "not-now" }, NOW);
    expect(dismissed.open).toBe(false);
    expect(dismissed.holdingPrompt).toBe(false);
    expect(dismissed.dismissedUntil).toBe(NOW + INSTALL_DISMISS_COOLDOWN_MS);

    const storage = new Map<string, string>();
    writeDismissedUntil(
      { setItem: (key, value) => storage.set(key, value) },
      dismissed.dismissedUntil,
    );
    expect(readDismissedUntil({ getItem: (key) => storage.get(key) ?? null })).toBe(dismissed.dismissedUntil);

    const duringCooldown = receiveBeforeInstallPrompt({
      event: eligibleEvent(),
      standalone: false,
      state: dismissed,
      now: NOW + 60_000,
    });
    expect(duringCooldown.next.open).toBe(false);
    expect(duringCooldown.retainEvent).toBe(false);

    const afterCooldown = receiveBeforeInstallPrompt({
      event: eligibleEvent(),
      standalone: false,
      state: dismissed,
      now: dismissed.dismissedUntil! + 1,
    });
    expect(afterCooldown.next.open).toBe(true);
  });

  it("keeps a single dialog when another beforeinstallprompt arrives", () => {
    const first = openFromEligible().received;
    const second = receiveBeforeInstallPrompt({
      event: eligibleEvent(),
      standalone: false,
      state: first.next,
      now: NOW,
    });
    expect(second.retainEvent).toBe(false);
    expect(second.next).toBe(first.next);
    expect(second.next.open).toBe(true);
  });

  it("closes the dialog when the browser confirms installation", () => {
    const opened = openFromEligible().received.next;
    const installed = reduceInstallUi(opened, { type: "appinstalled" }, NOW);
    expect(installed.open).toBe(false);
    expect(installed.holdingPrompt).toBe(false);
    expect(installed.installed).toBe(true);
    expect(isInstallationConfirmed(installed.installed)).toBe(true);
  });

  it("leaves unsupported browsers without an install dialog", () => {
    const event = { preventDefault: vi.fn() };
    const received = receiveBeforeInstallPrompt({
      event,
      standalone: false,
      state: initialInstallUiState(),
      now: NOW,
    });
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(received.next.open).toBe(false);
    expect(received.retainEvent).toBe(false);
    expect(
      isStandaloneDisplay({
        matchesDisplayMode: () => false,
        navigatorStandalone: false,
      }),
    ).toBe(false);
  });

  it("traps keyboard focus and treats Escape as dismiss", () => {
    expect(cycleDialogFocus({ key: "Escape", shiftKey: false, activeIndex: 0, itemCount: 3 })).toBeNull();
    expect(cycleDialogFocus({ key: "Tab", shiftKey: false, activeIndex: 2, itemCount: 3 })).toBe(0);
    expect(cycleDialogFocus({ key: "Tab", shiftKey: true, activeIndex: 0, itemCount: 3 })).toBe(2);
    expect(cycleDialogFocus({ key: "Tab", shiftKey: false, activeIndex: -1, itemCount: 3 })).toBe(0);
    expect(cycleDialogFocus({ key: "Tab", shiftKey: false, activeIndex: 1, itemCount: 3 })).toBeNull();

    const dialog = read("src/components/pwa/install-dialog.tsx");
    expect(dialog).toContain('role="dialog"');
    expect(dialog).toContain('aria-modal="true"');
    expect(dialog).toContain('aria-labelledby="issm-install-title"');
    expect(dialog).toContain('aria-describedby="issm-install-description"');
    expect(dialog).toContain("Install ISSM College OS");
    expect(dialog).toContain("Your campus, one tap away.");
    expect(dialog).toContain(
      "Access attendance, academics, admissions and placements directly from your home screen.",
    );
    expect(dialog).toContain("Install App");
    expect(dialog).toContain("Not Now");
    expect(dialog).toContain('aria-label="Close"');
    expect(dialog).toContain("isDismissKey");
    expect(dialog).toContain("cycleDialogFocus");
    expect(dialog).toContain("h-11");
    expect(dialog).toContain("max-w-[24rem]");
    expect(dialog).toContain("IssmLogo");
    expect(dialog.match(/role="dialog"/g)).toHaveLength(1);
  });

  it("keeps the existing service worker, update flow, and offline policy unchanged", () => {
    const dialog = read("src/components/pwa/install-dialog.tsx");
    const prompt = read("src/components/pwa/install-prompt.ts");
    const layout = read("src/app/layout.tsx");
    const worker = read("public/sw.js");
    const update = read("src/components/pwa/update-flow.ts");
    const register = read("src/components/pwa/pwa-register.tsx");

    expect(layout).toContain("<PwaRegister />");
    expect(layout).toContain("<PwaInstallDialog />");
    expect(dialog).toContain("runInstallPrompt(event)");
    expect(dialog.match(/runInstallPrompt\(/g)).toHaveLength(1);
    expect(dialog).not.toContain(".prompt(");
    expect(prompt).toContain("await event.prompt()");
    expect(dialog).not.toMatch(/supabase|caches\.open|clearPwaCaches|from ["']@\/server\/|attendance\.ts/);
    expect(worker).not.toContain("beforeinstallprompt");
    expect(worker).not.toContain("Install ISSM College OS");
    expect(update).toContain("shouldShowUpdateReady");
    expect(update).not.toContain("beforeinstallprompt");
    expect(register).toContain("Update ready");
    expect(register).not.toContain("beforeinstallprompt");
  });
});
