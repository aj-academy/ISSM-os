import Link from "next/link";
import { requireActiveUser } from "@/server/authz/require-user";
import { getFacultyInterviewDossier } from "@/server/services/admissions/faculty-interview-portal";
import { FacultyInterviewEvaluationWorkspace } from "@/components/admissions/faculty-interview-evaluation-workspace";

export const dynamic = "force-dynamic";

export default async function FacultyInterviewDetailPage({
  params,
}: {
  params: Promise<{ interviewId: string }>;
}) {
  await requireActiveUser();
  const { interviewId } = await params;
  const dossier = await getFacultyInterviewDossier(interviewId);

  return (
    <div className="space-y-6 p-4 md:p-6">
      <div className="flex items-center justify-between gap-2">
        <div>
          {/* Nested interview evaluation: Assigned Interviews is not a Faculty sidebar item. */}
          <Link href="/faculty/interviews" className="text-xs text-muted-foreground hover:underline">
            ← Back to Assigned Interviews
          </Link>
          <h1 className="mt-1 text-xl font-semibold tracking-tight">
            Interview evaluation: {dossier.applicant.applicationNumber}
          </h1>
        </div>
      </div>
      <FacultyInterviewEvaluationWorkspace dossier={dossier} />
    </div>
  );
}
