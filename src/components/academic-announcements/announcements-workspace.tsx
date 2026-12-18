"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import {
  AcademicIconAction,
  AcademicIconActions,
} from "@/components/academic/academic-icon-action";
import { AcademicConfirmDialog } from "@/components/academic/academic-confirm-dialog";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import {
  academicFeedbackMessage,
  useAcademicToast,
} from "@/components/academic/academic-toast";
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
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";

const SCOPE_REQUIRED = new Set(["PROGRAMME", "BATCH", "SEMESTER", "SECTION"]);

type AnnouncementRow = AnnouncementsPageData["items"][number];

export function AnnouncementsWorkspace(data: AnnouncementsPageData) {
  const toast = useAcademicToast();
  const [pending, startTransition] = useTransition();
  const [audience, setAudience] = useState<AcademicAnnouncementAudience>("ALL_ACADEMICS");
  const [scopeId, setScopeId] = useState("");
  const [composeMessage, setComposeMessage] = useState<string | null>(null);
  const [viewItem, setViewItem] = useState<AnnouncementsPageData["items"][number] | null>(null);
  const [publishId, setPublishId] = useState<string | null>(null);
  const [archiveId, setArchiveId] = useState<string | null>(null);
  const needsScope = SCOPE_REQUIRED.has(audience);
  const scopeOptions = (data.scopeOptions ?? []).filter((row) => row.audience === audience);

  const columns = useMemo<IssmDataTableColumn<AnnouncementRow>[]>(
    () => [
      {
        key: "title",
        label: "Title",
        getValue: (item) => `${item.title} ${item.body}`,
      },
      {
        key: "audience",
        label: "Audience",
        getValue: (item) =>
          ACADEMIC_ANNOUNCEMENT_AUDIENCE_LABELS[item.audience as AcademicAnnouncementAudience] ??
          item.audience,
      },
      {
        key: "status",
        label: "Status",
        getValue: (item) => ACADEMIC_ANNOUNCEMENT_STATUS_LABELS[item.status],
      },
      {
        key: "published",
        label: "Published",
        getValue: (item) => (item.publishedAt ? formatDisplayDateTime(item.publishedAt) : ""),
      },
      { key: "actions", label: "Actions", sortable: false, getValue: () => "" },
    ],
    [],
  );

  const announcementsEmptyMessage = data.canCreate
    ? "No academic announcements yet. Save a draft above, then publish when the audience and message are ready."
    : "No academic announcements yet. Published announcements for your audience will appear here.";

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
        <p className="m-0 text-[13px] text-[var(--issm-muted)]">
          Academic announcements for scoped audiences. Faculty and students have read-only access.
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button asChild variant="outline">
            <Link href={data.notificationsHref}>Open notifications</Link>
          </Button>
        </div>
      </div>

      {data.composeEnabled ? (
        <form data-issm-confirm="save"
          className="space-y-2 rounded-md border border-[var(--issm-line)] bg-white p-3 text-[13px]"
          action={(formData) => {
            formData.set("role", data.role);
            formData.set("audience", audience);
            if (!needsScope) formData.set("audienceScopeId", "");
            startTransition(async () => {
              setComposeMessage(null);
              const result = await createAcademicAnnouncementDraftAction(formData);
              setComposeMessage(
                result?.ok === false
                  ? result.message || "Draft could not be saved."
                  : "Draft saved. Review it in the list, then publish when ready.",
              );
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
              <select
                name="audience"
                required
                className="rounded border px-2 py-1"
                value={audience}
                onChange={(event) => {
                  setAudience(event.target.value as AcademicAnnouncementAudience);
                  setScopeId("");
                }}
              >
                {data.audiences.map((row) => (
                  <option key={row.value} value={row.value}>
                    {row.label}
                  </option>
                ))}
              </select>
            </label>
            {needsScope ? (
              <label className="grid gap-1">
                <span>Audience scope</span>
                <select
                  name="audienceScopeId"
                  required
                  className="rounded border px-2 py-1"
                  value={scopeId}
                  onChange={(event) => setScopeId(event.target.value)}
                  data-audience-scope="picker"
                >
                  <option value="" disabled>
                    Select {ACADEMIC_ANNOUNCEMENT_AUDIENCE_LABELS[audience].toLowerCase()}
                  </option>
                  {scopeOptions.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
                {scopeOptions.length === 0 ? (
                  <span className="text-[11px] text-[var(--issm-muted)]">
                    No active {ACADEMIC_ANNOUNCEMENT_AUDIENCE_LABELS[audience].toLowerCase()} options are
                    available. Choose an institution-wide audience, or finish Academic Setup first.
                  </span>
                ) : (
                  <span className="text-[11px] text-[var(--issm-muted)]">
                    Required for {ACADEMIC_ANNOUNCEMENT_AUDIENCE_LABELS[audience]}. Prefer All academics /
                    Faculty / Students when the message is institution-wide.
                  </span>
                )}
              </label>
            ) : (
              <p className="text-[12px] text-[var(--issm-muted)] self-end pb-1">
                This audience does not need an extra scope selection.
              </p>
            )}
          </div>
          {composeMessage ? (
            <p role="status" className="text-[13px] text-[var(--issm-muted)]">
              {composeMessage}
            </p>
          ) : null}
          <div className="flex justify-end">
            <Button type="submit" disabled={pending} loading={pending} loadingLabel="Saving…">
              Save draft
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

      <IssmDataTable
        tableId="academic-announcements-list"
        className="lead-desk-datatable"
        columnSort={false}
        rows={data.items}
        columns={columns}
        getRowKey={(item) => item.id}
        searchPlaceholder="Search title, audience, status…"
        emptyMessage={announcementsEmptyMessage}
        tableClassName="min-w-[720px]"
        renderRow={(item) => (
          <>
            <td className="px-3 py-2">
              <div className="font-medium text-[var(--issm-ink)]">{item.title}</div>
              <div className="line-clamp-2 text-[12px] text-[var(--issm-muted)]">{item.body}</div>
            </td>
            <td className="px-3 py-2">
              {ACADEMIC_ANNOUNCEMENT_AUDIENCE_LABELS[item.audience as AcademicAnnouncementAudience] ??
                item.audience}
            </td>
            <td className="px-3 py-2">{ACADEMIC_ANNOUNCEMENT_STATUS_LABELS[item.status]}</td>
            <td className="px-3 py-2">
              {item.publishedAt ? formatDisplayDateTime(item.publishedAt) : "—"}
            </td>
            <td className="academic-col-actions text-right">
              <AcademicIconActions>
                <AcademicIconAction
                  label={`View ${item.title}`}
                  icon="view"
                  data-action="VIEW"
                  onClick={() => setViewItem(item)}
                />
                {data.canPublish && item.status === "DRAFT" ? (
                  <AcademicIconAction
                    label={`Publish ${item.title}`}
                    icon="publish"
                    data-action="PUBLISH"
                    disabled={pending}
                    onClick={() => setPublishId(item.id)}
                  />
                ) : null}
                {data.canPublish && item.status !== "ARCHIVED" ? (
                  <AcademicIconAction
                    label={`Archive ${item.title}`}
                    icon="archive"
                    variant="outline"
                    data-action="ARCHIVE"
                    disabled={pending}
                    onClick={() => setArchiveId(item.id)}
                  />
                ) : null}
              </AcademicIconActions>
            </td>
          </>
        )}
      />

      {viewItem ? (
        <AcademicsLargeModal
          title={viewItem.title}
          subtitle={
            ACADEMIC_ANNOUNCEMENT_AUDIENCE_LABELS[viewItem.audience as AcademicAnnouncementAudience] ??
            viewItem.audience
          }
          onClose={() => setViewItem(null)}
          footer={
            <Button type="button" size="compact" variant="outline" onClick={() => setViewItem(null)}>
              Close
            </Button>
          }
        >
          <p className="whitespace-pre-wrap text-[14px] text-[var(--issm-ink)]">{viewItem.body}</p>
          <p className="mt-3 text-[12px] text-[var(--issm-muted)]">
            Status: {ACADEMIC_ANNOUNCEMENT_STATUS_LABELS[viewItem.status]}
            {viewItem.publishedAt
              ? ` · Published ${formatDisplayDateTime(viewItem.publishedAt)}`
              : ""}
          </p>
        </AcademicsLargeModal>
      ) : null}

      {publishId ? (
        <AcademicConfirmDialog
          title="Publish announcement?"
          message="Recipients in the selected audience will be notified."
          confirmLabel="Publish"
          pending={pending}
          onClose={() => setPublishId(null)}
          onConfirm={() => {
            startTransition(async () => {
              const formData = new FormData();
              formData.set("role", data.role);
              formData.set("announcementId", publishId);
              const result = await publishAcademicAnnouncementAction(formData);
              if (result.ok) {
                toast.success(result.message || "Announcement published.");
                setPublishId(null);
              } else {
                toast.error(
                  academicFeedbackMessage(
                    result.message,
                    "Unable to publish announcement. Please try again.",
                  ),
                );
              }
            });
          }}
        />
      ) : null}

      {archiveId ? (
        <AcademicConfirmDialog
          title="Archive announcement?"
          message="The announcement will no longer appear as active for recipients."
          confirmLabel="Archive"
          destructive
          pending={pending}
          onClose={() => setArchiveId(null)}
          onConfirm={() => {
            startTransition(async () => {
              const formData = new FormData();
              formData.set("role", data.role);
              formData.set("announcementId", archiveId);
              const result = await archiveAcademicAnnouncementAction(formData);
              if (result.ok) {
                toast.success(result.message || "Announcement archived.");
                setArchiveId(null);
              } else {
                toast.error(
                  academicFeedbackMessage(
                    result.message,
                    "Unable to archive announcement. Please try again.",
                  ),
                );
              }
            });
          }}
        />
      ) : null}
    </div>
  );
}
