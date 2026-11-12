"use client";

import Link from "next/link";
import { DocumentsWorkspace } from "@/components/academic-documents/documents-workspace";
import { RequirementsWorkspace } from "@/components/academic-document-compliance/requirements-workspace";
import { TrackerWorkspace } from "@/components/academic-document-compliance/tracker-workspace";
import { VerificationQueueWorkspace } from "@/components/academic-document-compliance/verification-queue-workspace";
import { complianceHubHref } from "@/lib/academic/document-compliance-query";
import type { ComplianceHubPageData } from "@/server/services/academic-document-compliance/workspace";
import type { AcademicComplianceHubTab } from "@/types/academic-document-compliance";

type HubNavItem = {
  id: AcademicComplianceHubTab | "archived";
  label: string;
  href: string;
  visible: boolean;
  active: boolean;
};

export function ComplianceHub(data: ComplianceHubPageData) {
  const archivedActive =
    data.tab === "repository" && data.repository.status === "ARCHIVED";
  const allActive = data.tab === "repository" && !archivedActive;

  const items: HubNavItem[] = [
    {
      id: "repository",
      label: "All",
      href: complianceHubHref(data.listBasePath, "repository"),
      visible: true,
      active: allActive,
    },
    {
      id: "queue",
      label: "Pending Review",
      href: complianceHubHref(data.listBasePath, "queue", {
        status: "UNDER_REVIEW",
      }),
      visible: data.canReview,
      active: data.tab === "queue",
    },
    {
      id: "tracker",
      label: "Approved / Published",
      href: complianceHubHref(data.listBasePath, "tracker", {
        status: "VERIFIED",
      }),
      visible: data.canViewTracker,
      active: data.tab === "tracker",
    },
    {
      id: "archived",
      label: "Archived",
      href: complianceHubHref(data.listBasePath, "repository", {
        status: "ARCHIVED",
      }),
      visible: true,
      active: archivedActive,
    },
    {
      id: "requirements",
      label: "Requirements",
      href: complianceHubHref(data.listBasePath, "requirements"),
      visible: data.showRequirementsTab,
      active: data.tab === "requirements",
    },
  ];

  return (
    <div className="space-y-4">
      <div className="space-y-1 border-b border-[var(--issm-line)] pb-3">
        <h1 className="text-[20px] font-semibold tracking-tight text-[var(--issm-ink)]">
          Documents
        </h1>
        <p className="max-w-2xl text-[13px] text-[var(--issm-muted)]">
          Task-oriented hub for academic files: browse all documents, review pending student
          submissions, confirm approved items, and open archived records. Storage links stay signed
          and private.
        </p>
      </div>

      <nav
        aria-label="Documents workspace"
        className="flex flex-wrap gap-1 border-b border-[var(--issm-line)] pb-1"
      >
        {items
          .filter((item) => item.visible)
          .map((item) => (
            <Link
              key={`${item.id}:${item.label}`}
              href={item.href}
              aria-current={item.active ? "page" : undefined}
              className={
                item.active
                  ? "rounded-md bg-secondary px-3 py-1.5 text-sm font-medium text-foreground"
                  : "rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:bg-secondary/50"
              }
            >
              {item.label}
            </Link>
          ))}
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
