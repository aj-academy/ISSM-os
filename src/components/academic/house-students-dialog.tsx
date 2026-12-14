"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import { academicFeedbackMessage, useAcademicToast } from "@/components/academic/academic-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  assignStudentsAcademicHouseAction,
  loadHouseAssignableStudentsAction,
  loadHouseStudentsAction,
  type MappingActionResult,
} from "@/server/actions/academic-mapping";
import type {
  AcademicHouseStudentRow,
  HouseAssignableStudentOption,
} from "@/types/academic-campus-setup";

export function HouseStudentsDialog({
  houseId,
  houseName,
  campusName,
  allowAllocate = true,
  onClose,
}: {
  houseId: string;
  houseName: string;
  campusName: string;
  allowAllocate?: boolean;
  onClose: () => void;
}) {
  const toast = useAcademicToast();
  const [requestHouseId, setRequestHouseId] = useState(houseId);
  const [students, setStudents] = useState<AcademicHouseStudentRow[] | null>(null);
  const [options, setOptions] = useState<HouseAssignableStudentOption[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [allocating, setAllocating] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  if (houseId !== requestHouseId) {
    setRequestHouseId(houseId);
    setStudents(null);
    setOptions([]);
    setLoadError(null);
    setSelected([]);
    setSearch("");
    setAllocating(false);
  }

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      loadHouseStudentsAction(houseId),
      allowAllocate
        ? loadHouseAssignableStudentsAction()
        : Promise.resolve({ ok: true as const, students: [] as HouseAssignableStudentOption[] }),
    ]).then(([roster, pick]) => {
      if (cancelled) return;
      if (!roster.ok) {
        setLoadError(roster.message);
        setStudents([]);
      } else {
        setStudents(roster.students);
        setLoadError(null);
      }
      if (pick.ok) setOptions(pick.students);
    });
    return () => {
      cancelled = true;
    };
  }, [houseId, allowAllocate, reloadKey]);

  async function refreshAfterAllocate() {
    const [roster, pick] = await Promise.all([
      loadHouseStudentsAction(houseId),
      allowAllocate
        ? loadHouseAssignableStudentsAction()
        : Promise.resolve({ ok: true as const, students: [] as HouseAssignableStudentOption[] }),
    ]);
    if (!roster.ok) {
      setLoadError(roster.message);
      setStudents([]);
    } else {
      setStudents(roster.students);
      setLoadError(null);
    }
    if (pick.ok) setOptions(pick.students);
  }

  const filteredOptions = useMemo(() => {
    const term = search.trim().toLowerCase();
    return options.filter((row) => {
      if (row.currentHouseId === houseId) return false;
      if (!term) return true;
      return (
        row.fullName.toLowerCase().includes(term) ||
        row.registerNumber.toLowerCase().includes(term)
      );
    });
  }, [options, search, houseId]);

  const [result, formAction, pending] = useActionState(
    async (_prev: MappingActionResult | null, formData: FormData) => {
      const next = await assignStudentsAcademicHouseAction(formData);
      if (next.ok) {
        toast.success(next.message);
        setSelected([]);
        setAllocating(false);
        await refreshAfterAllocate();
      } else {
        toast.error(academicFeedbackMessage(next.message, "Unable to allocate students."));
      }
      return next;
    },
    null,
  );

  const roster = students ?? [];

  return (
    <AcademicDialog
      title={`${houseName} · Students`}
      description={`Campus ${campusName}. Active house allocations only.`}
      size="xl"
      onClose={onClose}
      loading={students === null && loadError === null}
      error={loadError}
      onRetry={() => {
        setLoadError(null);
        setStudents(null);
        setReloadKey((key) => key + 1);
      }}
      footer={
        <>
          <Button type="button" size="compact" variant="outline" onClick={onClose}>
            Close
          </Button>
          {allowAllocate ? (
            <Button
              type="button"
              size="compact"
              onClick={() => setAllocating((open) => !open)}
              disabled={students === null}
            >
              {allocating ? "Hide allocate" : "Allocate students"}
            </Button>
          ) : null}
        </>
      }
    >
      <div className="space-y-4">
        <p className="m-0 text-[13px] text-[var(--issm-muted)]">
          {roster.length} student{roster.length === 1 ? "" : "s"} currently allocated.
        </p>
        {roster.length === 0 ? (
          <p className="text-[13px] text-[var(--issm-muted)]">No students in this house yet.</p>
        ) : (
          <ul className="max-h-56 space-y-1 overflow-y-auto rounded-md border border-[var(--issm-line)] p-2">
            {roster.map((row) => (
              <li
                key={row.assignmentId}
                className="flex flex-wrap items-baseline justify-between gap-2 rounded px-2 py-1.5 text-[13px] hover:bg-[#f7f8fb]"
              >
                <span className="font-medium text-[var(--issm-ink)]">{row.fullName}</span>
                <span className="text-[var(--issm-muted)]">{row.registerNumber}</span>
              </li>
            ))}
          </ul>
        )}

        {allowAllocate && allocating ? (
          <form
            data-issm-confirm="save"
            action={formAction}
            className="space-y-3 border-t border-[var(--issm-line)] pt-3"
          >
            <input type="hidden" name="houseId" value={houseId} />
            <input type="hidden" name="studentProfileIds" value={selected.join(",")} />
            <p className="text-[13px] font-medium text-[var(--issm-ink)]">
              Select one or more campus students to allocate (reassigns if already in another house).
            </p>
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search register number or name"
              className="h-[34px] text-[13px]"
            />
            <div className="max-h-48 space-y-1 overflow-y-auto rounded-md border border-[var(--issm-line)] p-2">
              {filteredOptions.length === 0 ? (
                <p className="px-2 py-1 text-[13px] text-[var(--issm-muted)]">No matching students.</p>
              ) : (
                filteredOptions.map((row) => {
                  const checked = selected.includes(row.studentProfileId);
                  return (
                    <label
                      key={row.studentProfileId}
                      className="flex cursor-pointer items-start gap-2 rounded px-2 py-1.5 text-[13px] hover:bg-[#f7f8fb]"
                    >
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={checked}
                        onChange={() => {
                          setSelected((prev) =>
                            checked
                              ? prev.filter((id) => id !== row.studentProfileId)
                              : [...prev, row.studentProfileId],
                          );
                        }}
                      />
                      <span>
                        <span className="font-medium text-[var(--issm-ink)]">{row.fullName}</span>
                        <span className="text-[var(--issm-muted)]"> · {row.registerNumber}</span>
                        {row.currentHouseName ? (
                          <span className="block text-[12px] text-[var(--issm-muted)]">
                            Current house: {row.currentHouseName}
                          </span>
                        ) : null}
                      </span>
                    </label>
                  );
                })
              )}
            </div>
            <label className="block text-[13px] font-medium text-[var(--issm-ink)]">
              Reason
              <Input name="reason" className="mt-1 h-[34px] text-[13px]" placeholder="Optional" />
            </label>
            {result && !result.ok ? (
              <p className="text-[13px] text-destructive">{result.message}</p>
            ) : null}
            <Button
              type="submit"
              size="compact"
              disabled={pending || selected.length === 0}
              loading={pending}
              loadingLabel="Allocating…"
            >
              Allocate {selected.length || ""} student{selected.length === 1 ? "" : "s"}
            </Button>
          </form>
        ) : null}
      </div>
    </AcademicDialog>
  );
}
