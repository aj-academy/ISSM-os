"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRightLeft } from "lucide-react";
import {
  CampusTransferSetupModal,
  type CampusTransferSetupLoadResult,
} from "@/components/academic/campus-transfer-setup-modal";
import {
  AcademicIconAction,
  AcademicIconActions,
  AcademicIconLink,
} from "@/components/academic/academic-icon-action";
import { formatDisplayDate } from "@/lib/datetime/display-format";
import type { ReadyCampusTransferRow } from "@/server/services/campuses/transfer";

function formatCampusDate(value: string) {
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(value);
  if (!match) return value.trim() || "—";
  return formatDisplayDate(match[1], { fallback: value });
}

function display(value: string) {
  const text = value.trim();
  return text || "—";
}

export function CampusTransferQueue({
  rows,
  loadSetup,
}: {
  rows: ReadyCampusTransferRow[];
  loadSetup: (transferId: string) => Promise<CampusTransferSetupLoadResult>;
}) {
  const router = useRouter();
  const [transferId, setTransferId] = useState<string | null>(null);

  return (
    <>
      <div className="issm-table-scroll rounded-md border border-[var(--issm-line)] bg-white">
        <table className="min-w-full text-left text-[13px]">
          <thead className="bg-[#f7f8fb] text-[12px] text-[var(--issm-muted)]">
            <tr>
              <th className="px-3 py-2 font-medium">Student Name</th>
              <th className="px-3 py-2 font-medium">Register/Admission Number</th>
              <th className="px-3 py-2 font-medium">Programme</th>
              <th className="px-3 py-2 font-medium">From Campus</th>
              <th className="px-3 py-2 font-medium">To Campus</th>
              <th className="px-3 py-2 font-medium">Effective Date</th>
              <th className="px-3 py-2 font-medium">Reason</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium">Action</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-3 py-10 text-center text-[var(--issm-muted)]">
                  <ArrowRightLeft className="mx-auto mb-2 h-5 w-5" aria-hidden />
                  No campus transfers are recorded for this campus.
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.id} className="border-t border-[var(--issm-line)]">
                  <td className="px-3 py-2 font-medium text-[var(--issm-ink)]">
                    {display(row.studentName)}
                  </td>
                  <td className="px-3 py-2">{display(row.registerNumber)}</td>
                  <td className="px-3 py-2">{display(row.programmeName)}</td>
                  <td className="px-3 py-2">{display(row.fromCampusName)}</td>
                  <td className="px-3 py-2">{display(row.toCampusName)}</td>
                  <td className="px-3 py-2">{formatCampusDate(row.effectiveOn)}</td>
                  <td className="max-w-[240px] px-3 py-2">{display(row.reason)}</td>
                  <td className="px-3 py-2">
                    {row.status === "COMPLETED" ? (
                      <span className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-900">
                        Completed
                      </span>
                    ) : (
                      <span className="inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900">
                        Ready for allocation
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <AcademicIconActions>
                      {row.status === "COMPLETED" ? (
                        <AcademicIconLink
                          label={`View details for ${row.studentName ?? "student"}`}
                          icon="view"
                          href={`/academics/admin/students/${row.studentProfileId}`}
                          data-action="VIEW"
                          data-record-id={row.id}
                        />
                      ) : (
                        <AcademicIconAction
                          label={`Set up ${row.studentName ?? "student"} in new campus`}
                          icon="setup"
                          data-action="SETUP"
                          data-record-id={row.id}
                          onClick={() => setTransferId(row.id)}
                        />
                      )}
                    </AcademicIconActions>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {transferId ? (
        <CampusTransferSetupModal
          key={transferId}
          transferId={transferId}
          loadSetup={loadSetup}
          onClose={() => setTransferId(null)}
          onCompleted={() => {
            setTransferId(null);
            router.refresh();
          }}
        />
      ) : null}
    </>
  );
}
