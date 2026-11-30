"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { AdmissionsModal, AdmissionsStatusBadge } from "@/components/admissions/ui";
import { IssmLoader } from "@/components/ux/issm-loader";
import type { AssessmentMonitoringDossier } from "@/lib/admissions/assessment-monitoring";
import {
  getAssessmentMonitoringDossierAction,
  getSecureMonitoringSnapshotUrlAction,
} from "@/server/actions/admissions-assessment-monitoring";

function formatWhen(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return formatDisplayDateTime(date);
}

function ConsentBadge({ status }: { status: AssessmentMonitoringDossier["consentStatus"] }) {
  const label =
    status === "GRANTED"
      ? "Consent granted"
      : status === "DENIED"
        ? "Consent denied"
        : status === "NOT_REQUIRED"
          ? "Camera not required"
          : "Consent unknown";
  return <AdmissionsStatusBadge label={label} />;
}

export function AssessmentMonitoringModal({
  attemptId,
  open,
  onClose,
  mode = "auto",
}: {
  attemptId: string | null;
  open: boolean;
  onClose: () => void;
  mode?: "auto" | "summary" | "review";
}) {
  const [pending, startTransition] = useTransition();
  const [dossier, setDossier] = useState<AssessmentMonitoringDossier | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeImage, setActiveImage] = useState<{ id: string; url: string } | null>(null);
  const loadToken = open && attemptId ? attemptId : null;

  useEffect(() => {
    if (!loadToken) return;
    let cancelled = false;
    startTransition(async () => {
      const result = await getAssessmentMonitoringDossierAction(loadToken);
      if (cancelled) return;
      if (!result.ok || !("dossier" in result) || !result.dossier) {
        setError(result.ok ? "Monitoring evidence was not found." : result.message);
        setDossier(null);
        setActiveImage(null);
        return;
      }
      setError(null);
      setActiveImage(null);
      setDossier(result.dossier);
    });
    return () => {
      cancelled = true;
    };
  }, [loadToken]);

  const openSnapshot = (snapshotId: string) => {
    startTransition(async () => {
      const result = await getSecureMonitoringSnapshotUrlAction(snapshotId);
      if (!result.ok || !("url" in result) || !result.url) {
        setError(result.ok ? "The image link could not be created." : result.message);
        return;
      }
      setActiveImage({ id: snapshotId, url: result.url });
    });
  };

  const summaryOnly =
    mode === "summary" ||
    (mode === "auto" && dossier != null && !dossier.capabilities.canReviewEvidence);
  const title = summaryOnly ? "Monitoring Summary" : "View Monitoring";

  return (
    <AdmissionsModal
      open={open}
      onClose={onClose}
      title={title}
      description="Monitoring signals are evidence only. They do not change the official result."
      size="lg"
      footer={
        <Button type="button" variant="outline" onClick={onClose}>
          Close
        </Button>
      }
    >
      {pending && !dossier ? (
        <IssmLoader variant="section" label="Loading…" className="min-h-[12rem]" />
      ) : null}
      {error ? (
        <p className="text-sm text-red-700" role="alert">
          {error}
        </p>
      ) : null}
      {dossier ? (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                Assessment
              </p>
              <p className="font-semibold">{dossier.testTitle}</p>
              {dossier.testCode ? (
                <p className="font-mono text-xs text-[var(--issm-muted)]">{dossier.testCode}</p>
              ) : null}
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                Attempt
              </p>
              <p className="font-semibold">{dossier.attemptStatus}</p>
              {dossier.officialResultVisible ? (
                <p className="text-sm">
                  Official result: <strong>{dossier.officialResult}</strong>
                  {dossier.officialScore != null
                    ? ` · ${dossier.officialScore}/${dossier.officialMaxScore ?? "—"}`
                    : ""}
                </p>
              ) : (
                <p className="text-sm text-[var(--issm-muted)]">No official result shown yet.</p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <ConsentBadge status={dossier.consentStatus} />
            <span className="text-sm text-[var(--issm-muted)]">
              Consent time: {formatWhen(dossier.consentAt)}
            </span>
            <span className="text-sm text-[var(--issm-muted)]">
              Events: {dossier.eventCount} · Warnings: {dossier.warningCount}
            </span>
          </div>

          {dossier.applicationId ? (
            <p className="text-sm">
              <Link
                className="font-medium underline"
                href={`/admissions/applications/${dossier.applicationId}`}
              >
                View assessment application
              </Link>
              {" · "}
              <Link
                className="font-medium underline"
                href={`/admissions/assessments/attempts/${dossier.attemptId}`}
              >
                Open attempt review
              </Link>
            </p>
          ) : null}

          {!summaryOnly && dossier.capabilities.canReviewEvidence ? (
            <section className="space-y-2">
              <h3 className="text-sm font-semibold">Event timeline</h3>
              {dossier.events.length === 0 ? (
                <p className="text-sm text-[var(--issm-muted)]">No monitoring events recorded.</p>
              ) : (
                <ol className="max-h-56 space-y-2 overflow-y-auto rounded border border-[var(--issm-border)] p-3 text-sm">
                  {dossier.events.map((event) => (
                    <li key={event.id} className="flex flex-wrap justify-between gap-2">
                      <span>{event.label}</span>
                      <span className="text-[var(--issm-muted)]">{formatWhen(event.occurredAt)}</span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          ) : null}

          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Webcam evidence</h3>
            {dossier.evidenceState === "HIDDEN" ? (
              <p className="text-sm text-[var(--issm-muted)]">
                Webcam snapshots are hidden for this role. The monitoring summary above remains available.
              </p>
            ) : null}
            {dossier.evidenceState === "NONE" ? (
              <p className="text-sm text-[var(--issm-muted)]">No webcam stills were stored for this attempt.</p>
            ) : null}
            {dossier.evidenceState === "EXPIRED" ? (
              <p className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
                Evidence Expired. Snapshot images are no longer available after the 10-day retention period.
                Permitted monitoring logs are preserved.
                {dossier.evidenceExpiresAt
                  ? ` Last expiry: ${formatWhen(dossier.evidenceExpiresAt)}.`
                  : ""}
              </p>
            ) : null}
            {dossier.evidenceState === "AVAILABLE" ? (
              <div className="space-y-3">
                <p className="text-xs text-[var(--issm-muted)]">
                  Images open through a short-lived authorized link. Storage paths are never shown.
                  Expires {formatWhen(dossier.evidenceExpiresAt)}.
                </p>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {dossier.snapshots
                    .filter((snapshot) => !snapshot.expired)
                    .map((snapshot) => (
                      <button
                        key={snapshot.id}
                        type="button"
                        className="rounded border border-[var(--issm-border)] p-3 text-left text-sm hover:border-[var(--issm-brand)]"
                        onClick={() => openSnapshot(snapshot.id)}
                      >
                        <p className="font-medium">Capture {formatWhen(snapshot.capturedAt)}</p>
                        <p className="text-xs text-[var(--issm-muted)]">
                          {snapshot.consentCaptured ? "Consent still" : "Monitoring still"}
                        </p>
                      </button>
                    ))}
                </div>
                {activeImage ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={activeImage.url}
                    alt="Authorized monitoring snapshot"
                    className="max-h-80 w-full rounded border border-[var(--issm-border)] object-contain bg-black"
                  />
                ) : null}
              </div>
            ) : null}
          </section>
        </div>
      ) : null}
    </AdmissionsModal>
  );
}

export function AssessmentMonitoringLaunchButton({
  attemptId,
  label = "View Monitoring",
  variant = "outline",
}: {
  attemptId: string;
  label?: string;
  variant?: "outline" | "default" | "ghost";
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" size="sm" variant={variant} onClick={() => setOpen(true)}>
        {label}
      </Button>
      <AssessmentMonitoringModal
        attemptId={open ? attemptId : null}
        open={open}
        onClose={() => setOpen(false)}
      />
    </>
  );
}
