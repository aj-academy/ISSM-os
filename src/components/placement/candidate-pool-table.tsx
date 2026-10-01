"use client";

import { useMemo, useState } from "react";
import { CandidatePicker } from "@/components/placement/candidate-picker";
import { PlacementEmptyState } from "@/components/placement/placement-ui";
import {
  PlacementTable,
  PLACEMENT_FILTER_SELECT,
  PLACEMENT_TD,
  PLACEMENT_TH,
  PLACEMENT_TR_BODY,
  PLACEMENT_TR_HEAD,
} from "@/components/placement/placement-table";
import { Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type CandidatePoolRow = {
  student_id: string;
  register_number: string;
  full_name: string;
  programme_name: string | null;
};

export function CandidatePoolTable({
  driveId,
  rows,
  canSelect,
}: {
  driveId: string;
  rows: CandidatePoolRow[];
  canSelect: boolean;
}) {
  const [search, setSearch] = useState("");
  const [programme, setProgramme] = useState("ALL");
  const [selecting, setSelecting] = useState(false);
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
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-[var(--issm-muted)]">{rows.length} students</p>
        {canSelect ? (
          <Button type="button" onClick={() => setSelecting((current) => !current)}>
            <Plus className="h-4 w-4" aria-hidden />
            Select Students
          </Button>
        ) : null}
      </div>
      {selecting ? <CandidatePicker driveId={driveId} mode="pool" /> : null}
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
                <td className={PLACEMENT_TD}>Included</td>
              </tr>
            ))}
          </tbody>
        </PlacementTable>
      )}
    </div>
  );
}
