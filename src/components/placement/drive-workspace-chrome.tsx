import type { ReactNode } from "react";
import Link from "next/link";
import { PlacementDriveStatusBadge } from "@/components/placement/placement-status-badge";
import { formatDriveDateTime } from "@/lib/placement/drive-lifecycle";
import {
  driveWorkspaceTabs,
  type DriveWorkspaceTabKey,
} from "@/lib/placement/drive-workspace-nav";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import { cn } from "@/lib/utils";

type DriveLike = Record<string, unknown>;

function companyLabel(drive: DriveLike) {
  const nested = drive.placement_companies;
  const rec = (Array.isArray(nested) ? nested[0] : nested) as Record<string, unknown> | undefined;
  if (rec && typeof rec === "object") {
    if (rec.company_code && rec.company_name) {
      return `${String(rec.company_code)} — ${String(rec.company_name)}`;
    }
    if (rec.company_name) return String(rec.company_name);
  }
  return "—";
}

function asOptionalString(value: unknown) {
  return typeof value === "string" && value.length > 0 ? value : null;
}

export function DriveWorkspaceChrome({
  drive,
  driveId,
  activeTab,
  timeZone = null,
  basePath = PLACEMENTS_DRIVES,
  children,
}: {
  drive: DriveLike;
  driveId: string;
  activeTab: DriveWorkspaceTabKey;
  timeZone?: string | null;
  basePath?: string;
  children: ReactNode;
}) {
  const tabs = driveWorkspaceTabs(driveId, basePath);
  const title = String(drive.title ?? "Drive");
  const code = String(drive.drive_code ?? "");
  const status = String(drive.status ?? "");

  return (
    <div className="space-y-5">
      <div>
        <Link
          href={basePath}
          className="text-sm text-[var(--issm-muted)] hover:text-[var(--issm-navy)] hover:underline"
        >
          ← Back to drives
        </Link>
      </div>

      <header className="flex flex-col gap-3 border-b border-[var(--issm-line)] pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="text-xs text-[var(--issm-muted)]">{companyLabel(drive)}</p>
          <h2 className="truncate text-xl font-semibold text-[var(--issm-navy)]">
            {code ? `${code} — ${title}` : title}
          </h2>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--issm-muted)]">
            <span>
              Registration deadline:{" "}
              {formatDriveDateTime(asOptionalString(drive.registration_deadline), timeZone)}
            </span>
            <span>
              Drive start:{" "}
              {formatDriveDateTime(asOptionalString(drive.drive_start_at), timeZone)}
            </span>
          </div>
        </div>
        <PlacementDriveStatusBadge status={status} />
      </header>

      <nav aria-label="Drive workspace" className="-mx-1 overflow-x-auto px-1">
        <ul className="flex min-w-max gap-1 border-b border-[var(--issm-line)]">
          {tabs.map((tab) => {
            const active = tab.key === activeTab;
            return (
              <li key={tab.key}>
                <Link
                  href={tab.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "inline-flex min-h-10 items-center px-3 py-2 text-sm font-medium whitespace-nowrap",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--issm-brand)]",
                    active
                      ? "border-b-2 border-[var(--issm-brand)] text-[var(--issm-navy)]"
                      : "text-[var(--issm-muted)] hover:text-[var(--issm-navy)]",
                  )}
                >
                  {tab.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div>{children}</div>
    </div>
  );
}
