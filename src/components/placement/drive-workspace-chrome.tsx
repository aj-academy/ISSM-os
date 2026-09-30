import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, CalendarClock, Clock3 } from "lucide-react";
import { PlacementDriveStatusBadge } from "@/components/placement/placement-status-badge";
import { isValidIanaTimeZone } from "@/lib/placement/institution-datetime";
import {
  DRIVE_PRIMARY_WORKSPACES,
  drivePrimaryWorkspaceForTab,
  driveSecondaryLabel,
  driveWorkspaceHref,
  driveWorkspaceTabs,
  type DriveWorkspaceTabKey,
} from "@/lib/placement/drive-workspace-nav";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import { cn } from "@/lib/utils";

type DriveLike = Record<string, unknown>;

function asOptionalString(value: unknown) {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function formatHeaderInstant(iso: string | null, timeZone: string | null) {
  if (!iso) return "—";
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "—";
  const zone = timeZone?.trim() ?? "";
  const zoned = zone && isValidIanaTimeZone(zone) ? { timeZone: zone } : {};
  const when = new Date(ms);
  const dateParts = new Intl.DateTimeFormat("en-US", {
    ...zoned,
    day: "numeric",
    month: "short",
    year: "numeric",
  }).formatToParts(when);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    dateParts.find((item) => item.type === type)?.value ?? "";
  const date = `${part("day")} ${part("month")} ${part("year")}`;
  const time = new Intl.DateTimeFormat("en-GB", {
    ...zoned,
    hour: "numeric",
    minute: "2-digit",
    hourCycle: "h12",
  })
    .format(when)
    .replace(/\u202f/g, " ")
    .toUpperCase();
  return `${date} • ${time}`;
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
  const activeWorkspace = drivePrimaryWorkspaceForTab(activeTab);
  const secondary = tabs.filter(
    (tab) =>
      (activeWorkspace.tabs as readonly string[]).includes(tab.key) && tab.key !== "overview",
  );
  const title = String(drive.title ?? "Drive");
  const code = String(drive.drive_code ?? "");
  const status = String(drive.status ?? "");

  const deadline = formatHeaderInstant(asOptionalString(drive.registration_deadline), timeZone);
  const driveStart = formatHeaderInstant(asOptionalString(drive.drive_start_at), timeZone);

  return (
    <div className="space-y-4">
      <header className="border-b border-[var(--issm-line)] bg-white pb-3">
        <Link
          href={basePath}
          className="inline-flex min-h-11 items-center gap-1.5 text-sm text-[var(--issm-muted)] hover:text-[var(--issm-navy)]"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden />
          Back to drives
        </Link>

        <div className="mt-1 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            {code ? (
              <p className="text-xs font-medium tracking-wide text-[var(--issm-muted)]">{code}</p>
            ) : null}
            <h2 className="break-words text-xl font-semibold leading-tight text-[var(--issm-navy)] sm:text-2xl">
              {title}
            </h2>
          </div>
          {status ? (
            <div className="shrink-0">
              <PlacementDriveStatusBadge
                status={status}
                className="px-2.5 py-1 text-xs font-semibold"
              />
            </div>
          ) : null}
        </div>

        <dl className="mt-3 flex flex-col gap-3 min-[768px]:flex-row min-[768px]:flex-wrap min-[768px]:gap-x-8 min-[768px]:gap-y-2">
          <div className="flex min-w-0 items-start gap-2">
            <CalendarClock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--issm-muted)]" aria-hidden />
            <div className="min-w-0">
              <dt className="text-xs text-[var(--issm-muted)]">Registration Deadline</dt>
              <dd className="text-sm font-semibold text-[var(--issm-navy)]">{deadline}</dd>
            </div>
          </div>
          <div className="flex min-w-0 items-start gap-2">
            <Clock3 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--issm-muted)]" aria-hidden />
            <div className="min-w-0">
              <dt className="text-xs text-[var(--issm-muted)]">Drive Start</dt>
              <dd className="text-sm font-semibold text-[var(--issm-navy)]">{driveStart}</dd>
            </div>
          </div>
        </dl>
      </header>

      <nav aria-label="Drive workspace" className="space-y-2">
        <ul className="flex flex-wrap gap-1 border-b border-[var(--issm-line)]">
          {DRIVE_PRIMARY_WORKSPACES.map((workspace) => {
            const active = workspace.key === activeWorkspace.key;
            return (
              <li key={workspace.key}>
                <Link
                  href={driveWorkspaceHref(driveId, workspace.hrefTab, basePath)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "inline-flex min-h-11 items-center px-3 py-2 text-sm font-medium",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--issm-brand)]",
                    active
                      ? "border-b-2 border-[var(--issm-brand)] text-[var(--issm-navy)]"
                      : "text-[var(--issm-muted)] hover:text-[var(--issm-navy)]",
                  )}
                >
                  {workspace.label}
                </Link>
              </li>
            );
          })}
        </ul>
        {secondary.length > 0 ? (
          <ul className="flex flex-wrap gap-1" aria-label="Workspace sections">
            {secondary.map((tab) => {
              const active = tab.key === activeTab;
              return (
                <li key={tab.key}>
                  <Link
                    href={tab.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "inline-flex min-h-10 items-center rounded-md px-3 py-1.5 text-sm",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--issm-brand)]",
                      active
                        ? "bg-[var(--issm-bg)] font-medium text-[var(--issm-navy)]"
                        : "text-[var(--issm-muted)] hover:text-[var(--issm-navy)]",
                    )}
                  >
                    {driveSecondaryLabel(tab.key)}
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : null}
      </nav>

      <div>{children}</div>
    </div>
  );
}
