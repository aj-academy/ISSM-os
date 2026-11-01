import Link from "next/link";
import { AdmissionsSectionCard, AdmissionsStatusBadge } from "@/components/admissions/ui";
import { cn } from "@/lib/utils";

export type LeadAdmissionJourneyStep = {
  id: string;
  label: string;
  state: "complete" | "current" | "upcoming" | "not_started";
};

/**
 * Read-only contextual admissions journey for a lead.
 * Does not enforce R1 rules or invent progress — parent supplies actual states.
 */
export function LeadAdmissionJourneyPreview({
  steps,
  applicationHref,
  canConvert,
  onConvert,
}: {
  steps: LeadAdmissionJourneyStep[];
  applicationHref?: string | null;
  canConvert?: boolean;
  onConvert?: () => void;
}) {
  return (
    <AdmissionsSectionCard
      title="Admission journey"
      description="Contextual overview of this enquiry. Stages may be optional depending on programme rules."
    >
      <ol className="m-0 space-y-2 p-0">
        {steps.map((step) => (
          <li key={step.id} className="list-none">
            <div className="flex items-center justify-between gap-2 rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] px-3 py-2">
              <span className="text-[13px] font-medium text-[var(--issm-ink)]">{step.label}</span>
              <AdmissionsStatusBadge
                label={
                  step.state === "complete"
                    ? "Done"
                    : step.state === "current"
                      ? "Current"
                      : step.state === "upcoming"
                        ? "Upcoming"
                        : "Not started"
                }
                    tone={
                      step.state === "complete"
                        ? "success"
                        : step.state === "current"
                          ? "info"
                          : "neutral"
                    }
              />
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
            onClick={onConvert}
          >
            Convert to application
          </button>
        ) : (
          <p className="m-0 text-[12px] text-[var(--issm-muted)]">No application started yet.</p>
        )}
      </div>
    </AdmissionsSectionCard>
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
