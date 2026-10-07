"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import {
  SuperAdminIconAction,
  SuperAdminIconActions,
} from "@/components/super-admin/super-admin-icon-action";
import { MetricCard } from "@/components/dashboard/metric-card";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Mirrors `@/server/services/global-admin/platform-storage` DTOs (service may land separately). */
export type PlatformStorageOverviewDto = {
  totals: {
    fileStorageBytes: number;
    documentsBytes: number;
    imagesBytes: number;
    otherBytes: number;
    fileCount: number;
  };
  byModule: {
    academics: { bytes: number; fileCount: number } | null;
    admissions: { bytes: number; fileCount: number } | null;
    placements: { bytes: number; fileCount: number } | null;
    platform: { bytes: number; fileCount: number };
  };
  buckets: Array<{
    id?: string;
    name: string;
    purpose: string;
    privacy: string;
    fileCount: number;
    usedStorageBytes: number;
  }>;
};

export type PlatformStorageFileRow = Record<string, unknown> & {
  id: string;
  downloadAllowed?: boolean;
  downloadUrl?: string;
};

export type PlatformStorageFilesListResult = {
  items: PlatformStorageFileRow[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

const STORAGE_TABS = [
  { key: "overview", label: "Overview" },
  { key: "modules", label: "By Module" },
  { key: "files", label: "Files" },
] as const;

const SENSITIVE_KEY = /secret|password|token|api[_-]?key|credential|private[_-]?key|service[_-]?role/i;

export function formatStorageBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"] as const;
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** exponent;
  return `${value.toFixed(value >= 10 || exponent === 0 ? 0 : 1)} ${units[exponent]}`;
}

function basenameFromPath(path: unknown) {
  if (typeof path !== "string" || !path.trim()) return "—";
  const parts = path.split(/[/\\]/);
  return parts[parts.length - 1] || "—";
}

function fileDisplayName(row: PlatformStorageFileRow) {
  const raw =
    row.original_file_name ??
    row.fileName ??
    row.file_name ??
    row.title ??
    row.storage_path;
  if (typeof raw === "string" && raw.includes("/")) return basenameFromPath(raw);
  if (typeof raw === "string" && raw.trim()) return raw;
  return "File";
}

function formatWhen(value: unknown) {
  if (typeof value !== "string" || !value) return "—";
  try {
    return new Intl.DateTimeFormat("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(value));
  } catch {
    return value;
  }
}

function metadataEntries(row: PlatformStorageFileRow) {
  return Object.entries(row)
    .filter(([key]) => !SENSITIVE_KEY.test(key) && key !== "downloadUrl")
    .map(([key, value]) => {
      if (key === "storage_path") {
        return { key, value: basenameFromPath(value) };
      }
      if (value == null || value === "") return { key, value: "—" };
      if (typeof value === "boolean") return { key, value: value ? "Yes" : "No" };
      if (typeof value === "number" && (key.includes("bytes") || key.includes("size"))) {
        return { key, value: formatStorageBytes(value) };
      }
      if (typeof value === "string" || typeof value === "number") return { key, value: String(value) };
      return { key, value: JSON.stringify(value) };
    });
}

function moduleMetric(label: string, block: { bytes: number; fileCount: number } | null) {
  if (!block) {
    return (
      <MetricCard compact label={label} value="N/A" hint="No module storage reported yet." />
    );
  }
  return (
    <MetricCard
      compact
      label={label}
      value={formatStorageBytes(block.bytes)}
      hint={`${block.fileCount.toLocaleString("en-IN")} file(s)`}
    />
  );
}

export function PlatformStorageWorkspace({
  overview,
  files,
  loadError,
}: {
  overview: PlatformStorageOverviewDto;
  files: PlatformStorageFilesListResult;
  loadError?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [metadataRow, setMetadataRow] = useState<PlatformStorageFileRow | null>(null);

  const activeTab = searchParams.get("tab") ?? "overview";
  const q = searchParams.get("q") ?? "";

  function updateParams(patch: Record<string, string>) {
    const next = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (!value) next.delete(key);
      else next.set(key, value);
    }
    if (!("page" in patch)) next.delete("page");
    startTransition(() => {
      router.replace(`${pathname}?${next.toString()}`);
    });
  }

  const { totals, byModule, buckets } = overview;

  return (
    <div className="space-y-4">
      {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}

      <div
        className="flex flex-wrap gap-1 border-b border-[var(--issm-line)] pb-1"
        role="tablist"
        aria-label="Storage sections"
      >
        {STORAGE_TABS.map((tab) => {
          const isActive = tab.key === activeTab;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm transition-colors",
                isActive
                  ? "bg-secondary font-medium text-foreground"
                  : "text-muted-foreground hover:bg-secondary/50",
              )}
              onClick={() => updateParams({ tab: tab.key, page: "1" })}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {activeTab === "overview" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-5">
            <MetricCard compact label="Total file storage" value={formatStorageBytes(totals.fileStorageBytes)} />
            <MetricCard compact label="Documents" value={formatStorageBytes(totals.documentsBytes)} />
            <MetricCard compact label="Images" value={formatStorageBytes(totals.imagesBytes)} />
            <MetricCard compact label="Other files" value={formatStorageBytes(totals.otherBytes)} />
            <MetricCard compact label="Total files" value={totals.fileCount.toLocaleString("en-IN")} />
          </div>

          {buckets.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--issm-line)] text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Bucket</th>
                    <th className="py-2 pr-3 font-medium">Purpose</th>
                    <th className="py-2 pr-3 font-medium">Privacy</th>
                    <th className="py-2 pr-3 font-medium">Files</th>
                    <th className="py-2 font-medium">Used storage</th>
                  </tr>
                </thead>
                <tbody>
                  {buckets.map((bucket) => (
                    <tr
                      key={bucket.id ?? bucket.name}
                      className="border-b border-[var(--issm-line)]/70 align-top"
                    >
                      <td className="py-2 pr-3 font-medium">{bucket.name}</td>
                      <td className="py-2 pr-3">{bucket.purpose}</td>
                      <td className="py-2 pr-3">{bucket.privacy}</td>
                      <td className="py-2 pr-3 tabular-nums">{bucket.fileCount.toLocaleString("en-IN")}</td>
                      <td className="py-2 tabular-nums">{formatStorageBytes(bucket.usedStorageBytes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No storage buckets configured.</p>
          )}
        </div>
      ) : null}

      {activeTab === "modules" ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {moduleMetric("Academics", byModule.academics)}
          {moduleMetric("Admissions", byModule.admissions)}
          {moduleMetric("Placements", byModule.placements)}
          {moduleMetric("Platform / Shared", byModule.platform)}
        </div>
      ) : null}

      {activeTab === "files" ? (
        <>
          <label className="block max-w-md text-sm">
            <span className="mb-1 block text-muted-foreground">Search files</span>
            <input
              defaultValue={q}
              placeholder="File name or category…"
              className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
              onBlur={(event) => updateParams({ q: event.target.value.trim() })}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  updateParams({ q: (event.target as HTMLInputElement).value.trim() });
                }
              }}
            />
          </label>

          {!loadError && files.items.length === 0 ? (
            <p className="text-sm text-muted-foreground">No files match the current search.</p>
          ) : null}

          {files.items.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--issm-line)] text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">File</th>
                    <th className="py-2 pr-3 font-medium">Module</th>
                    <th className="py-2 pr-3 font-medium">Type</th>
                    <th className="py-2 pr-3 font-medium">Size</th>
                    <th className="py-2 pr-3 font-medium">Uploaded</th>
                    <th className="py-2 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {files.items.map((row) => {
                    const size =
                      typeof row.file_size_bytes === "number"
                        ? row.file_size_bytes
                        : typeof row.fileSizeBytes === "number"
                          ? row.fileSizeBytes
                          : 0;
                    return (
                      <tr key={String(row.id)} className="border-b border-[var(--issm-line)]/70 align-top">
                        <td className="py-2 pr-3">
                          <p className="font-medium">{fileDisplayName(row)}</p>
                          <p className="text-xs text-muted-foreground">
                            {basenameFromPath(row.storage_path)}
                          </p>
                        </td>
                        <td className="py-2 pr-3">
                          {String(row.moduleLabel ?? row.module ?? row.owner_type ?? "—")}
                        </td>
                        <td className="py-2 pr-3">
                          {String(row.mime_type ?? row.mimeType ?? row.category ?? "—")}
                        </td>
                        <td className="py-2 pr-3 tabular-nums">{formatStorageBytes(size)}</td>
                        <td className="py-2 pr-3 whitespace-nowrap">
                          {formatWhen(row.created_at ?? row.createdAt)}
                        </td>
                        <td className="py-2">
                          <SuperAdminIconActions>
                            <SuperAdminIconAction
                              label="View file metadata"
                              icon="view"
                              data-action="VIEW_STORAGE_METADATA"
                              onClick={() => setMetadataRow(row)}
                            />
                            {row.downloadAllowed && typeof row.downloadUrl === "string" ? (
                              <Button
                                type="button"
                                size="row"
                                variant="outline"
                                className="h-8 px-2 text-xs"
                                asChild
                              >
                                <a href={row.downloadUrl} download>
                                  Download
                                </a>
                              </Button>
                            ) : null}
                          </SuperAdminIconActions>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <p className="text-muted-foreground">
              Page {files.page} of {files.totalPages} · {files.total} file(s)
              {pending ? " · Updating…" : ""}
            </p>
            <div className="flex gap-2">
              <Button
                type="button"
                size="compact"
                variant="outline"
                disabled={pending || files.page <= 1}
                onClick={() => updateParams({ page: String(files.page - 1) })}
              >
                Previous
              </Button>
              <Button
                type="button"
                size="compact"
                variant="outline"
                disabled={pending || files.page >= files.totalPages}
                onClick={() => updateParams({ page: String(files.page + 1) })}
              >
                Next
              </Button>
            </div>
          </div>
        </>
      ) : null}

      {metadataRow ? (
        <AcademicsLargeModal
          title={fileDisplayName(metadataRow)}
          subtitle="File metadata (read-only)"
          onClose={() => setMetadataRow(null)}
          footer={
            <div className="flex flex-wrap gap-2">
              {metadataRow.downloadAllowed && typeof metadataRow.downloadUrl === "string" ? (
                <Button type="button" size="compact" asChild>
                  <a href={metadataRow.downloadUrl} download>
                    Download
                  </a>
                </Button>
              ) : null}
              <Button type="button" size="compact" variant="outline" onClick={() => setMetadataRow(null)}>
                Close
              </Button>
            </div>
          }
        >
          <dl className="grid gap-2 sm:grid-cols-2">
            {metadataEntries(metadataRow).map((entry) => (
              <div
                key={entry.key}
                className="rounded-md border border-[var(--issm-line)] px-3 py-2 text-sm"
              >
                <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                  {entry.key.replace(/_/g, " ")}
                </dt>
                <dd className="break-words">{entry.value}</dd>
              </div>
            ))}
          </dl>
        </AcademicsLargeModal>
      ) : null}
    </div>
  );
}
