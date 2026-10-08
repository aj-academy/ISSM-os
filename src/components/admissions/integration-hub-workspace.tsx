"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { IntegrationProviderIcon } from "@/components/admissions/integration-provider-icon";
import {
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsStatusBadge,
} from "@/components/admissions/ui";
import {
  INTEGRATION_HUB_CATEGORIES,
  INTEGRATION_HUB_CATEGORY_LABELS,
  INTEGRATION_HUB_PROVIDERS,
  INTEGRATION_HUB_STATUS_FILTERS,
  INTEGRATION_HUB_STATUS_FILTER_LABELS,
  type IntegrationHubCardStatus,
  type IntegrationHubCategory,
  type IntegrationHubStatusFilter,
} from "@/lib/admissions/integration-hub-catalog";
import { providerKeyToSlug } from "@/lib/admissions/integration-hub-slug";
import {
  deriveHubCardStatus,
  formatRelativeActivity,
  hubCardCta,
  summarizeIntegrationHealth,
} from "@/lib/admissions/integration-hub-status";
import { cn } from "@/lib/utils";
import type { AdmissionIntegrationPublic } from "@/server/services/admissions/integrations";

function toneForHubStatus(status: IntegrationHubCardStatus) {
  switch (status) {
    case "CONNECTED":
      return "success" as const;
    case "NEEDS_ATTENTION":
      return "warning" as const;
    case "ERROR":
      return "danger" as const;
    case "COMING_SOON":
      return "info" as const;
    case "DISABLED":
      return "neutral" as const;
    default:
      return "neutral" as const;
  }
}

function matchesStatusFilter(
  status: IntegrationHubCardStatus,
  filter: IntegrationHubStatusFilter,
) {
  if (filter === "ALL") return true;
  if (filter === "CONNECTED") return status === "CONNECTED";
  if (filter === "AVAILABLE") return status === "NOT_CONNECTED";
  if (filter === "NEEDS_ATTENTION") return status === "NEEDS_ATTENTION" || status === "ERROR";
  if (filter === "DISABLED") return status === "DISABLED";
  if (filter === "COMING_SOON") return status === "COMING_SOON";
  return true;
}

function ctaLabel(status: IntegrationHubCardStatus) {
  const cta = hubCardCta(status);
  if (cta.action === "fix" || cta.action === "reconnect") return "Fix";
  if (cta.action === "none") return "Coming Soon";
  if (cta.action === "manage" || cta.action === "enable") return "Manage";
  return "Connect";
}

export function AdmissionsIntegrationHubWorkspace({
  integrations,
  canConfigure,
  configured,
  loadError,
}: {
  integrations: AdmissionIntegrationPublic[];
  canConfigure: boolean;
  configured: boolean;
  loadError?: string;
}) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<IntegrationHubCategory>("ALL");
  const [statusFilter, setStatusFilter] = useState<IntegrationHubStatusFilter>("ALL");

  const cards = useMemo(() => {
    return INTEGRATION_HUB_PROVIDERS.map((provider) => {
      const summary = deriveHubCardStatus(provider, integrations);
      return {
        provider,
        summary,
        href: `/admissions/integrations/${providerKeyToSlug(provider.key)}`,
        activity: formatRelativeActivity(summary.lastActivityAt),
        cta: ctaLabel(summary.status),
      };
    });
  }, [integrations]);

  const health = useMemo(
    () => summarizeIntegrationHealth(cards.map((card) => ({ status: card.summary.status }))),
    [cards],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cards.filter((card) => {
      if (category !== "ALL" && card.provider.category !== category) return false;
      if (!matchesStatusFilter(card.summary.status, statusFilter)) return false;
      if (!q) return true;
      const haystack = `${card.provider.name} ${card.provider.description} ${card.provider.key}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [cards, category, search, statusFilter]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button asChild size="sm" variant="outline">
          <Link href="/admissions/integrations/history">Intake Monitor</Link>
        </Button>
        <Button asChild size="sm" variant="outline">
          <Link href="/admissions/imports">Imports</Link>
        </Button>
        <Button asChild size="sm" variant="outline">
          <Link href="/admissions/automation/channels">Channels</Link>
        </Button>
      </div>

      {!configured ? (
        <AdmissionsEmptyState
          title="Database is not configured"
          description="Connect Supabase before configuring integrations."
        />
      ) : null}
      {loadError ? (
        <AdmissionsErrorState title="Unable to load integrations" description={loadError} />
      ) : null}

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] px-4 py-3">
          <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
            Connected
          </p>
          <p className="m-0 mt-1 text-2xl font-bold text-[var(--issm-green)]">{health.connected}</p>
        </div>
        <div className="rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] px-4 py-3">
          <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
            Needs Attention
          </p>
          <p className="m-0 mt-1 text-2xl font-bold text-[var(--issm-amber)]">
            {health.needsAttention}
          </p>
        </div>
        <div className="rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] px-4 py-3">
          <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
            Available
          </p>
          <p className="m-0 mt-1 text-2xl font-bold text-[var(--issm-ink)]">{health.available}</p>
        </div>
      </div>

      <div className="flex flex-col gap-3 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface-muted)]/70 p-3">
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search integrations…"
          aria-label="Search integrations"
          className="h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
        />
        <div className="flex flex-wrap gap-1.5">
          {INTEGRATION_HUB_CATEGORIES.map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setCategory(key)}
              className={cn(
                "rounded border px-2.5 py-1 text-[11px] font-semibold transition",
                category === key
                  ? "border-[var(--issm-brand)] bg-[var(--issm-brand)]/10 text-[var(--issm-brand-dark)]"
                  : "border-[var(--issm-line)] bg-white text-[var(--issm-muted)] hover:text-[var(--issm-ink)]",
              )}
            >
              {INTEGRATION_HUB_CATEGORY_LABELS[key]}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {INTEGRATION_HUB_STATUS_FILTERS.map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={cn(
                "rounded border px-2.5 py-1 text-[11px] font-semibold transition",
                statusFilter === key
                  ? "border-[var(--issm-navy)] bg-[var(--issm-navy)]/8 text-[var(--issm-navy)]"
                  : "border-[var(--issm-line)] bg-white text-[var(--issm-muted)] hover:text-[var(--issm-ink)]",
              )}
            >
              {INTEGRATION_HUB_STATUS_FILTER_LABELS[key]}
            </button>
          ))}
        </div>
      </div>

      {!canConfigure ? (
        <p className="m-0 text-sm text-[var(--issm-muted)]">
          You can browse available connectors. Only Admissions Admin / Manager can configure
          credentials.
        </p>
      ) : null}

      {filtered.length === 0 ? (
        <AdmissionsEmptyState
          title="No providers match"
          description="Try clearing search or switching category / status filters."
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((card) => (
            <Link
              key={card.provider.key}
              href={card.href}
              className={cn(
                "group flex flex-col gap-3 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] p-4 shadow-[var(--issm-shadow-soft)] transition",
                "hover:border-[var(--issm-brand)]/40 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--issm-brand)]",
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <IntegrationProviderIcon icon={card.provider.icon} />
                  <div className="min-w-0">
                    <h3 className="m-0 text-sm font-bold text-[var(--issm-ink)]">
                      {card.provider.name}
                    </h3>
                    <p className="m-0 mt-1 text-xs text-[var(--issm-muted)]">
                      {card.provider.description}
                    </p>
                  </div>
                </div>
                <AdmissionsStatusBadge
                  label={card.summary.label}
                  tone={toneForHubStatus(card.summary.status)}
                />
              </div>
              <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-[var(--issm-muted)]">
                  {card.activity
                    ? `Last activity ${card.activity}`
                    : INTEGRATION_HUB_CATEGORY_LABELS[card.provider.category]}
                </span>
                <span
                  className={cn(
                    "text-[12px] font-semibold",
                    card.summary.status === "COMING_SOON"
                      ? "text-[var(--issm-muted)]"
                      : "text-[var(--issm-brand-dark)] group-hover:underline",
                  )}
                >
                  {card.cta}
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
