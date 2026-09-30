import Link from "next/link";
import { Button } from "@/components/ui/button";
import type { AnnouncementsPageData } from "@/server/services/academic-announcements/workspace";

export function AnnouncementsWorkspace(data: AnnouncementsPageData) {
  const unavailable = data.persistence !== "READY";

  return (
    <div className="space-y-4">
      {unavailable ? (
        <div
          role="status"
          data-persistence={data.persistence}
          className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-3 text-[13px] text-[var(--issm-muted)]"
        >
          {data.message}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-semibold text-[var(--issm-ink)]">Announcements</h2>
          <p className="text-[13px] text-[var(--issm-muted)]">
            Academic announcements for scoped audiences. Create and publish stay unavailable until
            persistence is approved.
          </p>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button asChild variant="outline">
            <Link href={data.notificationsHref}>Open notifications</Link>
          </Button>
          <Button type="button" disabled={!data.composeEnabled} aria-disabled={!data.composeEnabled}>
            New announcement
          </Button>
        </div>
      </div>

      {!data.composeEnabled ? (
        <p className="text-[13px] text-[var(--issm-muted)]" data-compose-state="disabled">
          {data.canCreate
            ? "Compose is disabled until Academic Announcements persistence is configured."
            : "Your role can read announcements when published; creation is not enabled for this role."}
        </p>
      ) : null}

      <div className="academic-table-wrap overflow-x-auto rounded-md border border-[var(--issm-line)] bg-white">
        <table className="academic-table w-full min-w-[640px] text-left text-[13px]">
          <thead>
            <tr className="border-b border-[var(--issm-line)] bg-white">
              <th className="px-3 py-2 font-semibold">Title</th>
              <th className="px-3 py-2 font-semibold">Audience</th>
              <th className="px-3 py-2 font-semibold">Status</th>
              <th className="px-3 py-2 font-semibold">Published</th>
              <th className="px-3 py-2 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td colSpan={5} className="px-3 py-8 text-center text-[var(--issm-muted)]" data-empty-state="none">
                No academic announcements are available yet.
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <details className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-2 text-[13px]">
        <summary className="cursor-pointer font-medium text-[var(--issm-ink)]">Audience targets (planned)</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-[var(--issm-muted)]">
          {data.audiences.map((audience) => (
            <li key={audience.value}>{audience.label}</li>
          ))}
        </ul>
      </details>
    </div>
  );
}
