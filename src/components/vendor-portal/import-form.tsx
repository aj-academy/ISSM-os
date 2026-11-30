"use client";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import { useActionState } from "react";
import { importVendorLeadsAction } from "@/server/actions/vendor-portal";
import type { ActionResult } from "@/server/auth/actions";
import { Button } from "@/components/ui/button";

type ImportState = ActionResult & {
  summary?: {
    rowCount: number;
    valid: number;
    invalid: number;
    duplicates: number;
    accepted: number;
    errorsCsv?: string;
  };
};

const initialState: ImportState | null = null;

export function VendorImportForm() {
  const [state, formAction, pending] = useActionState(
    async (_prev: ImportState | null, formData: FormData) =>
      importVendorLeadsAction(formData),
    initialState,
  );
  useActionResultToast(state);

  return (
    <div className="space-y-4">
      <form data-issm-confirm="save"
        action={formAction}
        className="rounded-xl border border-[#d7e0ea] bg-white p-5"
        encType="multipart/form-data"
      >
        <label className="text-xs font-semibold" htmlFor="file">
          CSV or XLSX file
        </label>
        <input
          id="file"
          name="file"
          type="file"
          accept=".csv,.xlsx,.xls"
          required
          className="mt-2 block w-full text-sm"
        />
        <p className="mt-2 text-xs text-[var(--issm-muted)]">
          Required: Name, Mobile. Optional: Email, Programme, City, External Reference.
        </p>
        {state ? (
          <p className={`mt-3 text-sm ${state.ok ? "text-emerald-700" : "text-destructive"}`}>
            {state.message}
          </p>
        ) : null}
        {state?.summary ? (
          <ul className="mt-3 grid gap-1 text-sm sm:grid-cols-2">
            <li>Rows: {state.summary.rowCount}</li>
            <li>Added: {state.summary.accepted}</li>
            <li>Duplicates: {state.summary.duplicates}</li>
            <li>Invalid: {state.summary.invalid}</li>
          </ul>
        ) : null}
        <Button type="submit" className="mt-4 h-11" disabled={pending} loading={pending} loadingLabel="Processing...">
          Upload and process
        </Button>
      </form>
      {state?.summary?.errorsCsv ? (
        <a
          className="inline-block text-sm font-semibold text-[var(--issm-brand-dark)]"
          href={`data:text/csv;charset=utf-8,${encodeURIComponent(state.summary.errorsCsv)}`}
          download="vendor-import-results.csv"
        >
          Download results CSV
        </a>
      ) : null}
    </div>
  );
}
