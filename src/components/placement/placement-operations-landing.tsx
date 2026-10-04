import { PlacementDriveContextBar } from "@/components/placement/placement-drive-context-bar";
import { loadPlacementDriveOptions } from "@/components/placement/load-placement-drive-options";
import {
  isPlacementUuid,
  placementDefaultSegment,
  type PlacementOperationSection,
} from "@/lib/placement/operational-nav";

export async function PlacementOperationsLanding({
  section,
  companyId,
}: {
  section: Exclude<PlacementOperationSection, "overview">;
  companyId: string;
}) {
  const selectedCompanyId = isPlacementUuid(companyId) ? companyId : "";
  const options = await loadPlacementDriveOptions(selectedCompanyId || null);

  return (
    <div className="space-y-4">
      <PlacementDriveContextBar
        companies={options.companies}
        drives={options.drives}
        companyId={selectedCompanyId}
        driveId=""
        section={section}
        segment={placementDefaultSegment(section)}
      />
      <p className="text-sm text-[var(--issm-muted)]">Select a company and drive.</p>
    </div>
  );
}
