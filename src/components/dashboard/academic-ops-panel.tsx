import { MetricCard } from "@/components/dashboard/metric-card";
import { SectionHeader } from "@/components/dashboard/section-header";
import { QuickAction } from "@/components/dashboard/quick-action";
import type { AcademicOpsSummaryDto } from "@/types/dashboard";

export type AcademicOpsRoleVariant = "admin" | "coordinator" | "faculty" | "student";

export function AcademicOpsPanel({
  ops,
  assessmentsHref,
  marksHref,
  notificationsHref,
  announcementsHref,
  documentsHref,
  documentsLabel = "Documents",
  resultsHref,
  showMarksWorkflow = true,
  showPublishedResults = false,
  showQuickActions = false,
  roleVariant = "admin",
}: {
  ops: AcademicOpsSummaryDto;
  assessmentsHref: string;
  marksHref: string;
  notificationsHref: string;
  announcementsHref: string;
  documentsHref: string;
  documentsLabel?: string;
  resultsHref?: string;
  showMarksWorkflow?: boolean;
  showPublishedResults?: boolean;
  showQuickActions?: boolean;
  roleVariant?: AcademicOpsRoleVariant;
}) {
  const marksPrimaryHref = marksHref;
  const emphasizeFacultyMarks = roleVariant === "faculty";
  const emphasizeCoordinatorMarks = roleVariant === "coordinator";
  const emphasizeAdminMarks = roleVariant === "admin";

  return (
    <section className="space-y-2.5">
      <SectionHeader
        title={
          roleVariant === "student"
            ? "Assessments & results"
            : "What needs attention"
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricCard
          compact
          label="Upcoming Assessments"
          value={ops.upcomingAssessments}
          href={assessmentsHref}
        />
        <MetricCard
          compact
          label="Unread Notifications"
          value={ops.unreadNotifications}
          href={notificationsHref}
        />
        {showPublishedResults && ops.publishedResults != null ? (
          <MetricCard
            compact
            label="Published Results"
            value={ops.publishedResults}
            href={resultsHref ?? marksHref}
          />
        ) : null}
        {showMarksWorkflow ? (
          <MetricCard
            compact
            label={emphasizeFacultyMarks ? "Marks to start" : "Marks Not Started"}
            value={ops.marks.notStarted}
            href={marksPrimaryHref}
          />
        ) : null}
      </div>
      {showMarksWorkflow ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <MetricCard
            compact
            label={emphasizeFacultyMarks ? "Drafts to finish" : "Marks Draft"}
            value={ops.marks.draft}
            href={marksPrimaryHref}
          />
          <MetricCard
            compact
            label={
              emphasizeCoordinatorMarks || emphasizeAdminMarks
                ? "Submitted (review)"
                : "Marks Submitted"
            }
            value={ops.marks.submitted}
            href={marksPrimaryHref}
          />
          <MetricCard
            compact
            label={emphasizeAdminMarks ? "Locked (publish)" : "Marks Locked"}
            value={ops.marks.locked}
            href={marksPrimaryHref}
          />
          <MetricCard compact label="Results Published" value={ops.marks.published} href={marksPrimaryHref} />
        </div>
      ) : null}
      {showQuickActions ? (
        <div className="flex flex-wrap gap-2">
          <QuickAction href={assessmentsHref} label="Assessments" />
          <QuickAction
            href={showPublishedResults ? (resultsHref ?? marksHref) : marksHref}
            label={showPublishedResults ? "Results" : "Marks"}
            variant="outline"
          />
          <QuickAction href={announcementsHref} label="Announcements" variant="outline" />
          <QuickAction href={documentsHref} label={documentsLabel} variant="outline" />
          <QuickAction href={notificationsHref} label="Notifications" variant="outline" />
        </div>
      ) : null}
    </section>
  );
}
