"use client";

import Link from "next/link";
import { DocumentsCollectionDemo } from "@/components/academic-document-compliance/documents-collection-demo";
import { DocumentsWorkspace } from "@/components/academic-documents/documents-workspace";
import { RequirementsWorkspace } from "@/components/academic-document-compliance/requirements-workspace";
import { TrackerWorkspace } from "@/components/academic-document-compliance/tracker-workspace";
import { VerificationQueueWorkspace } from "@/components/academic-document-compliance/verification-queue-workspace";
import { Button } from "@/components/ui/button";
import { complianceHubHref } from "@/lib/academic/document-compliance-query";
import type { ComplianceHubPageData } from "@/server/services/academic-document-compliance/workspace";

/**
 * Primary experience is document requests and collected submissions.
 * The personal-file library stays available, but it is not the landing view.
 */
export function ComplianceHub(
  data: ComplianceHubPageData & { localDemo?: boolean; deskAuthKey?: string },
) {
  const deskAuthKey = data.deskAuthKey ?? "session";
  if (data.tab === "tracker" || data.tab === "repository") {
    const showDemo = Boolean(data.localDemo) && (Boolean(data.loadError) || data.tracker.items.length === 0);
    if (data.tab === "repository") {
      return (
        <div className="space-y-4">
          {/* Nested personal-file library: Documents landing is the request tracker. */}
          {data.canViewTracker ? (
            <Button asChild size="compact" variant="outline">
              <Link href={complianceHubHref(data.listBasePath, "tracker")}>Back to document requests</Link>
            </Button>
          ) : null}
          <DocumentsWorkspace {...data.repository} deskAuthKey={deskAuthKey} />
        </div>
      );
    }
    return (
      <div className="space-y-4" data-documents-collection="live">
        {showDemo ? (
          <DocumentsCollectionDemo />
        ) : (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="m-0 text-[13px] text-[var(--issm-muted)]">
                  Request, collect and review academic documents from students and faculty.
                </p>
              </div>
              {data.canManageRequirements ? (
                <Button asChild size="compact">
                  <Link href={complianceHubHref(data.listBasePath, "requirements", { compose: "1" })}>
                    Request Document
                  </Link>
                </Button>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-1" role="tablist" aria-label="Document status">
              <Link className="rounded-md border border-[var(--issm-line)] px-2.5 py-1 text-[13px]" href={complianceHubHref(data.listBasePath, "tracker")}>
                All Documents
              </Link>
              <Link className="rounded-md border border-[var(--issm-line)] px-2.5 py-1 text-[13px]" href={complianceHubHref(data.listBasePath, "tracker", { status: "MISSING" })}>
                Requested
              </Link>
              <Link className="rounded-md border border-[var(--issm-line)] px-2.5 py-1 text-[13px]" href={complianceHubHref(data.listBasePath, "tracker", { status: "UPLOADED" })}>
                Received
              </Link>
              <Link className="rounded-md border border-[var(--issm-line)] px-2.5 py-1 text-[13px]" href={complianceHubHref(data.listBasePath, "queue", { status: "UNDER_REVIEW" })}>
                Pending Review
              </Link>
              <Link className="rounded-md border border-[var(--issm-line)] px-2.5 py-1 text-[13px]" href={complianceHubHref(data.listBasePath, "tracker", { status: "VERIFIED" })}>
                Verified
              </Link>
              <Link className="rounded-md border border-[var(--issm-line)] px-2.5 py-1 text-[13px]" href={complianceHubHref(data.listBasePath, "tracker", { status: "REJECTED" })}>
                Rejected
              </Link>
            </div>
            {data.loadError ? (
              <p role="alert" className="text-[13px] text-destructive">
                Live document requests could not be loaded: {data.loadError}
              </p>
            ) : null}
            <TrackerWorkspace data={data} deskAuthKey={deskAuthKey} />
          </>
        )}
        <p className="text-[12px] text-[var(--issm-muted)]">
          <Link href={complianceHubHref(data.listBasePath, "repository")} className="underline-offset-2 hover:underline">
            Personal file library
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Nested requirements / review queue: not the Documents landing view. */}
        <Button asChild size="compact" variant="outline">
          <Link href={complianceHubHref(data.listBasePath, "tracker")}>Back to Documents</Link>
        </Button>
      </div>
      {data.tab === "requirements" && data.showRequirementsTab ? (
        <RequirementsWorkspace data={data} deskAuthKey={deskAuthKey} />
      ) : null}
      {data.tab === "queue" && data.canReview ? (
        <VerificationQueueWorkspace data={data} deskAuthKey={deskAuthKey} />
      ) : null}
    </div>
  );
}
