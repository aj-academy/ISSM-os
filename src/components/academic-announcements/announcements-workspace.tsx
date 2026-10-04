"use client";

import { useTransition } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import type { AnnouncementsPageData } from "@/server/services/academic-announcements/workspace";
import {
  ACADEMIC_ANNOUNCEMENT_AUDIENCE_LABELS,
  ACADEMIC_ANNOUNCEMENT_STATUS_LABELS,
  type AcademicAnnouncementAudience,
} from "@/types/academic-announcements";
import {
  archiveAcademicAnnouncementAction,
  createAcademicAnnouncementDraftAction,
  publishAcademicAnnouncementAction,
} from "@/server/actions/academic-announcements";

export function AnnouncementsWorkspace(data: AnnouncementsPageData) {
  const [pending, startTransition] = useTransition();

  return (
    <div className="space-y-4">
      {data.message ? (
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
          <h1 className="text-[18px] font-semibold text-[var(--issm-ink)]">Announcements</h1>
          <p className="text-[13px] text-[var(--issm-muted)]">
            Academic announcements for scoped audiences. Faculty and students have read-only access.
          </p>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button asChild variant="outline">
            <Link href={data.notificationsHref}>Open notifications</Link>
          </Button>
        </div>
      </div>

      {data.composeEnabled ? (
        <form
          className="space-y-2 rounded-md border border-[var(--issm-line)] bg-white p-3 text-[13px]"
          action={(formData) => {
            formData.set("role", data.role);
            startTransition(async () => {
              await createAcademicAnnouncementDraftAction(formData);
            });
          }}
        >
          <p className="font-medium text-[var(--issm-ink)]">New draft announcement</p>
          <label className="grid gap-1">
            <span>Title</span>
            <input name="title" required maxLength={200} className="rounded border px-2 py-1" />
          </label>
          <label className="grid gap-1">
            <span>Message</span>
            <textarea name="body" required maxLength={5000} rows={4} className="rounded border px-2 py-1" />
          </label>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="grid gap-1">
              <span>Audience</span>
              <select name="audience" required className="rounded border px-2 py-1" defaultValue="ALL_ACADEMICS">
                {data.audiences.map((audience) => (
                  <option key={audience.value} value={audience.value}>
                    {audience.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1">
              <span>Audience scope ID (optional)</span>
              <input
                name="audienceScopeId"
                className="rounded border px-2 py-1"
                placeholder="Leave blank for institution-wide"
              />
              <span className="text-[11px] text-[var(--issm-muted)]">
                Only needed for programme/batch/section audiences. Leave blank for All Academics.
              </span>
            </label>
          </div>
          <div className="flex justify-end">
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save draft"}
            </Button>
          </div>
        </form>
      ) : (
        <p className="text-[13px] text-[var(--issm-muted)]" data-compose-state="disabled">
          {data.canCreate
            ? "Compose is disabled until Academic Announcements persistence is configured."
            : "Your role can read announcements when published; creation is not enabled for this role."}
        </p>
      )}

      <div className="academic-table-wrap overflow-x-auto rounded-md border border-[var(--issm-line)] bg-white">
        <table className="academic-table w-full min-w-[720px] text-left text-[13px]">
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
            {data.items.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-8" data-empty-state="none">
                  <div className="mx-auto max-w-md text-center">
                    <p className="text-[14px] font-semibold text-[var(--issm-ink)]">
                      No academic announcements yet
                    </p>
                    <p className="mt-1 text-[13px] text-[var(--issm-muted)]">
                      {data.canCreate
                        ? "Save a draft above, then publish when the audience and message are ready."
                        : "Published announcements for your audience will appear here."}
                    </p>
                  </div>
                </td>
              </tr>
            ) : (
              data.items.map((item) => (
                <tr key={item.id} className="border-b border-[var(--issm-line)]">
                  <td className="px-3 py-2">
                    <div className="font-medium text-[var(--issm-ink)]">{item.title}</div>
                    <div className="text-[12px] text-[var(--issm-muted)] line-clamp-2">{item.body}</div>
                  </td>
                  <td className="px-3 py-2">
                    {ACADEMIC_ANNOUNCEMENT_AUDIENCE_LABELS[item.audience as AcademicAnnouncementAudience] ??
                      item.audience}
                  </td>
                  <td className="px-3 py-2">{ACADEMIC_ANNOUNCEMENT_STATUS_LABELS[item.status]}</td>
                  <td className="px-3 py-2">{item.publishedAt ? new Date(item.publishedAt).toLocaleString() : "—"}</td>
                  <td className="px-3 py-2 text-right">
                    {data.canPublish ? (
                      <div className="flex justify-end gap-2">
                        {item.status === "DRAFT" ? (
                          <form
                            action={(formData) => {
                              formData.set("role", data.role);
                              formData.set("announcementId", item.id);
                              startTransition(async () => {
                                await publishAcademicAnnouncementAction(formData);
                              });
                            }}
                          >
                            <Button type="submit" size="sm" disabled={pending}>
                              Publish
                            </Button>
                          </form>
                        ) : null}
                        {item.status !== "ARCHIVED" ? (
                          <form
                            action={(formData) => {
                              formData.set("role", data.role);
                              formData.set("announcementId", item.id);
                              startTransition(async () => {
                                await archiveAcademicAnnouncementAction(formData);
                              });
                            }}
                          >
                            <Button type="submit" size="sm" variant="outline" disabled={pending}>
                              Archive
                            </Button>
                          </form>
                        ) : null}
                      </div>
                    ) : (
                      <span className="text-[var(--issm-muted)]">View only</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
