/** Chrome install-prompt policy. Exit is UI-only; it does not touch caches or auth. */

export const INSTALL_DISMISS_STORAGE_KEY = "issm-pwa-install-dismissed-until";
export const INSTALL_DISMISS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

const INSTALLED_DISPLAY_MODES = ["standalone", "fullscreen", "minimal-ui", "window-controls-overlay"];

export type InstallPromptOutcome = "accepted" | "dismissed";

export type InstallPromptEventLike = {
  preventDefault: () => void;
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: InstallPromptOutcome }>;
};

export type InstallUiState = {
  open: boolean;
  holdingPrompt: boolean;
  installed: boolean;
  dismissedUntil: number | null;
};

export type InstallUiAction =
  | { type: "beforeinstallprompt"; standalone: boolean }
  | { type: "not-now" }
  | { type: "native-choice"; outcome: InstallPromptOutcome }
  | { type: "prompt-failed" }
  | { type: "appinstalled" }
  | { type: "hydrate-dismissal"; dismissedUntil: number };

export function initialInstallUiState(): InstallUiState {
  return {
    open: false,
    holdingPrompt: false,
    installed: false,
    dismissedUntil: null,
  };
}

export function isStandaloneDisplay(input: {
  matchesDisplayMode: (mode: string) => boolean;
  navigatorStandalone?: boolean;
}): boolean {
  if (input.navigatorStandalone) return true;
  return INSTALLED_DISPLAY_MODES.some((mode) => input.matchesDisplayMode(mode));
}

export function isInstallDismissed(now: number, dismissedUntil: number | null): boolean {
  return dismissedUntil != null && now < dismissedUntil;
}

export function nextDismissUntil(now: number): number {
  return now + INSTALL_DISMISS_COOLDOWN_MS;
}

export type InstallPromptDecision = "show" | "suppress" | "ignore";

export function decideBeforeInstallPrompt(input: {
  standalone: boolean;
  dismissed: boolean;
  installed: boolean;
  alreadyHoldingPrompt: boolean;
}): InstallPromptDecision {
  if (input.standalone || input.installed) return "ignore";
  if (input.dismissed || input.alreadyHoldingPrompt) return "suppress";
  return "show";
}

export function reduceInstallUi(state: InstallUiState, action: InstallUiAction, now: number): InstallUiState {
  switch (action.type) {
    case "hydrate-dismissal":
      return { ...state, dismissedUntil: action.dismissedUntil };
    case "beforeinstallprompt": {
      const decision = decideBeforeInstallPrompt({
        standalone: action.standalone,
        dismissed: isInstallDismissed(now, state.dismissedUntil),
        installed: state.installed,
        alreadyHoldingPrompt: state.holdingPrompt,
      });
      if (decision !== "show") return state;
      return { ...state, open: true, holdingPrompt: true };
    }
    case "not-now":
      return {
        ...state,
        open: false,
        holdingPrompt: false,
        dismissedUntil: nextDismissUntil(now),
      };
    case "native-choice":
      if (action.outcome === "dismissed") {
        return {
          ...state,
          open: false,
          holdingPrompt: false,
          dismissedUntil: nextDismissUntil(now),
        };
      }
      return { ...state, open: false, holdingPrompt: false };
    case "prompt-failed":
      return { ...state, open: false, holdingPrompt: false };
    case "appinstalled":
      return { ...state, open: false, holdingPrompt: false, installed: true };
    default:
      return state;
  }
}

/**
 * Custom prompt path. preventDefault retains the event for a later user click.
 * A browser that does not provide prompt() is left untouched.
 */
export function receiveBeforeInstallPrompt(input: {
  event: { preventDefault: () => void; prompt?: unknown };
  standalone: boolean;
  state: InstallUiState;
  now: number;
}): { next: InstallUiState; retainEvent: boolean } {
  if (typeof input.event.prompt !== "function") {
    return { next: input.state, retainEvent: false };
  }
  input.event.preventDefault();
  const next = reduceInstallUi(
    input.state,
    { type: "beforeinstallprompt", standalone: input.standalone },
    input.now,
  );
  return {
    next,
    retainEvent: next.holdingPrompt && !input.state.holdingPrompt,
  };
}

/** Must be called from the Install App click. Accepted is not yet installed. */
export async function runInstallPrompt(
  event: Pick<InstallPromptEventLike, "prompt" | "userChoice">,
): Promise<InstallPromptOutcome> {
  await event.prompt();
  const choice = await event.userChoice;
  return choice.outcome === "accepted" ? "accepted" : "dismissed";
}

export function isInstallationConfirmed(appInstalled: boolean): boolean {
  return appInstalled;
}

export function readDismissedUntil(
  storage: { getItem: (key: string) => string | null } | null,
): number | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(INSTALL_DISMISS_STORAGE_KEY);
    if (!raw) return null;
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

export function writeDismissedUntil(
  storage: { setItem: (key: string, value: string) => void } | null,
  dismissedUntil: number | null,
): void {
  if (!storage || dismissedUntil == null) return;
  try {
    storage.setItem(INSTALL_DISMISS_STORAGE_KEY, String(dismissedUntil));
  } catch {
    // Private mode still has the in-memory dismissal on this document.
  }
}

export function isDismissKey(key: string): boolean {
  return key === "Escape";
}

/** Returns the next focus index when Tab must wrap, or null to let the browser move. */
export function cycleDialogFocus(input: {
  key: string;
  shiftKey: boolean;
  activeIndex: number;
  itemCount: number;
}): number | null {
  if (input.key !== "Tab" || input.itemCount <= 0) return null;
  if (input.activeIndex < 0) return input.shiftKey ? input.itemCount - 1 : 0;
  if (input.shiftKey && input.activeIndex === 0) return input.itemCount - 1;
  if (!input.shiftKey && input.activeIndex === input.itemCount - 1) return 0;
  return null;
}
