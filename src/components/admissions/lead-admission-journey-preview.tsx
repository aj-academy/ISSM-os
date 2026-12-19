"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  AdmissionsModal,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
} from "@/components/admissions/ui";
import { formatAdmissionDateTime } from "@/lib/admissions/display-datetime";
import type { LeadPreviousCounsellorHint } from "@/lib/admissions/lead-journey-hint";
import { cn } from "@/lib/utils";

export type LeadAdmissionJourneyStep = {
  id: string;
  label: string;
  state: "complete" | "current" | "upcoming" | "not_started";
};

function stateLabel(state: LeadAdmissionJourneyStep["state"]) {
  if (state === "complete") return "Done";
  if (state === "current") return "Current";
  if (state === "upcoming") return "Upcoming";
  return "Not started";
}

function stateTone(state: LeadAdmissionJourneyStep["state"]) {
  if (state === "complete") return "success" as const;
  if (state === "current") return "info" as const;
  return "neutral" as const;
}

/**
 * Compact Admission Journey summary; full stepper opens in a modal/sheet.
 * Parent supplies actual states — does not invent completion.
 */
export function LeadAdmissionJourneyPreview({
  steps,
  applicationHref,
  canConvert,
  onConvert,
  previousCounsellorHint = null,
  timeZone = null,
  className,
}: {
  steps: LeadAdmissionJourneyStep[];
  applicationHref?: string | null;
  canConvert?: boolean;
  onConvert?: () => void;
  previousCounsellorHint?: LeadPreviousCounsellorHint | null;
  timeZone?: string | null;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const current =
    steps.find((step) => step.state === "current") ??
    steps.find((step) => step.state === "complete" && step.id === "application") ??
    steps.find((step) => step.state === "complete") ??
    steps[0];
  const statusStep =
    steps.find((step) => step.state === "current") ??
    [...steps].reverse().find((step) => step.state === "complete") ??
    current;

  return (
    <>
      <AdmissionsSectionCard title="Admission Journey" className={className}>
        <div className="flex min-w-0 flex-col gap-2">
          <div className="min-w-0 space-y-1">
            <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              Current Stage
            </p>
            <p className="m-0 break-words text-sm font-semibold text-[var(--issm-ink)]">
              {current?.label ?? "Lead"}
            </p>
            <div className="pt-0.5">
              <AdmissionsStatusBadge
                label={statusStep ? stateLabel(statusStep.state) : "Not started"}
                tone={statusStep ? stateTone(statusStep.state) : "neutral"}
              />
            </div>
            {previousCounsellorHint ? (
              <p
                className="m-0 pt-1 text-[11px] text-[var(--issm-muted)]"
                data-testid="lead-journey-previous-counsellor-hint"
              >
                Previously handled by{" "}
                <span className="font-semibold text-[var(--issm-ink)]">
                  {previousCounsellorHint.previousCounsellorName}
                </span>
              </p>
            ) : null}
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="self-start"
            onClick={() => setOpen(true)}
          >
            View Journey
          </Button>
        </div>
      </AdmissionsSectionCard>

      <AdmissionsModal
        open={open}
        onClose={() => setOpen(false)}
        title="Admission Journey"
        size="md"
        footer={
          <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>
            Close
          </Button>
        }
      >
        {previousCounsellorHint ? (
          <div className="mb-3 rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] bg-[var(--issm-bg)] px-3 py-2 text-xs">
            <p className="m-0 font-semibold text-[var(--issm-ink)]">
              Previously handled by {previousCounsellorHint.previousCounsellorName}
            </p>
            <p className="m-0 mt-0.5 text-[11px] text-[var(--issm-muted)]">
              Reassigned {formatAdmissionDateTime(previousCounsellorHint.performedAt, timeZone)}
              {previousCounsellorHint.reason ? ` · ${previousCounsellorHint.reason}` : ""}
            </p>
          </div>
        ) : null}
        <ol className="m-0 space-y-2 p-0">
          {steps.map((step) => (
            <li key={step.id} className="list-none">
              <div className="flex min-w-0 items-center justify-between gap-2 rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] px-3 py-2">
                <span className="min-w-0 break-words text-[13px] font-medium text-[var(--issm-ink)]">
                  {step.label}
                </span>
                <AdmissionsStatusBadge label={stateLabel(step.state)} tone={stateTone(step.state)} />
              </div>
            </li>
          ))}
        </ol>
        <div className={cn("mt-3 flex flex-wrap gap-2")}>
          {applicationHref ? (
            <Link
              href={applicationHref}
              className="text-[13px] font-semibold text-[var(--issm-brand)] no-underline hover:underline"
            >
              Open Application
            </Link>
          ) : canConvert && onConvert ? (
            <button
              type="button"
              className="issm-adm-focus-ring cursor-pointer text-[13px] font-semibold text-[var(--issm-brand)]"
              onClick={() => {
                setOpen(false);
                onConvert();
              }}
            >
              Convert to application
            </button>
          ) : (
            <p className="m-0 text-[12px] text-[var(--issm-muted)]">No application started yet.</p>
          )}
        </div>
      </AdmissionsModal>
    </>
  );
}

export function buildLeadAdmissionJourneySteps(input: {
  hasLead: boolean;
  hasApplication: boolean;
  status: string;
}): LeadAdmissionJourneyStep[] {
  const applied = input.hasApplication;
  const converted = input.status === "CONVERTED";
  return [
    {
      id: "lead",
      label: "Lead captured",
      state: input.hasLead ? "complete" : "not_started",
    },
    {
      id: "application",
      label: "Application",
      state: applied ? "complete" : converted ? "current" : "not_started",
    },
    {
      id: "review",
      label: "Documents / eligibility",
      state: applied ? "upcoming" : "not_started",
    },
    {
      id: "selection",
      label: "Assessment / interview / offer",
      state: applied ? "upcoming" : "not_started",
    },
    {
      id: "confirm",
      label: "Confirmation / handover",
      state: converted && applied ? "current" : "not_started",
    },
  ];
}
