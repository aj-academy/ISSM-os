"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  markOfferPhysicallyPrintedAction,
  recordPhysicalOfferAcceptanceAction,
} from "@/server/actions/admissions-counselling-workflow";

export function UnifiedCounsellingOfferCard({
  applicationId,
  offerId,
  offerNumber,
  offerStatus,
  canConfirmDirectly,
}: {
  applicationId: string;
  offerId: string | null;
  offerNumber: string | null;
  offerStatus: string | null;
  canConfirmDirectly: boolean;
}) {
  const [remarks, setRemarks] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handlePhysicalAccept = async () => {
    if (!offerId) return;
    setError(null);
    setMessage(null);
    if (remarks.trim().length < 5) {
      setError("Enter mandatory physical acceptance remarks (at least 5 characters).");
      return;
    }
    setBusy(true);
    const res = await recordPhysicalOfferAcceptanceAction({
      offerId,
      applicationId,
      remarks: remarks.trim(),
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    setMessage(res.message);
    setRemarks("");
  };

  const handlePrint = async () => {
    if (!offerId) return;
    await markOfferPhysicallyPrintedAction({ offerId, applicationId });
    window.open(`/admissions/offers/${offerId}/letter`, "_blank", "noopener,noreferrer");
  };

  return (
    <div className="space-y-3 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">Offer Issuance, Physical Print & Acceptance</h3>
          <p className="text-xs text-muted-foreground">
            Canonical offer records are managed directly inside the counselling workspace.
          </p>
        </div>
        {offerNumber ? (
          <span className="rounded bg-muted px-2 py-0.5 text-xs font-medium">
            {offerNumber} · {offerStatus ?? "DRAFT"}
          </span>
        ) : null}
      </div>

      {offerId ? (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={handlePrint}>
              Print Offer Letter
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href={`/admissions/offers/${offerId}`}>Open Canonical Offer</Link>
            </Button>
          </div>

          {offerStatus === "ISSUED" ? (
            <div className="space-y-2 rounded-md border p-3">
              <label className="block text-xs font-medium">
                Physical Acceptance Remarks (mandatory) *
              </label>
              <textarea
                rows={2}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Record signed physical copy details, date received, and witness/parent details…"
                className="w-full rounded-md border bg-background px-2.5 py-1.5 text-xs"
              />
              <Button type="button" size="sm" loading={busy} onClick={handlePhysicalAccept}>
                Record Physical Offer Acceptance
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          No offer has been generated yet. Complete selection decision to issue an offer.
        </p>
      )}

      {canConfirmDirectly ? (
        <p className="text-xs text-emerald-700 font-medium">
          All confirmation gates (accepted offer, completed fee discussion, external booking acknowledged) are satisfied. You may confirm admission directly.
        </p>
      ) : null}

      {error ? <p role="alert" className="text-xs text-red-700">{error}</p> : null}
      {message ? <p role="status" className="text-xs text-emerald-700">{message}</p> : null}
    </div>
  );
}
