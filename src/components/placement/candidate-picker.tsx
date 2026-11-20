"use client";

import { Search } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PlacementFeedback } from "@/components/placement/placement-ui";
import {
  addPlacementDriveParticipantAction,
  includePlacementCandidateAction,
  searchPlacementAcademicStudentsAction,
} from "@/server/actions/placement";

type Hit = { student_id: string; register_number: string; full_name: string };

export function CandidatePicker({
  driveId,
  mode,
  restrictTo = null,
}: {
  driveId: string;
  mode: "pool" | "participant";
  restrictTo?: string[] | null;
}) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const actionLabel = mode === "pool" ? "Add to Candidate Pool" : "Add Students";

  async function onSearch(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setPending(true);
    const formData = new FormData();
    formData.set("query", query);
    const result = await searchPlacementAcademicStudentsAction(formData);
    setPending(false);
    if (!result.ok) {
      setHits([]);
      setError(result.message);
      return;
    }
    const allowed = restrictTo ? new Set(restrictTo) : null;
    setHits(allowed ? result.students.filter((student) => allowed.has(student.student_id)) : result.students);
    setSelected([]);
    if (result.students.length === 0) {
      setNotice("No students found.");
    }
  }

  async function onAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (selected.length === 0) {
      setError("Select a student.");
      return;
    }
    setPending(true);
    setError(null);
    setNotice(null);
    const formData = new FormData(event.currentTarget);
    const result =
      mode === "pool"
        ? await includePlacementCandidateAction(formData)
        : await addPlacementDriveParticipantAction(formData);
    setPending(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setNotice(result.message);
    setSelected([]);
  }

  return (
    <div className="space-y-3">
      <form className="flex flex-col gap-2 sm:flex-row" onSubmit={onSearch}>
        <div className="relative min-w-0 flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--issm-muted)]"
            aria-hidden
          />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search students"
            aria-label="Search students"
            minLength={2}
            className="pl-9"
          />
        </div>
        <Button type="submit" variant="secondary" disabled={pending}>
          Search
        </Button>
      </form>
      {hits.length > 0 ? (
        <form data-issm-confirm="save" className="space-y-3" onSubmit={onAdd}>
          <input type="hidden" name="driveId" value={driveId} />
          <ul className="divide-y divide-[var(--issm-line)] rounded-md border border-[var(--issm-line)]">
            {hits.map((hit) => (
              <li key={hit.student_id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <input
                  type="checkbox"
                  name="studentId"
                  value={hit.student_id}
                  checked={selected.includes(hit.student_id)}
                  onChange={(event) => {
                    setSelected((current) =>
                      event.target.checked
                        ? [...current, hit.student_id]
                        : current.filter((id) => id !== hit.student_id),
                    );
                  }}
                  aria-label={`Select ${hit.full_name}`}
                  className="h-4 w-4"
                />
                <span className="font-medium text-[var(--issm-navy)]">{hit.full_name}</span>
                <span className="text-[var(--issm-muted)]">{hit.register_number}</span>
              </li>
            ))}
          </ul>
          <Button type="submit" disabled={pending || selected.length === 0}>
            {actionLabel}
          </Button>
        </form>
      ) : null}
      {notice ? <PlacementFeedback ok message={notice} /> : null}
      {error ? <PlacementFeedback ok={false} message={error} /> : null}
    </div>
  );
}
