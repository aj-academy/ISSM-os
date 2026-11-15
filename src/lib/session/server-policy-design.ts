/**
 * Approved design for future SERVER-ENFORCED session policy.
 * Not active until activity tracking migration + institutional sign-off.
 *
 * Security rules:
 * - Browser timers display policy only; they never authorize.
 * - Idle / absolute expiry must be enforced in server actions / proxy using
 *   last_seen_at (or equivalent) checked against role policy.
 * - Local logout remains default; global revoke is admin-only.
 * - RLS and requireActiveUser remain authoritative after every refresh.
 */

import {
  SESSION_ROLE_POLICIES,
  isIdlePolicyEnforced,
  type SessionRolePolicy,
} from "@/lib/session/policy";

export type ServerSessionEnforcementPlan = {
  enforced: boolean;
  requiresMigration: string;
  activitySource: string;
  checkPoints: string[];
  policies: SessionRolePolicy[];
  tradeOffs: string[];
};

export function getServerSessionEnforcementPlan(): ServerSessionEnforcementPlan {
  return {
    enforced: isIdlePolicyEnforced(),
    requiresMigration:
      "platform_session_activity (user_id, institution_id, last_seen_at, device_class) — not created in Batch-2",
    activitySource: "proxy + authenticated server actions heartbeat (throttled)",
    checkPoints: [
      "src/proxy.ts refreshSession path",
      "requireActiveUser / requireAuthenticatedUser",
      "sensitive mutations (data-protection, payments, marks finalize)",
    ],
    policies: Object.values(SESSION_ROLE_POLICIES),
    tradeOffs: [
      "GSA/admin: shorter idle (30–45m) vs counsellor/coordinator continuous desk work (60m)",
      "Shared faculty/student devices: shorter idle than dedicated staff laptops",
      "Vendor/external: shortest idle + absolute window",
      "Absolute ~8h staff shift cap with reauthentication — not infinite refresh",
      "Step-up reauth for GSA data-protection / DR remains separate from idle policy",
    ],
  };
}
