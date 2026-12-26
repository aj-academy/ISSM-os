"use client";

import { useMemo } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { IntegrationProviderIcon } from "@/components/admissions/integration-provider-icon";
import {
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsStatusBadge,
} from "@/components/admissions/ui";
import { COLLEGE_INTEGRATION_HUB_PROVIDERS } from "@/lib/admissions/integration-hub-catalog";
import type { IntegrationHubCardStatus } from "@/lib/admissions/integration-hub-catalog";
import { providerKeyToSlug } from "@/lib/admissions/integration-hub-slug";
import {
  deriveHubCardStatus,
  summarizeIntegrationHealth,
} from "@/lib/admissions/integration-hub-status";
import { cn } from "@/lib/utils";
import type { AdmissionIntegrationPublic } from "@/server/services/admissions/integrations";

function toneForHubStatus(status: IntegrationHubCardStatus) {
  switch (status) {
    case "CONNECTED":
      return "success" as const;
    case "NEEDS_ATTENTION":
    case "ERROR":
    case "SETUP_REQUIRED":
      return "warning" as const;
    default:
      return "neutral" as const;
  }
}

function ctaLabel(status: IntegrationHubCardStatus) {
  if (status === "NOT_CONNECTED") return "Connect";
  return "Configure";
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
  const cards = useMemo(() => {
    return COLLEGE_INTEGRATION_HUB_PROVIDERS.map((provider) => {
      const summary = deriveHubCardStatus(provider, integrations);
      return {
        provider,
        summary,
        href: `/admissions/integrations/${providerKeyToSlug(provider.key)}`,
        cta: ctaLabel(summary.status),
      };
    });
  }, [integrations]);

  const health = useMemo(
    () => summarizeIntegrationHealth(cards.map((card) => ({ status: card.summary.status }))),
    [cards],
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button asChild size="sm" variant="outline">
          <Link href="/admissions/integrations/vendors">Vendors</Link>
        </Button>
        <Button asChild size="sm" variant="outline">
          <Link href="/admissions/integrations/history">Intake history</Link>
        </Button>
      </div>

      {!configured ? (
        <AdmissionsEmptyState
          title="This page is unavailable"
          description="This page cannot be loaded right now. Try again later or contact your administrator."
        />
      ) : null}
      {loadError ? (
        <AdmissionsErrorState title="Unable to load integrations" description={loadError} />
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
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
            Not connected
          </p>
          <p className="m-0 mt-1 text-2xl font-bold text-[var(--issm-ink)]">{health.available}</p>
        </div>
        <div className="rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] px-4 py-3">
          <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
            Provider setup required
          </p>
          <p className="m-0 mt-1 text-2xl font-bold text-[var(--issm-amber)]">{health.setupRequired}</p>
        </div>
      </div>

      {!canConfigure ? (
        <p className="m-0 text-sm text-[var(--issm-muted)]">
          You can view these connectors. Only an Admissions Admin can configure them.
        </p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map((card) => (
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
            <div className="mt-auto flex items-center justify-end pt-1">
              <span className="text-[12px] font-semibold text-[var(--issm-brand-dark)] group-hover:underline">
                {card.cta}
              </span>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
