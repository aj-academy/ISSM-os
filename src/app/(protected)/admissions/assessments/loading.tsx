import { AdmissionsPageSkeleton } from "@/components/admissions/ui";

export default function AdmissionsAssessmentsLoading() {
  return (
    <AdmissionsPageSkeleton label="Loading Assessments" showStats={false} showTable />
  );
}
