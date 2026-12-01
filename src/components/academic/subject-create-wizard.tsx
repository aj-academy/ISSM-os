"use client";

import { useMemo, useState, useTransition } from "react";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import {
  academicFeedbackMessage,
  useAcademicToast,
} from "@/components/academic/academic-toast";
import { Field } from "@/components/academic/fields";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createSubjectAction } from "@/server/actions/academic-masters";
import { saveSubjectSyllabusAction } from "@/server/actions/subject-syllabus";
import type { MasterOption } from "@/types/academic-masters";

type UnitDraft = {
  unitNumber: number;
  title: string;
  topicsText: string;
  teachingHours: string;
};

function emptyUnit(n: number): UnitDraft {
  return { unitNumber: n, title: "", topicsText: "", teachingHours: "" };
}

type Options = {
  programmes: Array<MasterOption & { code?: string }>;
  semesters: Array<MasterOption & { programmeId: string; sequenceNo?: number }>;
};

export function SubjectCreateWizard({
  options,
  onClose,
  onSuccess,
}: {
  options: Options;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const toast = useAcademicToast();
  const { ask } = useGuardedMutation();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [programmeId, setProgrammeId] = useState("");
  const [semesterId, setSemesterId] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [overview, setOverview] = useState("");
  const [units, setUnits] = useState<UnitDraft[]>([emptyUnit(1)]);

  const semesters = useMemo(
    () => options.semesters.filter((row) => !programmeId || row.programmeId === programmeId),
    [options.semesters, programmeId],
  );
  const programmeLabel = options.programmes.find((row) => row.id === programmeId)?.label ?? "—";
  const semesterLabel = semesters.find((row) => row.id === semesterId)?.label ?? "—";

  const syllabusConfigured = useMemo(() => {
    if (overview.trim()) return true;
    return units.some((unit) => unit.title.trim() || unit.topicsText.trim());
  }, [overview, units]);

  const totalHours = useMemo(() => {
    let sum = 0;
    let any = false;
    for (const unit of units) {
      if (unit.teachingHours === "") continue;
      const n = Number(unit.teachingHours);
      if (!Number.isFinite(n)) continue;
      any = true;
      sum += n;
    }
    return any ? sum : null;
  }, [units]);

  function validateStep1() {
    if (!programmeId) return "Select a programme.";
    if (!code.trim()) return "Enter a subject code.";
    if (!name.trim()) return "Enter a subject name.";
    return null;
  }

  function goNext() {
    setError(null);
    if (step === 1) {
      const message = validateStep1();
      if (message) {
        setError(message);
        return;
      }
      setStep(2);
      return;
    }
    if (step === 2) setStep(3);
  }

  async function save() {
    if (pending) return;
    setError(null);
    const message = validateStep1();
    if (message) {
      setError(message);
      setStep(1);
      return;
    }
    const accepted = await ask("SAVE", {
      title: "Save this subject?",
      message: "Are you sure you want to save these changes?",
      confirmLabel: "Save",
    });
    if (!accepted) return;
    startTransition(async () => {
      const formData = new FormData();
      formData.set("programmeId", programmeId);
      if (semesterId) formData.set("semesterId", semesterId);
      formData.set("code", code.trim());
      formData.set("name", name.trim());
      const created = await createSubjectAction(formData);
      if (!created.ok) {
        const message = academicFeedbackMessage(
          created.message,
          "Unable to create subject. Please try again.",
        );
        setError(message);
        toast.error(message);
        setStep(1);
        return;
      }
      let withSyllabus = false;
      if (syllabusConfigured && created.id) {
        const unitsPayload = units
          .map((unit, index) => ({
            unitNumber: unit.unitNumber || index + 1,
            title: unit.title.trim() || `Unit ${index + 1}`,
            topics: unit.topicsText
              .split("\n")
              .map((line) => line.trim())
              .filter(Boolean),
            teachingHours: unit.teachingHours === "" ? null : Number(unit.teachingHours),
          }))
          .filter((unit) => unit.title || unit.topics.length > 0 || overview.trim());
        if (overview.trim() || unitsPayload.length > 0) {
          const syllabusForm = new FormData();
          syllabusForm.set("subjectId", created.id);
          syllabusForm.set("overview", overview);
          syllabusForm.set("unitsJson", JSON.stringify(unitsPayload.length > 0 ? unitsPayload : []));
          const syllabusResult = await saveSubjectSyllabusAction(syllabusForm);
          if (!syllabusResult.ok) {
            const message = academicFeedbackMessage(
              syllabusResult.message,
              "Subject was created, but syllabus could not be saved.",
            );
            setError(message);
            toast.warning(message);
            onSuccess();
            return;
          }
          withSyllabus = true;
        }
      }
      toast.success(
        withSyllabus
          ? "Subject and syllabus created successfully."
          : "Subject created successfully.",
      );
      onSuccess();
    });
  }

  return (
    <AcademicDialog
      title="Add Subject"
      size="workspace"
      onClose={onClose}
      footer={
        <>
          {step > 1 ? (
            <Button
              type="button"
              size="compact"
              variant="outline"
              disabled={pending}
              onClick={() => {
                setError(null);
                setStep((prev) => (prev === 3 ? 2 : 1));
              }}
            >
              Back
            </Button>
          ) : (
            <Button type="button" size="compact" variant="outline" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
          )}
          {step < 3 ? (
            <Button type="button" size="compact" onClick={goNext} disabled={pending}>
              Continue
            </Button>
          ) : (
            <Button type="button" size="compact" onClick={save} disabled={pending} loading={pending} loadingLabel="Saving...">
              Save Subject
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <ol className="flex flex-wrap gap-2 text-[12px]">
          {[
            { n: 1 as const, label: "Subject Details" },
            { n: 2 as const, label: "Syllabus" },
            { n: 3 as const, label: "Review & Save" },
          ].map((item) => (
            <li
              key={item.n}
              className={`rounded-md px-2 py-1 ${
                step === item.n
                  ? "bg-primary text-primary-foreground"
                  : step > item.n
                    ? "bg-[#e8eef8] text-[var(--issm-ink)]"
                    : "bg-[#f0f2f6] text-[var(--issm-muted)]"
              }`}
            >
              {item.n}. {item.label}
            </li>
          ))}
        </ol>

        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}

        {step === 1 ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field name="programmeId" label="Programme">
              <select
                id="programmeId"
                value={programmeId}
                onChange={(event) => {
                  setProgrammeId(event.target.value);
                  setSemesterId("");
                }}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">Select…</option>
                {options.programmes.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field name="semesterId" label="Semester">
              <select
                id="semesterId"
                value={semesterId}
                onChange={(event) => setSemesterId(event.target.value)}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">Select…</option>
                {semesters.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field name="code" label="Subject code">
              <Input id="code" value={code} onChange={(event) => setCode(event.target.value)} />
            </Field>
            <Field name="name" label="Subject name">
              <Input id="name" value={name} onChange={(event) => setName(event.target.value)} />
            </Field>
            <p className="sm:col-span-2 text-[12px] text-[var(--issm-muted)]">
              Status will be Active. Syllabus is optional on the next step.
            </p>
          </div>
        ) : null}

        {step === 2 ? (
          <div className="space-y-3">
            <p className="text-[13px] text-[var(--issm-muted)]">
              Optional. You can save the subject now and add a syllabus later from Subject Actions.
            </p>
            <label className="block space-y-1 text-[13px]">
              <span className="font-medium">Syllabus overview</span>
              <textarea
                value={overview}
                onChange={(event) => setOverview(event.target.value)}
                rows={3}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                placeholder="Brief course overview (optional)"
              />
            </label>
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
                          prev.length <= 1
                            ? prev
                            : prev
                                .filter((_, i) => i !== index)
                                .map((row, i) => ({ ...row, unitNumber: i + 1 })),
                        )
                      }
                    >
                      Remove
                    </Button>
                  </div>
                </div>
                <input
                  value={unit.title}
                  onChange={(event) =>
                    setUnits((prev) =>
                      prev.map((row, i) => (i === index ? { ...row, title: event.target.value } : row)),
                    )
                  }
                  placeholder="Unit title"
                  className="h-9 w-full rounded-md border border-input px-3 text-sm"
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
                  rows={2}
                  placeholder="Topics (one per line)"
                  className="w-full rounded-md border border-input px-3 py-2 text-sm"
                />
                <input
                  value={unit.teachingHours}
                  onChange={(event) =>
                    setUnits((prev) =>
                      prev.map((row, i) =>
                        i === index ? { ...row, teachingHours: event.target.value } : row,
                      ),
                    )
                  }
                  placeholder="Teaching hours (optional)"
                  inputMode="numeric"
                  className="h-9 w-full rounded-md border border-input px-3 text-sm sm:max-w-[200px]"
                />
              </div>
            ))}
          </div>
        ) : null}

        {step === 3 ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-md border border-[var(--issm-line)] p-3 text-[13px]">
              <p className="font-semibold">Subject</p>
              <p className="mt-2">
                <span className="text-[var(--issm-muted)]">Name</span>
                <br />
                {name || "—"}
              </p>
              <p className="mt-2">
                <span className="text-[var(--issm-muted)]">Code</span>
                <br />
                {code || "—"}
              </p>
              <p className="mt-2">
                <span className="text-[var(--issm-muted)]">Programme</span>
                <br />
                {programmeLabel}
              </p>
              <p className="mt-2">
                <span className="text-[var(--issm-muted)]">Semester</span>
                <br />
                {semesterLabel}
              </p>
              <p className="mt-2">
                <span className="text-[var(--issm-muted)]">Status</span>
                <br />
                Active
              </p>
            </div>
            <div className="rounded-md border border-[var(--issm-line)] p-3 text-[13px]">
              <p className="font-semibold">Syllabus</p>
              <p className="mt-2">
                <span className="text-[var(--issm-muted)]">Status</span>
                <br />
                {syllabusConfigured ? "Configured" : "Not Set"}
              </p>
              <p className="mt-2">
                <span className="text-[var(--issm-muted)]">Overview</span>
                <br />
                {overview.trim() || "—"}
              </p>
              <p className="mt-2">
                <span className="text-[var(--issm-muted)]">Units</span>
                <br />
                {syllabusConfigured
                  ? units.filter((u) => u.title.trim() || u.topicsText.trim()).length || units.length
                  : 0}
              </p>
              <p className="mt-2">
                <span className="text-[var(--issm-muted)]">Total teaching hours</span>
                <br />
                {totalHours == null ? "—" : totalHours}
              </p>
            </div>
          </div>
        ) : null}
      </div>
    </AcademicDialog>
  );
}
