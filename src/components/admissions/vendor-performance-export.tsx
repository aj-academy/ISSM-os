"use client";
import { IssmPendingLabel } from "@/components/ux/issm-loader";

import { useState, useTransition } from "react";
import { exportVendorPerformanceAction } from "@/server/actions/admissions-vendors";

export function VendorPerformanceExport({
  preset,
  from,
  to,
  vendorIds,
}: {
  preset: string;
  from?: string | null;
  to?: string | null;
  vendorIds?: string;
}) {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={pending}
        className="rounded-md border border-[#d7e0ea] bg-white px-3 py-2 text-xs font-semibold"
        onClick={() => {
          startTransition(async () => {
            const formData = new FormData();
            formData.set("preset", preset);
            if (from) formData.set("from", from);
            if (to) formData.set("to", to);
            if (vendorIds) formData.set("vendorIds", vendorIds);
            const result = await exportVendorPerformanceAction(formData);
            if (!result.ok || !result.content || !result.filename) {
              setMessage(result.message ?? "Export failed.");
              return;
            }
            const blob = new Blob([result.content], { type: "text/csv;charset=utf-8" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = result.filename;
            a.click();
            URL.revokeObjectURL(url);
            setMessage("CSV downloaded.");
          });
        }}
      >
        <IssmPendingLabel pending={pending} label="Exporting...">Export CSV</IssmPendingLabel>
      </button>
      {message ? <span className="text-[11px] text-[var(--issm-muted)]">{message}</span> : null}
    </div>
  );
}
