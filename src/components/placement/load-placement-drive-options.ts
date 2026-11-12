import "server-only";

import type { PlacementContextOption } from "@/components/placement/placement-drive-context-bar";
import { placementReadableLabel } from "@/lib/placement/display-label";
import { parseDriveListQuery } from "@/lib/placement/drive-query";
import { isPlacementUuid } from "@/lib/placement/operational-nav";
import {
  listActivePlacementCompanyOptions,
  listPlacementDrives,
} from "@/server/services/placement/drives";

function driveOptionLabel(row: Record<string, unknown>) {
  const title = placementReadableLabel(String(row.title ?? "Drive"));
  const role = placementReadableLabel(typeof row.job_role === "string" ? row.job_role : "");
  return role && role !== title ? `${title} · ${role}` : title;
}

export async function loadPlacementDriveOptions(companyId: string | null): Promise<{
  companies: PlacementContextOption[];
  drives: PlacementContextOption[];
}> {
  let companies: PlacementContextOption[] = [];
  try {
    const rows = await listActivePlacementCompanyOptions();
    companies = rows.map((row) => ({ id: row.id, label: placementReadableLabel(row.label) }));
  } catch {
    companies = [];
  }

  if (!isPlacementUuid(companyId)) {
    return { companies, drives: [] };
  }

  try {
    const list = await listPlacementDrives(
      parseDriveListQuery({
        page: 1,
        pageSize: 100,
        search: "",
        status: "ALL",
        companyId,
      }),
    );
    const drives = (list.items as unknown as Record<string, unknown>[]).map((row) => ({
      id: String(row.id),
      label: driveOptionLabel(row),
    }));
    return { companies, drives };
  } catch {
    return { companies, drives: [] };
  }
}
