import { Briefcase } from "lucide-react";
import { PlacementDriveContextBar } from "@/components/placement/placement-drive-context-bar";
import { loadPlacementDriveOptions } from "@/components/placement/load-placement-drive-options";
import { PlacementEmptyState, PlacementStaffSurface } from "@/components/placement/placement-ui";
import {
  isPlacementUuid,
  placementDefaultSegment,
  type PlacementOperationSection,
} from "@/lib/placement/operational-nav";

const SECTION_COPY: Record<
  Exclude<PlacementOperationSection, "overview">,
  { title: string; description: string }
> = {
  students: {
    title: "Select a drive",
    description: "Choose a company and hiring requirement to open students and participation.",
  },
  hiring: {
    title: "Select a drive",
    description: "Choose a company and hiring requirement to manage attendance and hiring stages.",
  },
  offers: {
    title: "Select a drive",
    description: "Choose a company and hiring requirement to manage offers and joining.",
  },
};

export async function PlacementOperationsLanding({
  section,
  companyId,
}: {
  section: Exclude<PlacementOperationSection, "overview">;
  companyId: string;
}) {
  const selectedCompanyId = isPlacementUuid(companyId) ? companyId : "";
  const options = await loadPlacementDriveOptions(selectedCompanyId || null);
  const copy = SECTION_COPY[section];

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
      <PlacementStaffSurface>
        <PlacementEmptyState
          icon={Briefcase}
          title={copy.title}
          description={copy.description}
        />
      </PlacementStaffSurface>
    </div>
  );
}
