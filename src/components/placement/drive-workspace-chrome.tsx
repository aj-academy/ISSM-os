import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, Briefcase, CalendarClock, Clock3, LayoutDashboard, MapPin, Users, Workflow } from "lucide-react";
import { loadPlacementDriveOptions } from "@/components/placement/load-placement-drive-options";
import { PlacementDriveContextBar } from "@/components/placement/placement-drive-context-bar";
import { PlacementDriveStatusBadge } from "@/components/placement/placement-status-badge";
import { formatDriveHeaderInstant } from "@/lib/placement/institution-datetime";
import {
  DRIVE_PRIMARY_WORKSPACES,
  DRIVE_SIMPLIFIED_SHELL_TABS,
  drivePrimaryWorkspaceForTab,
  driveSimplifiedShellHighlightTab,
  driveWorkspaceHref,
  driveWorkspaceModes,
  type DriveWorkspaceTabKey,
} from "@/lib/placement/drive-workspace-nav";
import { placementReadableLabel } from "@/lib/placement/display-label";
import { placementSectionForTab } from "@/lib/placement/operational-nav";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import { cn } from "@/lib/utils";
import { PLACEMENT_WORK_MODE_LABELS, type PlacementWorkMode } from "@/types/placement";

type DriveLike = Record<string, unknown>;

function asOptionalString(value: unknown) {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function DriveWorkspaceIcon({ workspaceKey }: { workspaceKey: string }) {
  const className = "h-4 w-4 shrink-0";
  if (workspaceKey === "students") return <Users className={className} aria-hidden />;
  if (workspaceKey === "hiring") return <Workflow className={className} aria-hidden />;
  if (workspaceKey === "outcomes") return <Briefcase className={className} aria-hidden />;
  return <LayoutDashboard className={className} aria-hidden />;
}

function MetaItem({
  icon,
  label,
  value,
}: {
  icon: ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="inline-flex min-w-0 items-center gap-1.5 text-sm">
      {icon}
      <span className="text-[var(--issm-muted)]">{label}</span>
      <span className="truncate font-medium text-[var(--issm-navy)]">{value}</span>
    </div>
  );
}

function companyFromDrive(drive: DriveLike) {
  const nested = drive.placement_companies;
  const rec = (Array.isArray(nested) ? nested[0] : nested) as Record<string, unknown> | undefined;
  return {
    id: typeof drive.company_id === "string" ? drive.company_id : "",
    name:
      rec && typeof rec.company_name === "string" ? placementReadableLabel(rec.company_name) : "",
  };
}

export async function DriveWorkspaceChrome({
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
  const activeWorkspace = drivePrimaryWorkspaceForTab(activeTab);
  const modes = driveWorkspaceModes(activeWorkspace.key);
  const title = placementReadableLabel(String(drive.title ?? "Drive"));
  const status = String(drive.status ?? "");
  const placementsShell = basePath === PLACEMENTS_DRIVES;
  const company = companyFromDrive(drive);
  const section = placementSectionForTab(activeTab);
  const segment = activeTab === "overview" ? "" : activeTab;
  const options = placementsShell
    ? await loadPlacementDriveOptions(company.id || null)
    : { companies: [], drives: [] };
  const companies =
    company.id && !options.companies.some((item) => item.id === company.id)
      ? [{ id: company.id, label: company.name || "Company" }, ...options.companies]
      : options.companies;
  const deadlineIso = asOptionalString(drive.registration_deadline);
  const driveStartIso = asOptionalString(drive.drive_start_at);
  const deadline = deadlineIso ? formatDriveHeaderInstant(deadlineIso, timeZone) : null;
  const driveStart = driveStartIso ? formatDriveHeaderInstant(driveStartIso, timeZone) : null;
  const location = asOptionalString(drive.job_location);
  const workMode =
    PLACEMENT_WORK_MODE_LABELS[String(drive.work_mode) as PlacementWorkMode] ?? null;
  const role = placementReadableLabel(typeof drive.job_role === "string" ? drive.job_role : "");
  const driveLabel = role && role !== title ? `${title} · ${role}` : title;
  const drives = options.drives.some((item) => item.id === driveId)
    ? options.drives
    : [{ id: driveId, label: driveLabel }, ...options.drives];
  const showRecordBack = !placementsShell || activeTab === "overview";
  const iconClass = "h-3.5 w-3.5 shrink-0 text-[var(--issm-muted)]";

  return (
    <div className="space-y-3">
      <header className="space-y-2">
        {showRecordBack ? (
          <Link
            href={basePath}
            className="inline-flex items-center gap-1.5 text-sm text-[var(--issm-muted)] hover:text-[var(--issm-navy)]"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden />
            Back to drives
          </Link>
        ) : null}

        {placementsShell ? (
          <PlacementDriveContextBar
            companies={companies}
            drives={drives.map((item) => (item.id === driveId ? { ...item, label: driveLabel } : item))}
            companyId={company.id}
            driveId={driveId}
            section={section}
            segment={segment}
            trailing={
              status ? (
                <PlacementDriveStatusBadge status={status} className="px-2.5 py-1 text-xs font-semibold" />
              ) : null
            }
          />
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="min-w-0 break-words text-lg font-semibold leading-tight text-[var(--issm-navy)]">
              {company.name ? `${company.name} · ${title}` : title}
            </h2>
            {status ? (
              <PlacementDriveStatusBadge status={status} className="px-2.5 py-1 text-xs font-semibold" />
            ) : null}
          </div>
        )}

        {deadline || driveStart || location || workMode ? (
          <dl className="flex flex-wrap gap-x-5 gap-y-2 rounded-[16px] border border-[#E5E7EB] bg-white px-4 py-3 shadow-[0_4px_14px_rgba(16,42,67,0.03)]">
            {deadline && deadline !== "—" ? (
              <MetaItem
                icon={<CalendarClock className={iconClass} aria-hidden />}
                label="Registration deadline"
                value={deadline}
              />
            ) : null}
            {driveStart && driveStart !== "—" ? (
              <MetaItem
                icon={<Clock3 className={iconClass} aria-hidden />}
                label="Drive start"
                value={driveStart}
              />
            ) : null}
            {location ? (
              <MetaItem icon={<MapPin className={iconClass} aria-hidden />} label="Location" value={location} />
            ) : null}
            {workMode ? (
              <MetaItem icon={<Briefcase className={iconClass} aria-hidden />} label="Work mode" value={workMode} />
            ) : null}
          </dl>
        ) : null}
      </header>

      {placementsShell || modes.length > 0 ? (
        <nav aria-label="Drive workspace" className="space-y-2">
          {placementsShell ? (
            <ul
              className="inline-flex max-w-full flex-wrap gap-1 rounded-[12px] border border-[#E5E7EB] bg-[#F6F8FB] p-1"
              aria-label="Workspace sections"
            >
              {DRIVE_SIMPLIFIED_SHELL_TABS.map((item) => {
                const highlight = driveSimplifiedShellHighlightTab(activeTab);
                const active = highlight === item.tab;
                return (
                  <li key={item.tab}>
                    <Link
                      href={driveWorkspaceHref(driveId, item.tab, basePath)}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "inline-flex min-h-9 items-center rounded-[10px] px-3.5 py-1.5 text-sm transition-colors",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--issm-brand)]",
                        active
                          ? "bg-[#102A43] font-semibold text-white shadow-sm"
                          : "font-medium text-[#173B67] hover:bg-white/80",
                      )}
                    >
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <>
              <ul className="flex flex-wrap gap-1 border-b border-[var(--issm-line)]">
                {DRIVE_PRIMARY_WORKSPACES.map((workspace) => {
                  const active = workspace.key === activeWorkspace.key;
                  return (
                    <li key={workspace.key}>
                      <Link
                        href={driveWorkspaceHref(driveId, workspace.hrefTab, basePath)}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "inline-flex min-h-11 items-center gap-1.5 px-3 py-2 text-sm font-medium",
                          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--issm-brand)]",
                          active
                            ? "border-b-2 border-[var(--issm-brand)] text-[var(--issm-navy)]"
                            : "text-[var(--issm-muted)] hover:text-[var(--issm-navy)]",
                        )}
                      >
                        <DriveWorkspaceIcon workspaceKey={workspace.key} />
                        {workspace.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
              {modes.length > 0 ? (
                <ul
                  className="inline-flex max-w-full flex-wrap gap-1 rounded-[12px] border border-[#E5E7EB] bg-[#F6F8FB] p-1"
                  aria-label="Workspace sections"
                >
                  {modes.map((mode) => {
                    const active = mode.tab === activeTab;
                    return (
                      <li key={mode.tab}>
                        <Link
                          href={driveWorkspaceHref(driveId, mode.tab, basePath)}
                          aria-current={active ? "page" : undefined}
                          className={cn(
                            "inline-flex min-h-9 items-center rounded-[10px] px-3.5 py-1.5 text-sm transition-colors",
                            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--issm-brand)]",
                            active
                              ? "bg-[#102A43] font-semibold text-white shadow-sm"
                              : "font-medium text-[#173B67] hover:bg-white/80",
                          )}
                        >
                          {mode.label}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </>
          )}
        </nav>
      ) : null}

      <div>{children}</div>
    </div>
  );
}
