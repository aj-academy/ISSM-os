import type { AdmissionIntegrationPublic } from "@/server/services/admissions/integrations";
import {
  type IntegrationHubCardStatus,
  type IntegrationHubProviderDefinition,
  INTEGRATION_HUB_CARD_STATUS_LABELS,
} from "@/lib/admissions/integration-hub-catalog";

export type HubConnectionSummary = {
  status: IntegrationHubCardStatus;
  label: string;
  lastActivityAt: string | null;
  connectionCount: number;
  primaryIntegrationId: string | null;
  receivedCount: number;
  createdCount: number;
  matchedExistingCount: number;
  needsReviewHint: boolean;
};

function latestIso(values: Array<string | null | undefined>): string | null {
  let best: string | null = null;
  let bestMs = -1;
  for (const value of values) {
    if (!value) continue;
    const ms = Date.parse(value);
    if (Number.isNaN(ms)) continue;
    if (ms > bestMs) {
      bestMs = ms;
      best = value;
    }
  }
  return best;
}

export function deriveHubCardStatus(
  def: IntegrationHubProviderDefinition,
  connections: AdmissionIntegrationPublic[],
): HubConnectionSummary {
  if (def.comingSoon) {
    return {
      status: "COMING_SOON",
      label: INTEGRATION_HUB_CARD_STATUS_LABELS.COMING_SOON,
      lastActivityAt: null,
      connectionCount: 0,
      primaryIntegrationId: null,
      receivedCount: 0,
      createdCount: 0,
      matchedExistingCount: 0,
      needsReviewHint: false,
    };
  }

  const rows = connections.filter(
    (row) => def.dbProvider != null && row.provider === def.dbProvider,
  );

  if (def.providerContractRequired) {
    const receivedCount = rows.reduce((sum, row) => sum + (row.received_count ?? 0), 0);
    const createdCount = rows.reduce((sum, row) => sum + (row.created_count ?? 0), 0);
    const matchedExistingCount = rows.reduce((sum, row) => sum + (row.duplicate_count ?? 0), 0);
    const lastActivityAt = latestIso(rows.map((row) => row.last_success_at));
    const primary = rows[0] ?? null;
    if (rows.length > 0 && rows.every((row) => row.status === "DISABLED")) {
      return {
        status: "DISABLED",
        label: INTEGRATION_HUB_CARD_STATUS_LABELS.DISABLED,
        lastActivityAt,
        connectionCount: rows.length,
        primaryIntegrationId: primary?.id ?? null,
        receivedCount,
        createdCount,
        matchedExistingCount,
        needsReviewHint: false,
      };
    }
    return {
      status: "SETUP_REQUIRED",
      label: INTEGRATION_HUB_CARD_STATUS_LABELS.SETUP_REQUIRED,
      lastActivityAt,
      connectionCount: rows.length,
      primaryIntegrationId: primary?.id ?? null,
      receivedCount,
      createdCount,
      matchedExistingCount,
      needsReviewHint: true,
    };
  }

  if (rows.length === 0) {
    return {
      status: "NOT_CONNECTED",
      label: INTEGRATION_HUB_CARD_STATUS_LABELS.NOT_CONNECTED,
      lastActivityAt: null,
      connectionCount: 0,
      primaryIntegrationId: null,
      receivedCount: 0,
      createdCount: 0,
      matchedExistingCount: 0,
      needsReviewHint: false,
    };
  }

  const receivedCount = rows.reduce((sum, row) => sum + (row.received_count ?? 0), 0);
  const createdCount = rows.reduce((sum, row) => sum + (row.created_count ?? 0), 0);
  const matchedExistingCount = rows.reduce((sum, row) => sum + (row.duplicate_count ?? 0), 0);
  const lastActivityAt = latestIso(rows.map((row) => row.last_success_at));
  const primary =
    rows.find((row) => row.enabled && row.status === "CONNECTED") ??
    rows.find((row) => row.status === "ERROR") ??
    rows[0] ??
    null;

  // Mock / test-only providers must never surface as live Connected.
  if (def.liveAvailable === false) {
    if (rows.every((row) => row.status === "DISABLED" || !row.enabled)) {
      return {
        status: "DISABLED",
        label: INTEGRATION_HUB_CARD_STATUS_LABELS.DISABLED,
        lastActivityAt,
        connectionCount: rows.length,
        primaryIntegrationId: primary?.id ?? null,
        receivedCount,
        createdCount,
        matchedExistingCount,
        needsReviewHint: false,
      };
    }
    if (rows.some((row) => row.status === "ERROR")) {
      return {
        status: "NEEDS_ATTENTION",
        label: "Setup Required",
        lastActivityAt,
        connectionCount: rows.length,
        primaryIntegrationId: primary?.id ?? null,
        receivedCount,
        createdCount,
        matchedExistingCount,
        needsReviewHint: true,
      };
    }
    return {
      status: "NOT_CONNECTED",
      label: "Test Mode",
      lastActivityAt,
      connectionCount: rows.length,
      primaryIntegrationId: primary?.id ?? null,
      receivedCount,
      createdCount,
      matchedExistingCount,
      needsReviewHint: false,
    };
  }

  if (rows.some((row) => row.status === "ERROR")) {
    return {
      status: "ERROR",
      label: INTEGRATION_HUB_CARD_STATUS_LABELS.ERROR,
      lastActivityAt,
      connectionCount: rows.length,
      primaryIntegrationId: primary?.id ?? null,
      receivedCount,
      createdCount,
      matchedExistingCount,
      needsReviewHint: true,
    };
  }

  if (rows.every((row) => row.status === "DISABLED")) {
    return {
      status: "DISABLED",
      label: INTEGRATION_HUB_CARD_STATUS_LABELS.DISABLED,
      lastActivityAt,
      connectionCount: rows.length,
      primaryIntegrationId: primary?.id ?? null,
      receivedCount,
      createdCount,
      matchedExistingCount,
      needsReviewHint: false,
    };
  }

  const connected = rows.filter((row) => row.enabled && row.status === "CONNECTED");
  if (connected.length > 0) {
    const staleNeedsAttention = connected.some((row) => {
      if (!row.last_success_at && row.received_count === 0) return false;
      if (!row.last_failure_at) return false;
      if (!row.last_success_at) return true;
      return Date.parse(row.last_failure_at) > Date.parse(row.last_success_at);
    });
    if (staleNeedsAttention) {
      return {
        status: "NEEDS_ATTENTION",
        label: INTEGRATION_HUB_CARD_STATUS_LABELS.NEEDS_ATTENTION,
        lastActivityAt,
        connectionCount: rows.length,
        primaryIntegrationId: connected[0]?.id ?? null,
        receivedCount,
        createdCount,
        matchedExistingCount,
        needsReviewHint: true,
      };
    }
    // Connected with no leads today is still Healthy (activity shown separately).
    return {
      status: "CONNECTED",
      label: INTEGRATION_HUB_CARD_STATUS_LABELS.CONNECTED,
      lastActivityAt,
      connectionCount: rows.length,
      primaryIntegrationId: connected[0]?.id ?? null,
      receivedCount,
      createdCount,
      matchedExistingCount,
      needsReviewHint: false,
    };
  }

  // Incomplete credentials only need attention when the connection was turned on.
  if (rows.some((row) => row.enabled && !row.secrets_configured)) {
    return {
      status: "NEEDS_ATTENTION",
      label: INTEGRATION_HUB_CARD_STATUS_LABELS.NEEDS_ATTENTION,
      lastActivityAt,
      connectionCount: rows.length,
      primaryIntegrationId: primary?.id ?? null,
      receivedCount,
      createdCount,
      matchedExistingCount,
      needsReviewHint: true,
    };
  }

  return {
    status: "NOT_CONNECTED",
    label: INTEGRATION_HUB_CARD_STATUS_LABELS.NOT_CONNECTED,
    lastActivityAt,
    connectionCount: rows.length,
    primaryIntegrationId: primary?.id ?? null,
    receivedCount,
    createdCount,
    matchedExistingCount,
    needsReviewHint: false,
  };
}

export function hubCardCta(status: IntegrationHubCardStatus): {
  label: string;
  action: "connect" | "manage" | "fix" | "reconnect" | "enable" | "none";
} {
  switch (status) {
    case "CONNECTED":
      return { label: "Manage", action: "manage" };
    case "NEEDS_ATTENTION":
      return { label: "Fix Connection", action: "fix" };
    case "ERROR":
      return { label: "Reconnect", action: "reconnect" };
    case "DISABLED":
      return { label: "Enable", action: "enable" };
    case "SETUP_REQUIRED":
      return { label: "Configure", action: "connect" };
    case "COMING_SOON":
      return { label: "Coming Soon", action: "none" };
    default:
      return { label: "Connect", action: "connect" };
  }
}

export function formatRelativeActivity(iso: string | null): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  const delta = Date.now() - ms;
  if (delta < 0) return "just now";
  const minutes = Math.floor(delta / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

export type IntegrationHealthSummary = {
  connected: number;
  needsAttention: number;
  available: number;
  setupRequired: number;
  comingSoon: number;
  disabled: number;
};

export function summarizeIntegrationHealth(
  cards: Array<{ status: IntegrationHubCardStatus }>,
): IntegrationHealthSummary {
  const summary: IntegrationHealthSummary = {
    connected: 0,
    needsAttention: 0,
    available: 0,
    setupRequired: 0,
    comingSoon: 0,
    disabled: 0,
  };
  for (const card of cards) {
    switch (card.status) {
      case "CONNECTED":
        summary.connected += 1;
        break;
      case "NEEDS_ATTENTION":
      case "ERROR":
        summary.needsAttention += 1;
        break;
      case "SETUP_REQUIRED":
        summary.setupRequired += 1;
        break;
      case "COMING_SOON":
        summary.comingSoon += 1;
        break;
      case "DISABLED":
        summary.disabled += 1;
        break;
      default:
        summary.available += 1;
    }
  }
  return summary;
}
