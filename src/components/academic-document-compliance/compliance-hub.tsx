"use client";

import Link from "next/link";
import { DocumentsWorkspace } from "@/components/academic-documents/documents-workspace";
import { RequirementsWorkspace } from "@/components/academic-document-compliance/requirements-workspace";
import { TrackerWorkspace } from "@/components/academic-document-compliance/tracker-workspace";
import { VerificationQueueWorkspace } from "@/components/academic-document-compliance/verification-queue-workspace";
import { Button } from "@/components/ui/button";
import { complianceHubHref } from "@/lib/academic/document-compliance-query";
import type { ComplianceHubPageData } from "@/server/services/academic-document-compliance/workspace";

/**
 * Primary experience is the document library (groups live inside DocumentsWorkspace).
 * Compliance queue / tracker / requirements stay reachable via secondary links.
 */
export function ComplianceHub(data: ComplianceHubPageData) {
  if (data.tab === "repository") {
    return (
      <div className="space-y-4" data-documents-library>
        <DocumentsWorkspace {...data.repository} />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[var(--issm-line)] pt-3 text-[12px] text-[var(--issm-muted)]">
          <span className="font-semibold text-[var(--issm-ink)]">Also available</span>
          {data.canReview ? (
            <Link
              href={complianceHubHref(data.listBasePath, "queue", { status: "UNDER_REVIEW" })}
              className="underline-offset-2 hover:underline"
            >
              Pending Review
            </Link>
          ) : null}
          {data.canViewTracker ? (
            <Link
              href={complianceHubHref(data.listBasePath, "tracker", { status: "VERIFIED" })}
              className="underline-offset-2 hover:underline"
            >
              Approved / Published
            </Link>
          ) : null}
          {data.showRequirementsTab ? (
            <Link
              href={complianceHubHref(data.listBasePath, "requirements")}
              className="underline-offset-2 hover:underline"
            >
              Requirements
            </Link>
          ) : null}
          <Link
            href={complianceHubHref(data.listBasePath, "repository", { status: "ARCHIVED" })}
            className="underline-offset-2 hover:underline"
          >
            Archived
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button asChild size="compact" variant="outline">
          <Link href={complianceHubHref(data.listBasePath, "repository")}>Back to Documents</Link>
        </Button>
      </div>
      {data.tab === "requirements" && data.showRequirementsTab ? (
        <RequirementsWorkspace data={data} />
      ) : null}
      {data.tab === "tracker" && data.canViewTracker ? <TrackerWorkspace data={data} /> : null}
      {data.tab === "queue" && data.canReview ? <VerificationQueueWorkspace data={data} /> : null}
    </div>
  );
}
