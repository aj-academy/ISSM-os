"use client";

import { useEffect, useId, useMemo, useState, useTransition, type FormEvent } from "react";
import { Building2, CalendarDays, Check, GraduationCap, Home, Loader2, UserRound } from "lucide-react";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import { useAcademicToast } from "@/components/academic/academic-toast";
import { Button } from "@/components/ui/button";
import { completeStudentCampusTransferAction } from "@/server/actions/campus-transfer";
import type { CampusTransferSetup } from "@/server/services/campuses/transfer-allocation";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export type CampusTransferSetupLoadResult =
  | { ok: true; setup: CampusTransferSetup }
  | { ok: false; message: string };

function formatCampusDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return value.trim() || "—";
  const month = MONTHS[Number(match[2]) - 1];
  if (!month) return value;
  return `${Number(match[3])} ${month} ${match[1]}`;
}

function display(value: string) {
  const text = value.trim();
  return text || "—";
}

function previewName(value: string | undefined) {
  const text = value?.trim() ?? "";
  return text || "Not assigned";
}

function ReadOnlyField({ label, value }: { label: string; value: string }) {
  const muted = value === "Not assigned" || value === "—";
  return (
    <div className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-2">
      <p className="text-[11px] text-[var(--issm-muted)]">{label}</p>
      <p className={muted ? "text-[13px] text-[var(--issm-muted)]" : "text-[13px] font-medium text-[var(--issm-ink)]"}>
        {value}
      </p>
    </div>
  );
}

function ChoiceField({
  id,
  label,
  value,
  onChange,
  options,
  placeholder,
  disabled = false,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { id: string; label: string }[];
  placeholder: string;
  disabled?: boolean;
}) {
  return (
    <label htmlFor={id} className="block rounded-md border border-[var(--issm-line)] bg-white px-3 py-2">
      <span className="text-[11px] text-[var(--issm-muted)]">{label}</span>
      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1 w-full cursor-pointer rounded-md border border-[var(--issm-line)] bg-white px-2 py-1.5 text-[13px] text-[var(--issm-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:bg-[#f7f8fb] disabled:text-[var(--issm-muted)]"
      >
        <option value="">{placeholder}</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function CampusTransferSetupModal({
  transferId,
  loadSetup,
  onClose,
  onCompleted,
}: {
  transferId: string;
  loadSetup: (transferId: string) => Promise<CampusTransferSetupLoadResult>;
  onClose: () => void;
  onCompleted: () => void;
}) {
  const toast = useAcademicToast();
  const yearFieldId = useId();
  const semesterFieldId = useId();
  const batchFieldId = useId();
  const sectionFieldId = useId();
  const houseFieldId = useId();
  const [pending, startTransition] = useTransition();
  const [requestKey, setRequestKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [setup, setSetup] = useState<CampusTransferSetup | null>(null);
  const [academicYearId, setAcademicYearId] = useState("");
  const [semesterId, setSemesterId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [houseId, setHouseId] = useState("");

  useEffect(() => {
    let active = true;
    void loadSetup(transferId)
      .then((result) => {
        if (!active) return;
        if (result.ok) setSetup(result.setup);
        else setLoadError(result.message);
      })
      .catch(() => {
        if (!active) return;
        setLoadError("Campus transfer setup could not be loaded.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadSetup, requestKey, transferId]);

  const batches = useMemo(() => {
    if (!setup || !academicYearId) return [];
    return setup.batches.filter((batch) => batch.academicYearId === academicYearId);
  }, [academicYearId, setup]);

  const sections = useMemo(() => {
    if (!setup || !batchId || !semesterId) return [];
    return setup.sections.filter(
      (section) => section.batchId === batchId && section.semesterId === semesterId,
    );
  }, [batchId, semesterId, setup]);

  const selectedHouse = setup?.houses.find((house) => house.id === houseId);
  const selectedSection = sections.find((section) => section.id === sectionId);
  const mentorPreview = previewName(selectedHouse?.mentorName);
  const classTeacherPreview = previewName(selectedSection?.classTeacherName);
  const canSubmit = Boolean(
    setup &&
      batches.some((batch) => batch.id === batchId) &&
      setup.semesters.some((semester) => semester.id === semesterId) &&
      sections.some((section) => section.id === sectionId) &&
      setup.houses.some((house) => house.id === houseId),
  );

  function chooseYear(value: string) {
    setSubmitError(null);
    setAcademicYearId(value);
    setBatchId("");
    setSectionId("");
  }

  function chooseSemester(value: string) {
    setSubmitError(null);
    setSemesterId(value);
    setSectionId("");
  }

  function chooseBatch(value: string) {
    setSubmitError(null);
    setBatchId(value);
    setSectionId("");
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!setup || !canSubmit || pending) return;
    setSubmitError(null);
    startTransition(async () => {
      const result = await completeStudentCampusTransferAction({
        transferId: setup.transferId,
        batchId,
        semesterId,
        sectionId,
        houseId,
      });
      if (!result.ok) {
        setSubmitError(result.message);
        toast.error(result.message);
        return;
      }
      toast.success("Student is set up in the new campus.");
      onCompleted();
    });
  }

  const studentLabel = setup
    ? setup.registerNumber
      ? `${display(setup.studentName)} (${setup.registerNumber})`
      : display(setup.studentName)
    : "—";

  return (
    <AcademicDialog
      title="Set Up in New Campus"
      description="Choose the batch, semester, section, and house for this campus."
      size="xl"
      loading={loading}
      error={loading ? null : loadError}
      onRetry={() => {
        setLoading(true);
        setLoadError(null);
        setRequestKey((value) => value + 1);
      }}
      onClose={onClose}
      beforeClose={() => !pending}
      footer={
        <Button type="submit" form="campus-transfer-setup-form" size="compact" disabled={pending || !canSubmit}>
          {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />}
          {pending ? "Setting up..." : "Complete setup"}
        </Button>
      }
    >
      {setup ? (
        <form data-issm-confirm="save" id="campus-transfer-setup-form" onSubmit={onSubmit} className="space-y-4">
          <section className="overflow-hidden rounded-md border border-[var(--issm-line)] bg-white">
            <div className="flex items-center gap-2 border-b border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-2">
              <UserRound className="h-4 w-4 text-[var(--issm-navy)]" aria-hidden />
              <h3 className="text-[13px] font-semibold text-[var(--issm-ink)]">Student</h3>
            </div>
            <div className="grid gap-2 p-3 sm:grid-cols-2">
              <ReadOnlyField label="Student" value={studentLabel} />
              <ReadOnlyField label="Previous Campus" value={display(setup.previousCampusName)} />
              <ReadOnlyField label="Current Campus" value={display(setup.currentCampusName)} />
              <ReadOnlyField label="Programme" value={display(setup.programmeName)} />
              <ReadOnlyField label="Awarding University" value={display(setup.awardingUniversityName)} />
              <ReadOnlyField label="Effective Date" value={formatCampusDate(setup.effectiveOn)} />
            </div>
          </section>

          <section className="overflow-hidden rounded-md border border-[var(--issm-line)] bg-white">
            <div className="flex items-center gap-2 border-b border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-2">
              <Building2 className="h-4 w-4 text-[var(--issm-navy)]" aria-hidden />
              <h3 className="text-[13px] font-semibold text-[var(--issm-ink)]">New campus allocation</h3>
            </div>
            <div className="grid gap-2 p-3 sm:grid-cols-2">
              <ChoiceField
                id={yearFieldId}
                label="Academic Year"
                value={academicYearId}
                onChange={chooseYear}
                placeholder="Select an academic year"
                disabled={pending}
                options={setup.academicYears.map((year) => ({ id: year.id, label: year.name }))}
              />
              <ChoiceField
                id={semesterFieldId}
                label="Semester"
                value={semesterId}
                onChange={chooseSemester}
                placeholder="Select a semester"
                disabled={pending}
                options={setup.semesters.map((semester) => ({ id: semester.id, label: semester.name }))}
              />
              <ChoiceField
                id={batchFieldId}
                label="Batch"
                value={batchId}
                onChange={chooseBatch}
                placeholder={academicYearId ? "Select a batch" : "Select an academic year first"}
                disabled={pending || !academicYearId}
                options={batches.map((batch) => ({ id: batch.id, label: batch.name }))}
              />
              <ChoiceField
                id={sectionFieldId}
                label="Section"
                value={sectionId}
                onChange={(value) => {
                  setSubmitError(null);
                  setSectionId(value);
                }}
                placeholder={
                  batchId && semesterId ? "Select a section" : "Select a semester and batch first"
                }
                disabled={pending || !batchId || !semesterId}
                options={sections.map((section) => ({ id: section.id, label: section.name }))}
              />
              <ChoiceField
                id={houseFieldId}
                label="House"
                value={houseId}
                onChange={(value) => {
                  setSubmitError(null);
                  setHouseId(value);
                }}
                placeholder="Select a house"
                disabled={pending}
                options={setup.houses.map((house) => ({ id: house.id, label: house.name }))}
              />
            </div>
            <p className="px-3 pb-3 text-[12px] text-[var(--issm-muted)]">
              <GraduationCap className="mr-1 inline h-3.5 w-3.5" aria-hidden />
              Academic year filters batches. Semester and batch together filter sections. Previous
              section, house, mentor, and class teacher are left behind.
            </p>
          </section>

          <section className="overflow-hidden rounded-md border border-[var(--issm-line)] bg-white">
            <div className="flex items-center gap-2 border-b border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-2">
              <Home className="h-4 w-4 text-[var(--issm-navy)]" aria-hidden />
              <h3 className="text-[13px] font-semibold text-[var(--issm-ink)]">Assignment preview</h3>
            </div>
            <div className="grid gap-2 p-3 sm:grid-cols-2">
              <ReadOnlyField label="Mentor preview" value={mentorPreview} />
              <ReadOnlyField label="Class Teacher preview" value={classTeacherPreview} />
            </div>
            <p className="flex items-start gap-1 px-3 pb-3 text-[12px] text-[var(--issm-muted)]">
              <CalendarDays className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              The mentor comes from the selected house. The class teacher comes from the selected
              section. Neither is stored on this allocation.
            </p>
          </section>

          {submitError ? (
            <p className="text-sm text-destructive" role="alert">
              {submitError}
            </p>
          ) : null}
        </form>
      ) : null}
    </AcademicDialog>
  );
}
