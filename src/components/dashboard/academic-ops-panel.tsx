import { MetricCard } from "@/components/dashboard/metric-card";
import { SectionHeader } from "@/components/dashboard/section-header";
import { QuickAction } from "@/components/dashboard/quick-action";
import type { AcademicOpsSummaryDto, TodaysClassesMetric } from "@/types/dashboard";

export function AcademicOpsPanel({
  ops,
  assessmentsHref,
  marksHref,
  notificationsHref,
  announcementsHref,
  documentsHref,
  resultsHref,
  showMarksWorkflow = true,
  showPublishedResults = false,
}: {
  ops: AcademicOpsSummaryDto;
  todayHref?: string;
  assessmentsHref: string;
  marksHref: string;
  notificationsHref: string;
  announcementsHref: string;
  documentsHref: string;
  resultsHref?: string;
  todaysClasses?: TodaysClassesMetric;
  showMarksWorkflow?: boolean;
  showPublishedResults?: boolean;
}) {
  return (
    <section className="space-y-2.5">
      <SectionHeader title="Assessments, Marks & Inbox" />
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
          <MetricCard compact label="Marks Not Started" value={ops.marks.notStarted} href={marksHref} />
        ) : null}
      </div>
      {showMarksWorkflow ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <MetricCard compact label="Marks Draft" value={ops.marks.draft} href={marksHref} />
          <MetricCard compact label="Marks Submitted" value={ops.marks.submitted} href={marksHref} />
          <MetricCard compact label="Marks Locked" value={ops.marks.locked} href={marksHref} />
          <MetricCard compact label="Results Published" value={ops.marks.published} href={marksHref} />
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <QuickAction href={assessmentsHref} label="Assessments" />
        <QuickAction href={marksHref} label="Marks" variant="outline" />
        <QuickAction href={announcementsHref} label="Announcements" variant="outline" />
        <QuickAction href={documentsHref} label="Documents" variant="outline" />
        <QuickAction href={notificationsHref} label="Notifications" variant="outline" />
      </div>
    </section>
  );
}
