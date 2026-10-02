import { AdmissionsPageSkeleton } from "@/components/admissions/ui";

/** Route-level Admissions loading — skeleton foundation (Group A). */
export default function AdmissionsLoading() {
  return (
    <div className="p-1">
      <AdmissionsPageSkeleton label="Loading Admissions" />
    </div>
  );
}
