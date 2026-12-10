"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import { LOCAL_DEMO_BANNER } from "@/lib/academic/local-demo";

type DemoStatus = "REQUESTED" | "RECEIVED" | "UNDER_REVIEW" | "VERIFIED" | "REJECTED";

type DemoRow = {
  id: string;
  recipient: string;
  registerNumber: string;
  programme: string;
  document: string;
  requestedAt: string;
  submittedAt: string | null;
  status: DemoStatus;
};

const START: DemoRow[] = [
  {
    id: "demo-doc-1",
    recipient: "Aisha Khan",
    registerNumber: "DEMO25001",
    programme: "MBA · A",
    document: "Academic certificate",
    requestedAt: "2026-10-01",
    submittedAt: "2026-10-04",
    status: "VERIFIED",
  },
  {
    id: "demo-doc-2",
    recipient: "Rohan Mehta",
    registerNumber: "DEMO25002",
    programme: "MBA · A",
    document: "Academic record",
    requestedAt: "2026-10-02",
    submittedAt: null,
    status: "REQUESTED",
  },
  {
    id: "demo-doc-3",
    recipient: "Priya Nair",
    registerNumber: "DEMO25003",
    programme: "PGPM · P1",
    document: "Institutional academic document",
    requestedAt: "2026-10-03",
    submittedAt: "2026-10-06",
    status: "UNDER_REVIEW",
  },
];

const VIEWS = [
  ["ALL", "All Documents"],
  ["REQUESTED", "Requested"],
  ["RECEIVED", "Received"],
  ["UNDER_REVIEW", "Pending Review"],
  ["VERIFIED", "Verified"],
  ["REJECTED", "Rejected"],
] as const;

export function DocumentsCollectionDemo() {
  const [rows, setRows] = useState<DemoRow[]>(START);
  const [view, setView] = useState<(typeof VIEWS)[number][0]>("ALL");
  const [open, setOpen] = useState(false);
  const [documentName, setDocumentName] = useState("Academic certificate");
  const [recipientPreview, setRecipientPreview] = useState(false);
  const [selected, setSelected] = useState<DemoRow | null>(null);

  const visible = useMemo(
    () => rows.filter((row) => (view === "ALL" ? true : row.status === view)),
    [rows, view],
  );
  const counts = {
    total: rows.length,
    requested: rows.filter((row) => row.status === "REQUESTED").length,
    received: rows.filter((row) => row.submittedAt).length,
    review: rows.filter((row) => row.status === "UNDER_REVIEW").length,
  };

  const columns = useMemo<IssmDataTableColumn<DemoRow>[]>(
    () => [
      {
        key: "student",
        label: "Student",
        getValue: (row) => `${row.recipient} ${row.registerNumber}`,
      },
      { key: "document", label: "Document", getValue: (row) => row.document },
      { key: "programme", label: "Programme", getValue: (row) => row.programme },
      { key: "requested", label: "Requested", getValue: (row) => row.requestedAt },
      {
        key: "submitted",
        label: "Submitted",
        getValue: (row) => row.submittedAt ?? "",
      },
      { key: "status", label: "Status", getValue: (row) => row.status },
      { key: "actions", label: "Actions", sortable: false, getValue: () => "" },
    ],
    [],
  );

  function requestDocument() {
    const row: DemoRow = {
      id: `demo-doc-${rows.length + 1}`,
      recipient: "Arjun Patel",
      registerNumber: "DEMO25004",
      programme: "MBA · B",
      document: documentName,
      requestedAt: "2026-11-13",
      submittedAt: null,
      status: "REQUESTED",
    };
    setRows((current) => [row, ...current]);
    setOpen(false);
    setView("REQUESTED");
  }

  return (
    <div className="space-y-4" data-documents-collection="demo">
      <div
        role="status"
        className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] font-medium text-amber-950"
      >
        {LOCAL_DEMO_BANNER}. Live requests were not loaded. Nothing here is saved.
      </div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[18px] font-semibold text-[var(--issm-ink)]">Documents</h1>
          <p className="text-[13px] text-[var(--issm-muted)]">
            Request, collect and review academic documents from students and faculty.
          </p>
        </div>
        <Button type="button" size="compact" onClick={() => setOpen(true)}>
          Request Document
        </Button>
      </div>
      <div className="grid gap-2 sm:grid-cols-4">
        {[
          ["Authorized documents", counts.total],
          ["Outstanding requests", counts.requested],
          ["Received submissions", counts.received],
          ["Pending review", counts.review],
        ].map(([label, value]) => (
          <div key={String(label)} className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-2">
            <p className="text-[12px] text-[var(--issm-muted)]">{label}</p>
            <p className="text-[18px] font-semibold">{value}</p>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-1" role="tablist" aria-label="Document status">
        {VIEWS.map(([id, label]) => (
          <Button
            key={id}
            type="button"
            size="compact"
            variant={view === id ? "default" : "outline"}
            aria-pressed={view === id}
            onClick={() => setView(id)}
          >
            {label}
          </Button>
        ))}
      </div>
      <IssmDataTable
        tableId="academic-documents-collection-demo"
        className="lead-desk-datatable"
        columnSort={false}
        rows={visible}
        columns={columns}
        getRowKey={(row) => row.id}
        searchPlaceholder="Search student, document, programme…"
        emptyMessage="No documents in this status view."
        tableClassName="min-w-[860px]"
        renderRow={(row) => (
          <>
            <td>
              {row.recipient}
              <span className="block text-[12px] text-[var(--issm-muted)]">{row.registerNumber}</span>
            </td>
            <td>{row.document}</td>
            <td>{row.programme}</td>
            <td>{row.requestedAt}</td>
            <td>{row.submittedAt ?? "—"}</td>
            <td>{row.status}</td>
            <td>
              <Button type="button" size="compact" variant="outline" onClick={() => setSelected(row)}>
                View
              </Button>
            </td>
          </>
        )}
      />
      {selected ? (
        <div className="rounded-md border border-[var(--issm-line)] bg-white p-3 text-[13px]" data-document-detail="true">
          <p className="font-semibold">{selected.document}</p>
          <p>
            {selected.recipient} · {selected.registerNumber} · {selected.status}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button
              type="button"
              size="compact"
              variant="outline"
              onClick={() =>
                setRows((current) =>
                  current.map((row) => (row.id === selected.id ? { ...row, status: "VERIFIED" } : row)),
                )
              }
            >
              Verify
            </Button>
            <Button
              type="button"
              size="compact"
              variant="outline"
              onClick={() =>
                setRows((current) =>
                  current.map((row) => (row.id === selected.id ? { ...row, status: "REJECTED" } : row)),
                )
              }
            >
              Reject
            </Button>
          </div>
        </div>
      ) : null}

      <div className="rounded-md border border-[var(--issm-line)] p-3">
        <Button type="button" size="compact" variant="outline" onClick={() => setRecipientPreview((value) => !value)}>
          {recipientPreview ? "Hide recipient preview" : "Preview recipient upload"}
        </Button>
        {recipientPreview ? (
          <ul className="mt-3 space-y-2 text-[13px]">
            {rows
              .filter((row) => row.status === "REQUESTED")
              .map((row) => (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {row.document} requested for {row.recipient}
                  </span>
                  <Button
                    type="button"
                    size="compact"
                    onClick={() =>
                      setRows((current) =>
                        current.map((item) =>
                          item.id === row.id
                            ? { ...item, status: "RECEIVED", submittedAt: "2026-11-13" }
                            : item,
                        ),
                      )
                    }
                  >
                    Upload requested file
                  </Button>
                </li>
              ))}
          </ul>
        ) : null}
      </div>

      {open ? (
        <div className="rounded-md border border-[var(--issm-line)] bg-white p-3" data-request-document="true">
          <p className="text-[13px] font-semibold">Request Document</p>
          <label className="mt-2 block text-[12px] text-[var(--issm-muted)]">
            Recipient
            <input
              readOnly
              value="Arjun Patel · DEMO25004 · MBA · B"
              className="mt-1 block h-10 w-full rounded-md border border-input bg-[#f7f8fb] px-3 text-sm"
            />
          </label>
          <label className="mt-2 block text-[12px] text-[var(--issm-muted)]">
            Document type
            <select
              value={documentName}
              onChange={(event) => setDocumentName(event.target.value)}
              className="mt-1 block h-10 w-full rounded-md border border-input bg-white px-3 text-sm"
            >
              <option>Academic certificate</option>
              <option>Academic record</option>
              <option>Institutional academic document</option>
            </select>
          </label>
          <div className="mt-3 flex gap-2">
            <Button type="button" size="compact" onClick={requestDocument}>
              Create request
            </Button>
            <Button type="button" size="compact" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
