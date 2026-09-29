import { AssessmentListSkeleton } from "@/components/academic-assessments/assessment-states";

export default function StudentAssessmentsLoading() {
  return (
    <div className="p-6">
      <AssessmentListSkeleton />
    </div>
  );
}
