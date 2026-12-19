import Link from "next/link";
import { requireActiveUser } from "@/server/authz/require-user";
import { listMyFacultyInterviews } from "@/server/services/admissions/faculty-interview-portal";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import { Button } from "@/components/ui/button";

export const dynamic = "force-dynamic";

export default async function FacultyInterviewsPage() {
  await requireActiveUser();
  const interviews = await listMyFacultyInterviews();

  return (
    <div className="space-y-6 p-4 md:p-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Assigned Admission Interviews</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Review your scheduled personal interviews, join meeting links, inspect authorized MET results, and submit evaluations.
        </p>
      </div>

      {interviews.length === 0 ? (
        <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          You have no assigned admission interviews at this time.
        </div>
      ) : (
        <div className="divide-y rounded-lg border bg-card">
          {interviews.map((item) => (
            <div key={item.interviewId} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="space-y-1">
                <p className="text-sm font-medium">
                  {item.applicationNumber} · {item.programmeName || "Programme"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatDisplayDateTime(item.scheduledAt)} ({item.durationMinutes} min) · {item.status}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {item.meetingLink ? (
                  <Button asChild size="sm" variant="outline">
                    <a href={item.meetingLink} target="_blank" rel="noopener noreferrer">
                      Meeting Link
                    </a>
                  </Button>
                ) : null}
                <Button asChild size="sm">
                  <Link href={`/faculty/interviews/${item.interviewId}`}>Open Evaluation</Link>
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
