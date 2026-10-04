"use client";

import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { PLACEMENT_FILTER_SELECT } from "@/components/placement/placement-table";
import {
  placementContextHref,
  type PlacementOperationSection,
} from "@/lib/placement/operational-nav";

export type PlacementContextOption = { id: string; label: string };

const SELECT_CLASS = `${PLACEMENT_FILTER_SELECT} h-9 w-full min-w-0`;

export function PlacementDriveContextBar({
  companies,
  drives,
  companyId,
  driveId,
  section,
  segment,
  trailing,
}: {
  companies: PlacementContextOption[];
  drives: PlacementContextOption[];
  companyId: string;
  driveId: string;
  section: PlacementOperationSection;
  segment: string;
  trailing?: ReactNode;
}) {
  const router = useRouter();

  return (
    <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_auto] sm:items-end">
      <label className="grid min-w-0 gap-1">
        <span className="text-xs text-[var(--issm-muted)]">Company</span>
        <select
          aria-label="Company"
          className={SELECT_CLASS}
          value={companyId}
          onChange={(event) => {
            router.push(
              placementContextHref({
                section,
                companyId: event.target.value,
                driveId: null,
                segment,
              }),
            );
          }}
        >
          <option value="">Select Company</option>
          {companies.map((company) => (
            <option key={company.id} value={company.id}>
              {company.label}
            </option>
          ))}
        </select>
      </label>
      <label className="grid min-w-0 gap-1">
        <span className="text-xs text-[var(--issm-muted)]">Drive</span>
        <select
          aria-label="Drive"
          className={SELECT_CLASS}
          value={drives.some((drive) => drive.id === driveId) ? driveId : ""}
          disabled={!companyId}
          onChange={(event) => {
            const next = event.target.value;
            router.push(
              placementContextHref({
                section,
                companyId,
                driveId: next || null,
                segment,
              }),
            );
          }}
        >
          <option value="">Select Drive</option>
          {drives.map((drive) => (
            <option key={drive.id} value={drive.id}>
              {drive.label}
            </option>
          ))}
        </select>
      </label>
      {trailing ? <div className="sm:pb-1">{trailing}</div> : null}
    </div>
  );
}
