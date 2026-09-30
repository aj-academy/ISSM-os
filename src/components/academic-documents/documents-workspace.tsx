import Link from "next/link";
import { Button } from "@/components/ui/button";
import type { DocumentsPageData } from "@/server/services/academic-documents/workspace";
import { ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_MB } from "@/types/academic-documents";

export function DocumentsWorkspace(data: DocumentsPageData) {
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
          <h2 className="text-[15px] font-semibold text-[var(--issm-ink)]">Documents</h2>
          <p className="text-[13px] text-[var(--issm-muted)]">
            Academic documents for students and faculty. Max {ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_MB} MB ·
            PDF / JPEG / PNG.
          </p>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" disabled={!data.uploadEnabled} aria-disabled={!data.uploadEnabled}>
            Upload document
          </Button>
        </div>
      </div>

      {!data.uploadEnabled ? (
        <p className="text-[13px] text-[var(--issm-muted)]" data-upload-state="disabled">
          Upload is disabled until Academic Documents storage is configured.
        </p>
      ) : null}

      <div className="academic-table-wrap overflow-x-auto rounded-md border border-[var(--issm-line)] bg-white">
        <table className="academic-table w-full min-w-[640px] text-left text-[13px]">
          <thead>
            <tr className="border-b border-[var(--issm-line)] bg-white">
              <th className="px-3 py-2 font-semibold">Title</th>
              <th className="px-3 py-2 font-semibold">Category</th>
              <th className="px-3 py-2 font-semibold">Owner</th>
              <th className="px-3 py-2 font-semibold">Status</th>
              <th className="px-3 py-2 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td colSpan={5} className="px-3 py-8 text-center text-[var(--issm-muted)]" data-empty-state="none">
                No academic documents are available yet.
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <details className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-2 text-[13px]">
        <summary className="cursor-pointer font-medium text-[var(--issm-ink)]">Supported categories</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-[var(--issm-muted)]">
          {data.categories.map((category) => (
            <li key={category.value}>{category.label}</li>
          ))}
        </ul>
      </details>

      {data.canArchive ? (
        <p className="text-[12px] text-[var(--issm-muted)]">
          Archive will be available when persistence is enabled.{" "}
          <Link href="." className="underline-offset-2 hover:underline" aria-disabled>
            Download / view
          </Link>{" "}
          actions stay disabled without signed storage URLs.
        </p>
      ) : null}
    </div>
  );
}
