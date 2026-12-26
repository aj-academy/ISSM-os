"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronRight, ExternalLink } from "lucide-react";
import {
  AdmissionsDrawer,
  AdmissionsEmptyState,
  AdmissionsErrorState,
} from "@/components/admissions/ui";
import {
  AdmissionsIcon,
  type AdmissionsIconName,
} from "@/lib/admissions/design-system";
import { cn } from "@/lib/utils";

export type SetupHubPanelId =
  | "cycles"
  | "intakes"
  | "offerings"
  | "interviews"
  | "eligibility"
  | "documents"
  | "lead-sources"
  | "lead-assignment"
  | "awarding-universities"
  | "offering-universities"
  | "academic-handover";

type HubCard = {
  id: SetupHubPanelId | "assessments" | "communication-permissions";
  title: string;
  icon: AdmissionsIconName;
  count?: number | null;
  href?: string;
  panelId?: SetupHubPanelId;
  disabled?: boolean;
  disabledReason?: string;
};

type HubGroup = {
  id: string;
  title: string;
  cards: HubCard[];
};

const PANEL_TITLES: Record<SetupHubPanelId, string> = {
  cycles: "Admission Cycles",
  intakes: "Intakes",
  offerings: "Programme Offerings",
  interviews: "Interview Rounds",
  eligibility: "Eligibility Rules",
  documents: "Document Types",
  "lead-sources": "Lead Sources",
  "lead-assignment": "Lead Assignment",
  "awarding-universities": "Awarding Universities",
  "offering-universities": "Offering Universities",
  "academic-handover": "Academic Handover",
};

function HubManageCard({
  card,
  onOpen,
}: {
  card: HubCard;
  onOpen: (id: SetupHubPanelId) => void;
}) {
  const meta =
    typeof card.count === "number" ? String(card.count) : card.href ? "Open" : "Manage";

  const content = (
    <>
      <span className="flex items-start justify-between gap-2">
        <span
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--issm-surface-muted)] text-[var(--issm-navy)]"
          aria-hidden
        >
          <AdmissionsIcon name={card.icon} className="h-4 w-4" />
        </span>
        {card.href ? (
          <ExternalLink className="mt-1 h-4 w-4 shrink-0 text-[var(--issm-muted)]" aria-hidden />
        ) : (
          <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-[var(--issm-muted)]" aria-hidden />
        )}
      </span>
      <span className="min-w-0 space-y-0.5">
        <span
          className="block text-[13px] font-bold leading-snug text-[var(--issm-ink)] sm:text-sm"
          style={{ overflowWrap: "normal", wordBreak: "normal", hyphens: "none" }}
        >
          {card.title}
        </span>
        <span className="block text-xs text-[var(--issm-muted)]">{meta}</span>
      </span>
    </>
  );

  const className = cn(
    "flex min-h-[96px] w-full min-w-0 flex-col gap-2.5 rounded-xl border border-[var(--issm-line)] bg-[var(--issm-surface)] px-3 py-3 text-left shadow-[var(--issm-shadow-soft)] transition-colors",
    "hover:border-[var(--issm-brand)]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--issm-brand)]",
    card.disabled && "cursor-not-allowed opacity-55 hover:border-[var(--issm-line)]",
  );

  if (card.href) {
    return (
      <Link
        href={card.href}
        className={className}
        aria-disabled={card.disabled || undefined}
        title={card.disabledReason}
        onClick={(event) => {
          if (card.disabled) event.preventDefault();
        }}
      >
        {content}
      </Link>
    );
  }

  return (
    <button
      type="button"
      className={className}
      disabled={card.disabled}
      title={card.disabledReason}
      onClick={() => {
        if (card.panelId) onOpen(card.panelId);
      }}
    >
      {content}
    </button>
  );
}

export function AdmissionsSetupHub({
  configured,
  loadError,
  contextLabel,
  counts,
  canManageCommunicationPermissions,
  panels,
}: {
  configured: boolean;
  loadError?: string;
  contextLabel?: string;
  counts: {
    cycles: number;
    intakes: number;
    offerings: number;
    documentTypes: number;
    eligibilityRules: number;
    interviewRounds: number;
    leadSources: number;
    awardingUniversities: number;
  };
  canManageCommunicationPermissions: boolean;
  panels: Record<SetupHubPanelId, ReactNode>;
}) {
  const [activePanel, setActivePanel] = useState<SetupHubPanelId | null>(null);

  const groups = useMemo<HubGroup[]>(() => {
    // Compact hub labels + vertical tiles so 2-col mobile never mid-breaks words.
    // Drawer titles remain full names via PANEL_TITLES.
    const structure: HubCard[] = [
      {
        id: "cycles",
        panelId: "cycles",
        title: "Cycles",
        icon: "settings",
        count: counts.cycles,
      },
      {
        id: "intakes",
        panelId: "intakes",
        title: "Intakes",
        icon: "followUp",
        count: counts.intakes,
      },
      {
        id: "offerings",
        panelId: "offerings",
        title: "Offerings",
        icon: "applications",
        count: counts.offerings,
      },
      {
        id: "awarding-universities",
        panelId: "awarding-universities",
        title: "Awarding Uni",
        icon: "confirmation",
        count: counts.awardingUniversities,
      },
      {
        id: "offering-universities",
        panelId: "offering-universities",
        title: "Offering Uni",
        icon: "offers",
      },
    ];

    const evaluation: HubCard[] = [
      {
        id: "assessments",
        title: "Assessments",
        icon: "assessment",
        href: "/admissions/assessments",
      },
      {
        id: "interviews",
        panelId: "interviews",
        title: "Interviews",
        icon: "interview",
        count: counts.interviewRounds,
      },
      {
        id: "eligibility",
        panelId: "eligibility",
        title: "Eligibility",
        icon: "security",
        count: counts.eligibilityRules,
      },
      {
        id: "documents",
        panelId: "documents",
        title: "Documents",
        icon: "documents",
        count: counts.documentTypes,
      },
      {
        id: "academic-handover",
        panelId: "academic-handover",
        title: "Handover",
        icon: "handover",
      },
    ];

    const sources: HubCard[] = [
      {
        id: "lead-sources",
        panelId: "lead-sources",
        title: "Lead Sources",
        icon: "leads",
        count: counts.leadSources,
      },
      {
        id: "lead-assignment",
        panelId: "lead-assignment",
        title: "Assignment",
        icon: "staff",
      },
    ];

    if (canManageCommunicationPermissions) {
      sources.push({
        id: "communication-permissions",
        title: "Staff Permissions",
        icon: "email",
        href: "/admissions/settings/communication-permissions",
      });
    }

    return [
      { id: "structure", title: "Structure", cards: structure },
      { id: "evaluation", title: "Evaluation", cards: evaluation },
      { id: "sources", title: "Sources & Access", cards: sources },
    ];
  }, [canManageCommunicationPermissions, counts]);

  function closePanel() {
    setActivePanel(null);
  }

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="m-0 text-xl font-bold tracking-tight text-[var(--issm-ink)] sm:text-2xl">
          Admissions Setup
        </h1>
        {contextLabel ? (
          <p className="m-0 text-sm text-[var(--issm-muted)]">{contextLabel}</p>
        ) : null}
      </header>

      {!configured ? (
        <AdmissionsEmptyState
          title="This page is unavailable"
          description="This page cannot be loaded right now. Try again later or contact your administrator."
        />
      ) : null}

      {configured && loadError ? (
        <AdmissionsErrorState title="Unable to load Admissions Setup" description={loadError} />
      ) : null}

      {configured && !loadError
        ? groups.map((group) => (
            <section key={group.id} className="space-y-3" aria-labelledby={`setup-group-${group.id}`}>
              <h2
                id={`setup-group-${group.id}`}
                className="m-0 text-xs font-semibold uppercase tracking-wide text-[var(--issm-muted)]"
              >
                {group.title}
              </h2>
              <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {group.cards.map((card) => (
                  <HubManageCard key={card.id} card={card} onOpen={setActivePanel} />
                ))}
              </div>
            </section>
          ))
        : null}

      <AdmissionsDrawer
        open={activePanel !== null}
        onClose={closePanel}
        onBack={closePanel}
        title={activePanel ? PANEL_TITLES[activePanel] : "Setup"}
        wide
        backLabel="Back to Setup Hub"
      >
        {activePanel ? (
          <div className="pb-8" data-setup-panel={activePanel}>
            {panels[activePanel]}
          </div>
        ) : null}
      </AdmissionsDrawer>
    </div>
  );
}
