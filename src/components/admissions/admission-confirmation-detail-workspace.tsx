"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { ChevronDown, MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AdmissionsBackButton,
  AdmissionsDrawer,
  AdmissionsPageHeader,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
} from "@/components/admissions/ui";
import { ADMISSION_CONFIRMATION_STATUS_LABELS } from "@/types/admissions";
import { cn } from "@/lib/utils";

export type ConfirmationDetailSummary = {
  id: string;
  admissionNumber: string;
  status: keyof typeof ADMISSION_CONFIRMATION_STATUS_LABELS;
  applicantName: string;
  applicationId: string;
  applicationNumber: string;
  programmeName: string;
  intakeName: string;
  cycleName: string;
  awardingUniversity: string;
  admissionCampus: string;
  currentCampus: string;
  confirmedAtLabel: string;
  offerNumber: string;
  offerVersion: number;
  outstandingConditions: string | null;
  remarks: string | null;
  cancellationReason: string | null;
  studentProfileId: string | null;
};

export type ConfirmationTimelineEvent = {
  id: string;
  source: "confirmation" | "handover" | "transfer";
  label: string;
  at: string;
  atLabel: string;
  detail?: string | null;
};

function handoverTone(status: string | null | undefined): "success" | "warning" | "danger" | "neutral" {
  if (status === "COMPLETED") return "success";
  if (status === "FAILED" || status === "NEEDS_REVIEW") return "danger";
  if (status === "PENDING" || status === "NEEDS_RETRY") return "warning";
  return "neutral";
}

function handoverStatusLabel(status: string | null | undefined): string {
  if (status === "COMPLETED") return "Completed";
  if (status === "FAILED") return "Failed";
  if (status === "NEEDS_REVIEW") return "Needs review";
  if (status === "NEEDS_RETRY") return "Needs retry";
  if (status === "PENDING") return "Pending";
  return "Pending";
}

function MetaRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
        {label}
      </p>
      <p className="m-0 mt-0.5 break-words text-[13px] font-semibold text-[var(--issm-ink)]">
        {value || "—"}
      </p>
    </div>
  );
}

function MoreActionsMenu({
  applicationHref,
  letterHref,
  studentProfileHref,
}: {
  applicationHref: string;
  letterHref: string;
  studentProfileHref: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    function place() {
      const rect = buttonRef.current?.getBoundingClientRect();
      if (!rect) return;
      const pad = 8;
      const menuWidth = menuRef.current?.offsetWidth ?? 220;
      const menuHeight = menuRef.current?.offsetHeight ?? 160;
      const spaceBelow = window.innerHeight - rect.bottom;
      const top =
        spaceBelow < menuHeight + pad
          ? Math.max(pad, rect.top - menuHeight - 4)
          : rect.bottom + 4;
      const preferredLeft = rect.right - menuWidth;
      const left = Math.min(
        Math.max(pad, preferredLeft),
        Math.max(pad, window.innerWidth - menuWidth - pad),
      );
      setCoords({ top, left });
    }
    function onPointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (buttonRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    place();
    const raf = window.requestAnimationFrame(place);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <>
      <Button
        ref={buttonRef}
        type="button"
        size="sm"
        variant="outline"
        className="gap-1.5"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <MoreHorizontal className="h-3.5 w-3.5" aria-hidden />
        More
        <ChevronDown className="h-3.5 w-3.5" aria-hidden />
      </Button>
      {open && coords && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={menuRef}
              id={menuId}
              role="menu"
              className="fixed z-[90] min-w-[12rem] max-w-[calc(100vw-1rem)] rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] py-1 shadow-lg"
              style={{ top: coords.top, left: coords.left }}
            >
              <Link
                role="menuitem"
                href={applicationHref}
                className="block px-3 py-2.5 text-sm text-[var(--issm-ink)] no-underline hover:bg-[var(--issm-bg)]"
                onClick={() => setOpen(false)}
              >
                View application
              </Link>
              {studentProfileHref ? (
                <Link
                  role="menuitem"
                  href={studentProfileHref}
                  className="block px-3 py-2.5 text-sm text-[var(--issm-ink)] no-underline hover:bg-[var(--issm-bg)]"
                  onClick={() => setOpen(false)}
                >
                  Student profile
                </Link>
              ) : null}
              <Link
                role="menuitem"
                href={letterHref}
                className="block px-3 py-2.5 text-sm text-[var(--issm-ink)] no-underline hover:bg-[var(--issm-bg)]"
                onClick={() => setOpen(false)}
              >
                Printable letter
              </Link>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

type DrawerKind = "details" | "handover" | "transfer" | "history" | "cancel" | "letter" | null;

export function AdmissionConfirmationDetailWorkspace({
  summary,
  handoverStatus,
  timeline,
  canManageConfirmations,
  handoverPanel,
  transferPanel,
  cancellationForm,
  letterPreview,
}: {
  summary: ConfirmationDetailSummary;
  handoverStatus: string | null;
  timeline: ConfirmationTimelineEvent[];
  canManageConfirmations: boolean;
  handoverPanel: ReactNode;
  transferPanel: ReactNode | null;
  cancellationForm: ReactNode | null;
  letterPreview: ReactNode;
}) {
  const [drawer, setDrawer] = useState<DrawerKind>(null);
  const close = () => setDrawer(null);

  const sortedTimeline = useMemo(
    () =>
      [...timeline].sort((a, b) => {
        const aTime = new Date(a.at).getTime();
        const bTime = new Date(b.at).getTime();
        if (Number.isNaN(aTime) || Number.isNaN(bTime)) return 0;
        return bTime - aTime;
      }),
    [timeline],
  );

  const campusNote =
    summary.currentCampus === "Not assigned" && handoverStatus === "COMPLETED"
      ? "Handover completed, but the student profile has no operational campus yet. Admission campus on the confirmation is unchanged."
      : null;

  return (
    <div className="min-w-0 max-w-full space-y-4 overflow-x-hidden pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-2">
      <AdmissionsPageHeader
        size="compact"
        title="Admission confirmation"
        leading={<AdmissionsBackButton fallbackHref="/admissions/confirmed" />}
        status={
          <AdmissionsStatusBadge
            label={ADMISSION_CONFIRMATION_STATUS_LABELS[summary.status]}
            tone={summary.status === "CANCELLED" ? "danger" : "success"}
          />
        }
        actions={
          <MoreActionsMenu
            applicationHref={`/admissions/applications/${summary.applicationId}`}
            letterHref={`/admissions/confirmed/${summary.id}/letter`}
            studentProfileHref={
              summary.studentProfileId
                ? `/academics/admin/students/${summary.studentProfileId}`
                : null
            }
          />
        }
      />

      <AdmissionsSectionCard
        title={summary.applicantName}
        description={`${summary.admissionNumber} · ${summary.programmeName}`}
        actions={
          <Button type="button" size="sm" variant="outline" onClick={() => setDrawer("details")}>
            View full details
          </Button>
        }
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          <MetaRow label="Admission ID" value={summary.admissionNumber} />
          <MetaRow
            label="Status"
            value={ADMISSION_CONFIRMATION_STATUS_LABELS[summary.status]}
          />
          <MetaRow label="Programme" value={summary.programmeName} />
          <MetaRow label="Campus" value={summary.admissionCampus} />
          <MetaRow label="Confirmed" value={summary.confirmedAtLabel} />
          <MetaRow label="Application" value={summary.applicationNumber} />
        </div>
      </AdmissionsSectionCard>

      <AdmissionsSectionCard
        title="Student handover"
        description={`Student Handover — ${handoverStatusLabel(handoverStatus)}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <AdmissionsStatusBadge
              label={handoverStatusLabel(handoverStatus)}
              tone={handoverTone(handoverStatus)}
            />
            <Button type="button" size="sm" variant="outline" onClick={() => setDrawer("handover")}>
              View details
            </Button>
          </div>
        }
      >
        <p className="m-0 text-[13px] text-[var(--issm-muted)]">
          Profile, user linkage, academic enrollment, and retry actions open in the details panel.
        </p>
      </AdmissionsSectionCard>

      {transferPanel ? (
        <AdmissionsSectionCard
          title="Campus transfer"
          description={`Current · ${summary.currentCampus}`}
          actions={
            <Button type="button" size="sm" variant="outline" onClick={() => setDrawer("transfer")}>
              Manage transfer
            </Button>
          }
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <MetaRow label="Admission campus" value={summary.admissionCampus} />
            <MetaRow label="Current campus" value={summary.currentCampus} />
          </div>
          {campusNote ? (
            <p className="m-0 mt-3 rounded-md border border-amber-700/30 bg-amber-50 px-3 py-2 text-[12px] text-amber-950">
              {campusNote}
            </p>
          ) : null}
        </AdmissionsSectionCard>
      ) : null}

      <AdmissionsSectionCard
        title="Activity history"
        description={`${sortedTimeline.length} recorded event${sortedTimeline.length === 1 ? "" : "s"}`}
        actions={
          <Button type="button" size="sm" variant="outline" onClick={() => setDrawer("history")}>
            View history
          </Button>
        }
      >
        <p className="m-0 text-[13px] text-[var(--issm-muted)]">
          Confirmation, handover, enrollment, and campus transfer events.
        </p>
      </AdmissionsSectionCard>

      <AdmissionsSectionCard
        title="Letter"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setDrawer("letter")}>
              Preview letter
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href={`/admissions/confirmed/${summary.id}/letter`}>Open printable</Link>
            </Button>
          </div>
        }
      >
        <p className="m-0 text-[13px] text-[var(--issm-muted)]">
          Durable confirmation letter snapshot.
        </p>
      </AdmissionsSectionCard>

      {canManageConfirmations && summary.status === "CONFIRMED" && cancellationForm ? (
        <section className="rounded-xl border border-red-700/35 bg-red-50/50 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="m-0 text-[14px] font-bold text-red-900">Danger zone</h2>
              <p className="m-0 mt-1 text-[12px] text-red-900/80">
                Soft-cancels this confirmation. After student handover, Academic Enrollment is
                closed explicitly while Student identity and history are preserved.
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="border-red-700/40 text-red-900"
              onClick={() => setDrawer("cancel")}
            >
              Cancel admission
            </Button>
          </div>
        </section>
      ) : null}

      <AdmissionsDrawer
        open={drawer === "details"}
        onClose={close}
        onBack={close}
        title="Full confirmation details"
        backLabel="Close details"
        wide
      >
        <div className="space-y-3 pb-8">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <MetaRow label="Admission ID" value={summary.admissionNumber} />
            <MetaRow
              label="Status"
              value={ADMISSION_CONFIRMATION_STATUS_LABELS[summary.status]}
            />
            <MetaRow label="Applicant" value={summary.applicantName} />
            <MetaRow label="Application" value={summary.applicationNumber} />
            <MetaRow label="Programme" value={summary.programmeName} />
            <MetaRow label="Intake" value={summary.intakeName} />
            <MetaRow label="Cycle" value={summary.cycleName} />
            <MetaRow label="Awarding university" value={summary.awardingUniversity} />
            <MetaRow label="Admission campus" value={summary.admissionCampus} />
            <MetaRow label="Confirmed" value={summary.confirmedAtLabel} />
            <MetaRow
              label="Offer"
              value={`${summary.offerNumber} (v${summary.offerVersion})`}
            />
          </div>
          {summary.outstandingConditions ? (
            <MetaRow label="Outstanding conditions" value={summary.outstandingConditions} />
          ) : null}
          {summary.remarks ? <MetaRow label="Remarks" value={summary.remarks} /> : null}
          {summary.cancellationReason ? (
            <MetaRow label="Cancellation reason" value={summary.cancellationReason} />
          ) : null}
        </div>
      </AdmissionsDrawer>

      <AdmissionsDrawer
        open={drawer === "handover"}
        onClose={close}
        onBack={close}
        title="Student handover"
        backLabel="Close handover"
        wide
      >
        <div className="pb-8 [&_section]:border-0 [&_section]:shadow-none [&_section]:p-0">
          {handoverPanel}
        </div>
      </AdmissionsDrawer>

      <AdmissionsDrawer
        open={drawer === "transfer"}
        onClose={close}
        onBack={close}
        title="Campus transfer"
        backLabel="Close transfer"
        wide
      >
        <div className="pb-8 [&_section]:border-0 [&_section]:shadow-none [&_section]:p-0">
          {transferPanel}
        </div>
      </AdmissionsDrawer>

      <AdmissionsDrawer
        open={drawer === "history"}
        onClose={close}
        onBack={close}
        title="Activity history"
        backLabel="Close history"
      >
        <ul className="m-0 space-y-3 p-0 pb-8">
          {sortedTimeline.map((event) => (
            <li
              key={`${event.source}-${event.id}`}
              className="list-none border-b border-[var(--issm-line)] pb-3"
            >
              <p className="m-0 text-[13px] font-semibold text-[var(--issm-ink)]">{event.label}</p>
              <p className="m-0 mt-1 text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">
                {event.source}
              </p>
              <p className="m-0 mt-1 text-[12px] text-[var(--issm-muted)]">
                {event.atLabel}
                {event.detail ? ` · ${event.detail}` : ""}
              </p>
            </li>
          ))}
          {sortedTimeline.length === 0 ? (
            <li className="list-none text-[13px] text-[var(--issm-muted)]">No events recorded.</li>
          ) : null}
        </ul>
      </AdmissionsDrawer>

      <AdmissionsDrawer
        open={drawer === "letter"}
        onClose={close}
        onBack={close}
        title="Letter preview"
        backLabel="Close letter"
        wide
      >
        <div className="pb-8">{letterPreview}</div>
      </AdmissionsDrawer>

      <AdmissionsDrawer
        open={drawer === "cancel"}
        onClose={close}
        onBack={close}
        title="Cancel admission"
        backLabel="Close cancellation"
      >
        <div className="space-y-3 pb-8">
          <p className={cn("m-0 rounded-md border border-red-700/30 bg-red-50 px-3 py-2 text-[13px] text-red-950")}>
            This action soft-cancels the confirmation. Confirmations already handed over keep
            Student identity and close Academic Enrollment through the existing workflow.
          </p>
          {cancellationForm}
        </div>
      </AdmissionsDrawer>
    </div>
  );
}
