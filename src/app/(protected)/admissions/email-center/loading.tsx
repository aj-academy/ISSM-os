import { AutomationShell } from "@/components/admissions/automation/automation-shell";
import { AdmissionsLoadingState } from "@/components/admissions/ui";

export default function EmailCenterLoading() {
  return (
    <AutomationShell>
      <AdmissionsLoadingState label="Loading Email Center…" className="min-h-[28rem]" />
    </AutomationShell>
  );
}
