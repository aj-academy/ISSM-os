/**
 * Distinguishes access-token lifecycle from end-user session termination.
 * Never treat a refreshable JWT countdown as forced logout.
 */
export const SESSION_UI_PHASES = [
  "OK",
  "ACCESS_TOKEN_EXPIRING",
  "REFRESHING",
  "REFRESH_FAILED",
  "SIGNED_OUT",
  "OFFLINE",
] as const;

export type SessionUiPhase = (typeof SESSION_UI_PHASES)[number];

export function sessionPhaseCopy(phase: SessionUiPhase): {
  title: string;
  body: string;
} {
  switch (phase) {
    case "ACCESS_TOKEN_EXPIRING":
      return {
        title: "Refreshing your secure session",
        body: "Your short-lived access token is about to renew. This is normal and is not a logout. Choose Continue session if the page seems idle.",
      };
    case "REFRESHING":
      return {
        title: "Continuing your session",
        body: "Renewing authentication securely. Stay on this page.",
      };
    case "REFRESH_FAILED":
      return {
        title: "Sign-in required",
        body: "Your session could not be renewed. Sign in again to return to this page. Recoverable server drafts are restored after reauthorization when available.",
      };
    case "SIGNED_OUT":
      return {
        title: "Signed out",
        body: "You signed out on this device. Other devices were not revoked.",
      };
    case "OFFLINE":
      return {
        title: "Network disconnected",
        body: "Writes cannot complete offline. Reconnect, then continue. This is not a logout.",
      };
    default:
      return { title: "", body: "" };
  }
}
