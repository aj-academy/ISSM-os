import { AutomationShell } from "@/components/admissions/automation/automation-shell";
import {
  AdmissionsSkeletonPageHeader,
  AdmissionsSkeletonStatRow,
  AdmissionsSkeletonTable,
} from "@/components/admissions/ui";

export default function EmailCenterLoading() {
  return (
    <AutomationShell>
      <AdmissionsSkeletonPageHeader />
      <AdmissionsSkeletonStatRow />
      <AdmissionsSkeletonTable rows={6} />
    </AutomationShell>
  );
}
