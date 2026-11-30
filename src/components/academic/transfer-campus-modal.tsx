"use client";
import { IssmPendingLabel } from "@/components/ux/issm-loader";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowRightLeft, Building2, CalendarDays, User } from "lucide-react";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import { academicFeedbackMessage, useAcademicToast } from "@/components/academic/academic-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { transferStudentCampusAction } from "@/server/actions/campus-transfer";

export const TRANSFER_CAMPUS_WARNING =
  "Changing campus moves the student's CURRENT operational ownership. Historical attendance, marks and admission records remain unchanged.";

export type TransferCampusTarget = {
  id: string;
  name: string;
  code: string;
};

function targetLabel(campus: TransferCampusTarget) {
  const name = campus.name.trim();
  const code = campus.code.trim();
  if (name && code) return `${name} (${code})`;
  return name || code || campus.id;
}

export function TransferCampusLauncher({
  studentProfileId,
  studentName,
  currentCampusLabel,
  targets,
}: {
  studentProfileId: string;
  studentName: string;
  currentCampusLabel: string;
  targets: TransferCampusTarget[];
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button type="button" size="compact" onClick={() => setOpen(true)}>
        <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden />
        Transfer Campus
      </Button>
      {open ? (
        <TransferCampusModal
          studentProfileId={studentProfileId}
          studentName={studentName}
          currentCampusLabel={currentCampusLabel}
          targets={targets}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

export function TransferCampusModal({
  studentProfileId,
  studentName,
  currentCampusLabel,
  targets,
  onClose,
}: {
  studentProfileId: string;
  studentName: string;
  currentCampusLabel: string;
  targets: TransferCampusTarget[];
  onClose: () => void;
}) {
  const router = useRouter();
  const toast = useAcademicToast();
  const [pending, startTransition] = useTransition();
  const [toCampusId, setToCampusId] = useState("");
  const [effectiveOn, setEffectiveOn] = useState("");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const trimmedReason = reason.trim();
    const trimmedNote = note.trim();
    if (!toCampusId || !/^\d{4}-\d{2}-\d{2}$/.test(effectiveOn) || !trimmedReason) {
      setError("Choose a campus, effective date, and reason.");
      return;
    }

    startTransition(async () => {
      const result = await transferStudentCampusAction({
        studentProfileId,
        toCampusId,
        effectiveOn,
        reason: trimmedReason,
        note: trimmedNote.length > 0 ? trimmedNote : null,
      });
      if (!result.ok) {
        const message = academicFeedbackMessage(
          result.message,
          "Campus transfer could not be started.",
        );
        setError(message);
        toast.error(message);
        return;
      }
      toast.success("Campus transfer started.");
      router.refresh();
      onClose();
    });
  }

  return (
    <AcademicDialog
      title="Transfer Campus"
      description="Move current operational ownership to another active campus."
      size="xl"
      onClose={onClose}
      footer={
        <Button
          type="submit"
          form="transfer-campus-form"
          size="compact"
          disabled={pending || targets.length === 0}
        >
          <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden />
          <IssmPendingLabel pending={pending} label="Transferring...">Transfer campus</IssmPendingLabel>
        </Button>
      }
    >
      <form data-issm-confirm="save" id="transfer-campus-form" onSubmit={submit} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <article className="rounded-md border border-[var(--issm-line)] bg-white p-3">
            <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--issm-muted)]">
              <User className="h-4 w-4 text-[var(--issm-navy)]" aria-hidden />
              Student
            </div>
            <p className="mt-1 text-[15px] font-semibold text-[var(--issm-ink)]">{studentName}</p>
          </article>
          <article className="rounded-md border border-[var(--issm-line)] bg-white p-3">
            <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--issm-muted)]">
              <Building2 className="h-4 w-4 text-[var(--issm-navy)]" aria-hidden />
              Current Campus
            </div>
            <p className="mt-1 text-[15px] font-semibold text-[var(--issm-ink)]">
              {currentCampusLabel}
            </p>
          </article>
        </div>

        <div
          className="flex gap-2 rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-2 text-[13px] text-[var(--issm-ink)]"
          role="note"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--issm-navy)]" aria-hidden />
          <p>{TRANSFER_CAMPUS_WARNING}</p>
        </div>

        <label className="block text-[13px] font-medium text-[var(--issm-ink)]">
          Transfer To
          <select
            value={toCampusId}
            required
            onChange={(event) => setToCampusId(event.target.value)}
            className="mt-1 h-[34px] w-full rounded-md border border-input bg-background px-3 text-[13px]"
          >
            <option value="">Select a campus</option>
            {targets.map((campus) => (
              <option key={campus.id} value={campus.id}>
                {targetLabel(campus)}
              </option>
            ))}
          </select>
        </label>
        {targets.length === 0 ? (
          <p className="text-[13px] text-[var(--issm-muted)]">
            No other active campus is available for this student.
          </p>
        ) : null}

        <label className="block text-[13px] font-medium text-[var(--issm-ink)]">
          <span className="inline-flex items-center gap-1.5">
            <CalendarDays className="h-3.5 w-3.5 text-[var(--issm-navy)]" aria-hidden />
            Effective Date
          </span>
          <Input
            type="date"
            required
            value={effectiveOn}
            onChange={(event) => setEffectiveOn(event.target.value)}
            className="mt-1 h-[34px] text-[13px]"
          />
        </label>

        <label className="block text-[13px] font-medium text-[var(--issm-ink)]">
          Reason
          <textarea
            required
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            rows={3}
            className="mt-1 w-full rounded-md border border-input bg-white px-3 py-2 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>

        <label className="block text-[13px] font-medium text-[var(--issm-ink)]">
          Note
          <textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            rows={2}
            className="mt-1 w-full rounded-md border border-input bg-white px-3 py-2 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>

        {error ? (
          <p className="text-[13px] text-destructive" role="alert">
            {error}
          </p>
        ) : null}
      </form>
    </AcademicDialog>
  );
}
