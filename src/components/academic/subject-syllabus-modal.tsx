"use client";

import { useEffect, useState, useTransition } from "react";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import {
  academicFeedbackMessage,
  useAcademicToast,
} from "@/components/academic/academic-toast";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  loadSubjectSyllabusAction,
  saveSubjectSyllabusAction,
} from "@/server/actions/subject-syllabus";
import type { SyllabusUnitDto } from "@/server/services/academic-masters/syllabus";

type UnitDraft = {
  unitNumber: number;
  title: string;
  topicsText: string;
  teachingHours: string;
};

function emptyUnit(n: number): UnitDraft {
  return { unitNumber: n, title: "", topicsText: "", teachingHours: "" };
}

export function SubjectSyllabusModal({
  subjectId,
  subjectName,
  subjectCode,
  programmeLabel,
  semesterLabel,
  onClose,
  onSaved,
}: {
  subjectId: string;
  subjectName: string;
  subjectCode: string;
  programmeLabel?: string;
  semesterLabel?: string;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const toast = useAcademicToast();
  const { ask } = useGuardedMutation();
  const [pending, startTransition] = useTransition();
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [hadExisting, setHadExisting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [overview, setOverview] = useState("");
  const [units, setUnits] = useState<UnitDraft[]>([emptyUnit(1)]);

  useEffect(() => {
    let cancelled = false;
    void loadSubjectSyllabusAction(subjectId).then((result) => {
      if (cancelled) return;
      if (!result.ok) {
        setError(academicFeedbackMessage(result.message, "Unable to load syllabus."));
        setLoading(false);
        return;
      }
      if (result.data) {
        setHadExisting(true);
        setOverview(result.data.overview ?? "");
        setUnits(
          result.data.units.length > 0
            ? result.data.units.map((unit: SyllabusUnitDto) => ({
                unitNumber: unit.unitNumber,
                title: unit.title,
                topicsText: unit.topics.join("\n"),
                teachingHours: unit.teachingHours == null ? "" : String(unit.teachingHours),
              }))
            : [emptyUnit(1)],
        );
        setEditing(true);
      } else {
        setHadExisting(false);
        setEditing(false);
      }
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [subjectId]);

  async function save() {
    if (pending) return;
    setError(null);
    const accepted = await ask("SAVE", {
      title: "Save this syllabus?",
      message: "Are you sure you want to save these changes?",
      confirmLabel: "Save",
    });
    if (!accepted) return;
    const formData = new FormData();
    formData.set("subjectId", subjectId);
    formData.set("overview", overview);
    formData.set(
      "unitsJson",
      JSON.stringify(
        units.map((unit, index) => ({
          unitNumber: unit.unitNumber || index + 1,
          title: unit.title,
          topics: unit.topicsText
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean),
          teachingHours: unit.teachingHours === "" ? null : Number(unit.teachingHours),
        })),
      ),
    );
    startTransition(async () => {
      const result = await saveSubjectSyllabusAction(formData);
      if (!result.ok) {
        const message = academicFeedbackMessage(
          result.message,
          "Unable to save syllabus. Please try again.",
        );
        setError(message);
        toast.error(message);
        return;
      }
      toast.success(
        result.message ||
          (hadExisting ? "Syllabus updated successfully." : "Syllabus saved successfully."),
      );
      if (onSaved) onSaved();
      else onClose();
    });
  }

  return (
    <AcademicDialog
      title="Syllabus"
      size="workspace"
      onClose={onClose}
      footer={
        <>
          <Button type="button" size="compact" variant="outline" onClick={onClose} disabled={pending}>
            Close
          </Button>
          {editing ? (
            <Button type="button" size="compact" onClick={save} disabled={pending || loading} loading={pending} loadingLabel="Saving...">
              Save syllabus
            </Button>
          ) : null}
        </>
      }
    >
      <div className="space-y-4">
        <div className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-2 text-[13px]">
          <p className="font-semibold text-[var(--issm-ink)]">
            {subjectName} <span className="font-normal text-[var(--issm-muted)]">({subjectCode})</span>
          </p>
          <p className="mt-0.5 text-[var(--issm-muted)]">
            {[programmeLabel, semesterLabel].filter(Boolean).join(" · ") || "Subject syllabus"}
          </p>
        </div>

        {loading ? <p className="text-sm text-muted-foreground">Loading syllabus…</p> : null}
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}

        {!loading && !editing ? (
          <div className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-4 py-6 text-center">
            <p className="text-[14px] font-medium text-[var(--issm-ink)]">
              No syllabus has been configured yet.
            </p>
            <Button type="button" size="compact" className="mt-3" onClick={() => setEditing(true)}>
              Add Syllabus
            </Button>
          </div>
        ) : null}

        {!loading && editing ? (
          <>
            <label className="block space-y-1 text-[13px]">
              <span className="font-medium">Overview</span>
              <textarea
                value={overview}
                onChange={(event) => setOverview(event.target.value)}
                rows={4}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                placeholder="Brief course overview"
              />
            </label>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-[14px] font-semibold">Units / Modules</h3>
                <Button
                  type="button"
                  size="compact"
                  variant="outline"
                  onClick={() => setUnits((prev) => [...prev, emptyUnit(prev.length + 1)])}
                >
                  Add unit
                </Button>
              </div>
              {units.map((unit, index) => (
                <div key={index} className="space-y-2 rounded-md border border-[var(--issm-line)] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[13px] font-semibold">Unit {index + 1}</p>
                    <div className="flex gap-1">
                      <Button
                        type="button"
                        size="compact"
                        variant="ghost"
                        disabled={index === 0}
                        onClick={() =>
                          setUnits((prev) => {
                            const next = [...prev];
                            [next[index - 1], next[index]] = [next[index], next[index - 1]];
                            return next.map((row, i) => ({ ...row, unitNumber: i + 1 }));
                          })
                        }
                      >
                        Up
                      </Button>
                      <Button
                        type="button"
                        size="compact"
                        variant="ghost"
                        disabled={index === units.length - 1}
                        onClick={() =>
                          setUnits((prev) => {
                            const next = [...prev];
                            [next[index], next[index + 1]] = [next[index + 1], next[index]];
                            return next.map((row, i) => ({ ...row, unitNumber: i + 1 }));
                          })
                        }
                      >
                        Down
                      </Button>
                      <Button
                        type="button"
                        size="compact"
                        variant="ghost"
                        disabled={units.length <= 1}
                        onClick={() =>
                          setUnits((prev) =>
                            prev
                              .filter((_, i) => i !== index)
                              .map((row, i) => ({ ...row, unitNumber: i + 1 })),
                          )
                        }
                      >
                        Remove
                      </Button>
                    </div>
                  </div>
                  <Input
                    value={unit.title}
                    onChange={(event) =>
                      setUnits((prev) =>
                        prev.map((row, i) =>
                          i === index ? { ...row, title: event.target.value } : row,
                        ),
                      )
                    }
                    placeholder="Unit title"
                  />
                  <textarea
                    value={unit.topicsText}
                    onChange={(event) =>
                      setUnits((prev) =>
                        prev.map((row, i) =>
                          i === index ? { ...row, topicsText: event.target.value } : row,
                        ),
                      )
                    }
                    rows={3}
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    placeholder="Topics (one per line)"
                  />
                  <Input
                    type="number"
                    min={0}
                    value={unit.teachingHours}
                    onChange={(event) =>
                      setUnits((prev) =>
                        prev.map((row, i) =>
                          i === index ? { ...row, teachingHours: event.target.value } : row,
                        ),
                      )
                    }
                    placeholder="Teaching hours (optional)"
                  />
                </div>
              ))}
            </div>
          </>
        ) : null}
      </div>
    </AcademicDialog>
  );
}
