"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { AdmissionsDrawer, AdmissionsModal } from "@/components/admissions/ui";

export type ApplicationWorkflowOverlayKind =
  | "eligibility"
  | "documents"
  | "assessment"
  | "interview"
  | "counselling"
  | "selection"
  | "fees"
  | "offer"
  | "confirmation"
  | "handover"
  | "communications"
  | "history"
  | "manage-stage"
  | "journey";

/** Map journey next-action tab ids to overlay kinds. */
export function workflowOverlayFromTabId(tabId: string): ApplicationWorkflowOverlayKind | null {
  switch (tabId) {
    case "eligibility":
      return "eligibility";
    case "documents":
      return "documents";
    case "assessment":
      return "assessment";
    case "interview":
      return "interview";
    case "counselling":
      return "counselling";
    case "selection":
      return "selection";
    case "fees":
      return "fees";
    case "offer":
      return "offer";
    case "confirmation":
      return "confirmation";
    case "handover":
      return "handover";
    case "communications":
      return "communications";
    case "history":
      return "history";
    case "overview":
      return null;
    default:
      return null;
  }
}

const OVERLAY_COPY: Record<
  ApplicationWorkflowOverlayKind,
  { title: string; description?: string; presentation: "modal" | "drawer"; wide?: boolean }
> = {
  eligibility: {
    title: "Eligibility review",
    description: "Complete the permitted eligibility workflow for this application.",
    presentation: "modal",
  },
  documents: {
    title: "Documents",
    description: "Upload, review, and verify application documents.",
    presentation: "drawer",
    wide: true,
  },
  assessment: {
    title: "Assessments",
    description: "MET and programme assessment actions. Full runner stays on the Assessment tab when needed.",
    presentation: "drawer",
    wide: true,
  },
  interview: {
    title: "Interviews",
    description: "Schedule and evaluate interviews where permitted.",
    presentation: "drawer",
    wide: true,
  },
  counselling: {
    title: "Counselling",
    presentation: "modal",
  },
  selection: {
    title: "Selection",
    presentation: "modal",
  },
  fees: {
    title: "Fees",
    presentation: "modal",
  },
  offer: {
    title: "Offers",
    presentation: "drawer",
    wide: true,
  },
  confirmation: {
    title: "Confirmation",
    presentation: "modal",
  },
  handover: {
    title: "Handover",
    presentation: "modal",
  },
  communications: {
    title: "Communications",
    presentation: "drawer",
    wide: true,
  },
  history: {
    title: "Application history",
    description: "Read-only chronological activity.",
    presentation: "drawer",
  },
  "manage-stage": {
    title: "Manage admission stage",
    description: "Record a permitted stage exception with audit reason.",
    presentation: "modal",
  },
  journey: {
    title: "Admission journey",
    presentation: "drawer",
  },
};

/**
 * Single-at-a-time workflow overlay shell for Application Detail actions.
 * Reuses AdmissionsModal / AdmissionsDrawer — no second modal library.
 */
export function ApplicationWorkflowOverlay({
  kind,
  open,
  onClose,
  identityLabel,
  children,
  tabFallbackId,
}: {
  kind: ApplicationWorkflowOverlayKind | null;
  open: boolean;
  onClose: () => void;
  identityLabel: string;
  children: ReactNode;
  /** Optional deep-link for complex full-page workflows. */
  tabFallbackId?: string | null;
}) {
  if (!kind || !open) return null;

  const copy = OVERLAY_COPY[kind];
  const description = [copy.description, identityLabel].filter(Boolean).join(" · ");
  const footer =
    tabFallbackId && (kind === "assessment" || kind === "documents" || kind === "interview") ? (
      <Button asChild size="sm" variant="outline">
        <Link href={`?tab=${tabFallbackId}`} onClick={onClose}>
          Open full {copy.title.toLowerCase()} tab
        </Link>
      </Button>
    ) : (
      <Button type="button" size="sm" variant="outline" onClick={onClose}>
        Close
      </Button>
    );

  if (copy.presentation === "modal") {
    return (
      <AdmissionsModal
        open={open}
        onClose={onClose}
        title={copy.title}
        description={description}
        size="lg"
        footer={footer}
      >
        {children}
      </AdmissionsModal>
    );
  }

  return (
    <AdmissionsDrawer
      open={open}
      onClose={onClose}
      title={copy.title}
      description={description}
      wide={copy.wide}
      footer={footer}
    >
      {children}
    </AdmissionsDrawer>
  );
}
