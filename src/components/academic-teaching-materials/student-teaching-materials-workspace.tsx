"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AcademicIconAction,
  AcademicIconActions,
} from "@/components/academic/academic-icon-action";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import { Button } from "@/components/ui/button";
import { teachingMaterialsListHref } from "@/lib/academic/teaching-materials-list-query";
import { formatDisplayDate } from "@/lib/datetime/display-format";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import { getAcademicTeachingMaterialDownloadUrlAction } from "@/server/actions/academic-teaching-materials";
import type { StudentTeachingMaterialsPageData } from "@/server/services/academic-teaching-materials/workspace";
import type { AcademicTeachingMaterialListRow } from "@/types/academic-teaching-materials";

type MaterialRow = AcademicTeachingMaterialListRow & { sno: number };

export function StudentTeachingMaterialsWorkspace(data: StudentTeachingMaterialsPageData) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [viewItem, setViewItem] = useState<AcademicTeachingMaterialListRow | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [searchDraft, setSearchDraft] = useState(data.q);

  const rows = useMemo<MaterialRow[]>(
    () =>
      data.items.map((item, index) => ({
        ...item,
        sno: (data.page - 1) * data.pageSize + index + 1,
      })),
    [data.items, data.page, data.pageSize],
  );

  const columns = useMemo<IssmDataTableColumn<MaterialRow>[]>(
    () => [
      { key: "sno", label: "S.No", getValue: (row) => String(row.sno) },
      { key: "subject", label: "Subject", getValue: (row) => row.subjectName },
      { key: "title", label: "Material title", getValue: (row) => row.title },
      {
        key: "faculty",
        label: "Faculty",
        getValue: (row) => row.facultyName ?? "",
      },
      {
        key: "description",
        label: "Description",
        getValue: (row) => row.description ?? "",
      },
      {
        key: "published",
        label: "Publication date",
        getValue: (row) =>
          row.publishedAt
            ? formatDisplayDate(row.publishedAt, { timeZone: data.institutionTimeZone })
            : "",
      },
      { key: "actions", label: "Actions", sortable: false, getValue: () => "" },
    ],
    [data.institutionTimeZone],
  );

  function pushQuery(patch: {
    page?: number;
    pageSize?: number;
    q?: string;
    subjectId?: StudentTeachingMaterialsPageData["subjectId"];
  }) {
    const href = teachingMaterialsListHref(data.listBasePath, {
      page: patch.page ?? data.page,
      pageSize: patch.pageSize ?? data.pageSize,
      q: patch.q ?? data.q,
      status: "PUBLISHED",
      subjectId: patch.subjectId ?? data.subjectId,
    });
    router.push(href);
  }

  function openDownload(materialId: string) {
    startTransition(async () => {
      setActionMessage(null);
      const result = await getAcademicTeachingMaterialDownloadUrlAction(materialId);
      if (!result.ok) {
        setActionMessage(result.message);
        return;
      }
      window.open(result.url, "_blank", "noopener,noreferrer");
    });
  }

  return (
    <div className="space-y-4">
      {data.loadError ? (
        <div className="rounded-md border border-destructive/30 bg-white px-3 py-3">
          <p className="text-[13px] font-semibold text-destructive">Unable to load teaching materials</p>
          <p className="mt-1 text-[13px] text-muted-foreground">{data.loadError}</p>
        </div>
      ) : null}

      {data.message && !data.loadError ? (
        <div
          role="status"
          data-persistence={data.persistence}
          className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-3 text-[13px] text-[var(--issm-muted)]"
        >
          {data.message}
        </div>
      ) : null}

      {actionMessage ? (
        <div className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-2 text-[13px] text-[var(--issm-muted)]">
          {actionMessage}
        </div>
      ) : null}

      <p className="m-0 text-[13px] text-[var(--issm-muted)]">
        Published materials from your faculty for your enrolled classes. View and download only.
      </p>

      <div className="flex flex-wrap items-end gap-2 rounded-md border border-[var(--issm-line)] bg-white p-3 text-[13px]">
        <label className="grid gap-1">
          <span>Search</span>
          <input
            className="rounded border px-2 py-1"
            value={searchDraft}
            onChange={(event) => setSearchDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                pushQuery({ page: 1, q: searchDraft.trim() });
              }
            }}
            placeholder="Title or subject"
          />
        </label>
        <label className="grid gap-1">
          <span>Subject</span>
          <select
            className="rounded border px-2 py-1"
            value={data.subjectId}
            onChange={(event) =>
              pushQuery({
                page: 1,
                subjectId: event.target.value as StudentTeachingMaterialsPageData["subjectId"],
              })
            }
          >
            <option value="ALL">All subjects</option>
            {data.subjectFilterOptions.map((row) => (
              <option key={row.value} value={row.value}>
                {row.label}
              </option>
            ))}
          </select>
        </label>
        <Button
          type="button"
          size="compact"
          variant="outline"
          onClick={() => pushQuery({ page: 1, q: searchDraft.trim() })}
        >
          Apply
        </Button>
      </div>

      <IssmDataTable
        tableId="student-teaching-materials-list"
        className="lead-desk-datatable"
        columnSort={false}
        rows={rows}
        columns={columns}
        getRowKey={(row) => row.id}
        searchPlaceholder="Search…"
        emptyMessage="No published teaching materials for your classes yet."
        tableClassName="min-w-[880px]"
        mode="server"
        serverPage={data.page}
        serverPageSize={data.pageSize}
        serverTotal={data.total}
        serverSearch={data.q}
        onServerQueryChange={(next) => {
          pushQuery({
            page: next.page,
            pageSize: next.pageSize,
            q: next.search,
          });
        }}
        renderRow={(item) => (
          <>
            <td className="px-3 py-2 tabular-nums">{item.sno}</td>
            <td className="px-3 py-2">{item.subjectName}</td>
            <td className="px-3 py-2">
              <div className="font-medium text-[var(--issm-ink)]">{item.title}</div>
            </td>
            <td className="px-3 py-2">{item.facultyName || "—"}</td>
            <td className="px-3 py-2">
              <div className="line-clamp-2 text-[12px] text-[var(--issm-muted)]">
                {item.description || "—"}
              </div>
            </td>
            <td className="px-3 py-2">
              {item.publishedAt
                ? formatDisplayDate(item.publishedAt, { timeZone: data.institutionTimeZone })
                : "—"}
            </td>
            <td className="academic-col-actions text-right">
              <AcademicIconActions>
                <AcademicIconAction
                  label={`View ${item.title}`}
                  icon="view"
                  data-action="VIEW"
                  onClick={() => setViewItem(item)}
                />
                <AcademicIconAction
                  label={`Download ${item.title}`}
                  icon="download"
                  data-action="DOWNLOAD"
                  disabled={pending}
                  onClick={() => openDownload(item.id)}
                />
              </AcademicIconActions>
            </td>
          </>
        )}
      />

      {viewItem ? (
        <AcademicsLargeModal
          title={viewItem.title}
          subtitle={[viewItem.subjectName, viewItem.facultyName].filter(Boolean).join(" · ")}
          onClose={() => setViewItem(null)}
          footer={
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                size="compact"
                variant="outline"
                loading={pending}
                onClick={() => openDownload(viewItem.id)}
              >
                Download
              </Button>
              <Button type="button" size="compact" variant="outline" onClick={() => setViewItem(null)}>
                Close
              </Button>
            </div>
          }
        >
          <p className="whitespace-pre-wrap text-[14px] text-[var(--issm-ink)]">
            {viewItem.description || "No description."}
          </p>
          <p className="mt-3 text-[12px] text-[var(--issm-muted)]">
            Published{" "}
            {viewItem.publishedAt
              ? formatDisplayDate(viewItem.publishedAt, { timeZone: data.institutionTimeZone })
              : "—"}{" "}
            · File: {viewItem.fileName}
          </p>
        </AcademicsLargeModal>
      ) : null}
    </div>
  );
}
