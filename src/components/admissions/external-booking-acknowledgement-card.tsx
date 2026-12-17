"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import type { ExternalBookingAcknowledgement } from "@/server/services/admissions/counselling-workflow";
import { recordExternalBookingAcknowledgementAction } from "@/server/actions/admissions-counselling-workflow";

export function ExternalBookingAcknowledgementCard({
  applicationId,
  acknowledgement,
  onSaved,
}: {
  applicationId: string;
  acknowledgement: ExternalBookingAcknowledgement;
  onSaved?: () => void;
}) {
  const [remarks, setRemarks] = useState(acknowledgement.remarks ?? "");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleAcknowledge = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    if (remarks.trim().length < 5) {
      setError("Enter acknowledgement remarks (at least 5 characters).");
      return;
    }
    setSaving(true);
    const res = await recordExternalBookingAcknowledgementAction({
      applicationId,
      remarks: remarks.trim(),
    });
    setSaving(false);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    setMessage(res.message);
    onSaved?.();
  };

  return (
    <div className="space-y-3 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">External Booking Acknowledgement</h3>
          <p className="text-xs text-muted-foreground">
            Booking payment is handled externally outside ISSM-OS. Record your acknowledgement with remarks once external booking is complete so you can confirm admission directly.
          </p>
        </div>
        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
            acknowledgement.acknowledged
              ? "bg-emerald-100 text-emerald-800"
              : "bg-amber-100 text-amber-800"
          }`}
        >
          {acknowledgement.acknowledged ? "External Booking Acknowledged" : "Pending Acknowledgement"}
        </span>
      </div>

      {acknowledgement.acknowledged ? (
        <div className="rounded-md bg-muted/40 p-3 text-xs space-y-1">
          <p className="font-medium text-emerald-800">
            Acknowledged on {formatDisplayDateTime(acknowledgement.acknowledgedAt)}
          </p>
          {acknowledgement.remarks ? (
            <p className="text-muted-foreground">Remarks: {acknowledgement.remarks}</p>
          ) : null}
        </div>
      ) : (
        <form onSubmit={handleAcknowledge} className="space-y-2">
          <label className="block text-xs font-medium">
            Counsellor Acknowledgement Remarks (mandatory) *
          </label>
          <textarea
            rows={2}
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            disabled={!acknowledgement.feeDiscussionCompleted}
            placeholder={
              acknowledgement.feeDiscussionCompleted
                ? "Confirm external seat booking completion (e.g., confirmed with Accounts desk / external receipt sighted)…"
                : "Complete the Fee Discussion above before recording external booking acknowledgement."
            }
            className="w-full rounded-md border bg-background px-2.5 py-1.5 text-xs"
          />
          <Button
            type="submit"
            size="sm"
            loading={saving}
            disabled={!acknowledgement.feeDiscussionCompleted}
          >
            Acknowledge External Booking Completion
          </Button>
        </form>
      )}

      {error ? (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      ) : null}
      {message ? (
        <p role="status" className="text-xs text-emerald-700">
          {message}
        </p>
      ) : null}
    </div>
  );
}
