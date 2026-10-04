"use client";

import { useMemo, useState } from "react";
import { PlacementEmptyState } from "@/components/placement/placement-ui";
import { PlacementStatusBadge } from "@/components/placement/placement-status-badge";
import {
  PlacementTable,
  PLACEMENT_FILTER_SELECT,
  PLACEMENT_TD,
  PLACEMENT_TH,
  PLACEMENT_TR_BODY,
  PLACEMENT_TR_HEAD,
} from "@/components/placement/placement-table";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type CandidatePoolRow = {
  student_id: string;
  register_number: string;
  full_name: string;
  programme_name: string | null;
};

export function CandidatePoolTable({
  rows,
  eligibleIds,
  manualIds,
}: {
  driveId: string;
  rows: CandidatePoolRow[];
  eligibleIds: string[];
  manualIds: string[];
}) {
  const [search, setSearch] = useState("");
  const [programme, setProgramme] = useState("ALL");
  const eligible = useMemo(() => new Set(eligibleIds), [eligibleIds]);
  const manual = useMemo(() => new Set(manualIds), [manualIds]);
  const programmes = useMemo(
    () =>
      [...new Set(rows.map((row) => row.programme_name).filter((name): name is string => Boolean(name)))].sort(),
    [rows],
  );
  const visible = rows.filter((row) => {
    const term = search.trim().toLowerCase();
    const matchesTerm =
      term.length === 0 ||
      row.full_name.toLowerCase().includes(term) ||
      row.register_number.toLowerCase().includes(term);
    const matchesProgramme = programme === "ALL" || row.programme_name === programme;
    return matchesTerm && matchesProgramme;
  });

  return (
    <div className="space-y-4">
      <p className="text-sm text-[var(--issm-muted)]">{rows.length} students</p>
      <form
        className="grid gap-3 sm:grid-cols-[1fr_180px_auto]"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          setSearch(String(form.get("search") ?? ""));
          setProgramme(String(form.get("programme") ?? "ALL"));
        }}
      >
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--issm-muted)]"
            aria-hidden
          />
          <Input
            name="search"
            defaultValue={search}
            placeholder="Search students"
            aria-label="Search students"
            className="pl-9"
          />
        </div>
        <select name="programme" defaultValue={programme} className={PLACEMENT_FILTER_SELECT} aria-label="Programme">
          <option value="ALL">Programme</option>
          {programmes.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
        <Button type="submit" variant="secondary">
          Search
        </Button>
      </form>
      {visible.length === 0 ? (
        <PlacementEmptyState title="No students added yet." />
      ) : (
        <PlacementTable minWidth={720}>
          <thead>
            <tr className={PLACEMENT_TR_HEAD}>
              <th className={PLACEMENT_TH}>Student</th>
              <th className={PLACEMENT_TH}>Programme</th>
              <th className={PLACEMENT_TH}>Status</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr key={row.student_id} className={PLACEMENT_TR_BODY}>
                <td className={PLACEMENT_TD}>
                  <div className="font-medium text-[var(--issm-navy)]">{row.full_name}</div>
                  <div className="text-xs text-[var(--issm-muted)]">{row.register_number}</div>
                </td>
                <td className={PLACEMENT_TD}>{row.programme_name || "—"}</td>
                <td className={PLACEMENT_TD}>
                  <div className="flex flex-wrap gap-1">
                    {eligible.has(row.student_id) ? (
                      <PlacementStatusBadge label="Eligible" tone="success" />
                    ) : null}
                    {manual.has(row.student_id) ? (
                      <PlacementStatusBadge label="Manual" tone="info" />
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </PlacementTable>
      )}
    </div>
  );
}
