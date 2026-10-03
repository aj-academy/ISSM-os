import Link from "next/link";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { canCreateAssessment, type AssessmentWorkspaceRole } from "@/lib/academic/assessment-ui";

const EMPTY_MESSAGE: Record<AssessmentWorkspaceRole, string> = {
  ACADEMIC_ADMIN: "No assessments have been created yet.",
  FACULTY_COORDINATOR: "No assessments are available for your academic scope.",
  FACULTY: "No assessments are available for your assigned subjects.",
};

export function AssessmentEmptyState({
  role,
  message,
  createHref = "",
  filtered = false,
  canCreate = role ? canCreateAssessment(role) : false,
}: {
  /** Staff role for the default message and Create CTA; omit for read-only audiences. */
  role?: AssessmentWorkspaceRole;
  message?: string;
  createHref?: string;
  filtered?: boolean;
  /** Narrower than the role matrix, e.g. Faculty without a current assignment. */
  canCreate?: boolean;
}) {
  return (
    <div
      data-empty-state={filtered ? "filtered" : "none"}
      className="flex flex-col items-center gap-3 rounded-md border border-dashed border-[var(--issm-line)] bg-white px-4 py-10 text-center"
    >
      <p className="text-[14px] font-semibold text-[var(--issm-ink)]">
        {filtered
          ? "No assessments match these filters."
          : (message ?? (role ? EMPTY_MESSAGE[role] : "No assessments are available."))}
      </p>
      {filtered ? (
        <p className="text-[13px] text-[var(--issm-muted)]">
          Adjust or clear the filters to see more assessments.
        </p>
      ) : canCreate && createHref ? (
        <>
          <p className="text-[13px] text-[var(--issm-muted)]">
            Create an assessment to schedule work for your classes.
          </p>
          <Button asChild size="compact">
            <Link href={createHref}>Create Assessment</Link>
          </Button>
        </>
      ) : (
        <p className="text-[13px] text-[var(--issm-muted)]">
          {role === "FACULTY"
            ? "Assessments appear after they are created for your assigned subjects."
            : "Check back later, or clear filters if you narrowed the list."}
        </p>
      )}
    </div>
  );
}

export function AssessmentErrorState({
  title = "Assessments could not be loaded.",
  message,
  action,
}: {
  title?: string;
  message?: string;
  action?: ReactNode;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-2 rounded-md border border-[#f4d4cf] bg-[#fff7f5] px-4 py-3 text-[#7d2d25]"
    >
      <p className="text-[14px] font-semibold">{title}</p>
      {message ? <p className="text-[13px]">{message}</p> : null}
      {action}
    </div>
  );
}

/** Explains why the workspace is unavailable (e.g. no faculty profile or assignment). */
export function AssessmentAccessNotice({
  title = "Assessments are not available yet.",
  message,
}: {
  title?: string;
  message: string;
}) {
  return (
    <div
      role="status"
      data-access-notice="true"
      className="flex flex-col items-start gap-1 rounded-md border border-[var(--issm-line)] bg-[#f9fafc] px-4 py-3"
    >
      <p className="text-[14px] font-semibold text-[var(--issm-ink)]">{title}</p>
      <p className="text-[13px] text-[var(--issm-muted)]">{message}</p>
    </div>
  );
}

export function AssessmentNotFoundState({ backHref }: { backHref: string }) {
  return (
    <div className="flex flex-col items-start gap-2 rounded-md border border-[var(--issm-line)] bg-white px-4 py-6">
      <p className="text-[14px] font-semibold text-[var(--issm-ink)]">Assessment not found.</p>
      <p className="text-[13px] text-[var(--issm-muted)]">
        It may not exist or may be outside your academic scope.
      </p>
      <Button asChild size="compact" variant="outline">
        <Link href={backHref}>Back to Assessments</Link>
      </Button>
    </div>
  );
}

function SkeletonBar({ className }: { className: string }) {
  return <span className={`block animate-pulse rounded bg-[#eef1f5] ${className}`} />;
}

export function AssessmentListSkeleton() {
  return (
    <div className="space-y-3" role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">Loading assessments…</span>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5" aria-hidden>
        {Array.from({ length: 5 }, (_, index) => (
          <div key={index} className="space-y-2 rounded-md border border-[var(--issm-line)] bg-white px-3 py-2">
            <SkeletonBar className="h-3 w-20" />
            <SkeletonBar className="h-4 w-10" />
          </div>
        ))}
      </div>
      <div className="rounded-md border border-[var(--issm-line)] bg-white p-2" aria-hidden>
        <SkeletonBar className="h-8 w-full" />
      </div>
      <div className="space-y-2 rounded-[10px] border border-[var(--issm-line)] bg-white p-3" aria-hidden>
        {Array.from({ length: 6 }, (_, index) => (
          <SkeletonBar key={index} className="h-6 w-full" />
        ))}
      </div>
    </div>
  );
}
