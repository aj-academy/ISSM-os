"use client";

import Link from "next/link";
import { DocumentsWorkspace } from "@/components/academic-documents/documents-workspace";
import { RequirementsWorkspace } from "@/components/academic-document-compliance/requirements-workspace";
import { TrackerWorkspace } from "@/components/academic-document-compliance/tracker-workspace";
import { VerificationQueueWorkspace } from "@/components/academic-document-compliance/verification-queue-workspace";
import { complianceHubHref } from "@/lib/academic/document-compliance-query";
import type { ComplianceHubPageData } from "@/server/services/academic-document-compliance/workspace";
import type { AcademicComplianceHubTab } from "@/types/academic-document-compliance";

export function ComplianceHub(data: ComplianceHubPageData) {
  const tabs: Array<{ id: AcademicComplianceHubTab; label: string; visible: boolean }> = [
    { id: "repository", label: "Repository", visible: true },
    {
      id: "requirements",
      label: "Requirements",
      visible: data.showRequirementsTab,
    },
    {
      id: "tracker",
      label: "Tracker",
      visible: data.canViewTracker,
    },
    {
      id: "queue",
      label: "Queue",
      visible: data.canReview,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-2">
        <h1 className="text-[18px] font-semibold text-[var(--issm-ink)]">Documents</h1>
        <p className="text-[13px] text-[var(--issm-muted)]">
          Personal academic files and student document compliance in one workspace.
        </p>
      </div>

      <nav
        aria-label="Documents workspace"
        className="flex flex-wrap gap-1 border-b border-[var(--issm-line)] pb-1"
      >
        {tabs
          .filter((tab) => tab.visible)
          .map((tab) => {
            const active = data.tab === tab.id;
            return (
              <Link
                key={tab.id}
                href={complianceHubHref(data.listBasePath, tab.id)}
                aria-current={active ? "page" : undefined}
                className={
                  active
                    ? "rounded-md bg-secondary px-3 py-1.5 text-sm font-medium text-foreground"
                    : "rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:bg-secondary/50"
                }
              >
                {tab.label}
              </Link>
            );
          })}
      </nav>

      {data.tab === "repository" ? <DocumentsWorkspace {...data.repository} /> : null}
      {data.tab === "requirements" && data.showRequirementsTab ? (
        <RequirementsWorkspace data={data} />
      ) : null}
      {data.tab === "tracker" && data.canViewTracker ? <TrackerWorkspace data={data} /> : null}
      {data.tab === "queue" && data.canReview ? <VerificationQueueWorkspace data={data} /> : null}
    </div>
  );
}
