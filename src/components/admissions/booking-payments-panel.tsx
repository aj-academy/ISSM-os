"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { formatDisplayDate, formatDisplayDateTime } from "@/lib/datetime/display-format";
import type {
  BookingPaymentMode,
  BookingPaymentSummary,
} from "@/server/services/admissions/booking-payments";
import {
  recordBookingPaymentAction,
  verifyBookingPaymentAction,
} from "@/server/actions/admissions-booking-payments";

const MODES: BookingPaymentMode[] = [
  "UPI",
  "BANK_TRANSFER",
  "CARD",
  "CASH",
  "CHEQUE",
  "DD",
  "ONLINE_GATEWAY",
  "OTHER",
];

export function BookingPaymentsPanel({
  applicationId,
  summary,
}: {
  applicationId: string;
  summary: BookingPaymentSummary;
}) {
  const [amount, setAmount] = useState(
    summary.requiredAmount > 0 ? String(summary.requiredAmount) : "",
  );
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [paymentMode, setPaymentMode] = useState<BookingPaymentMode>("UPI");
  const [txnRef, setTxnRef] = useState("");
  const [receiptRef, setReceiptRef] = useState("");
  const [verifyRemarks, setVerifyRemarks] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError("Enter a valid payment amount greater than zero.");
      return;
    }
    if (!txnRef.trim()) {
      setError("Transaction reference is required.");
      return;
    }
    setSaving(true);
    const res = await recordBookingPaymentAction({
      applicationId,
      amountReceived: parsedAmount,
      paymentDate,
      paymentMode,
      transactionReference: txnRef.trim(),
      receiptReference: receiptRef.trim() || null,
      currencyCode: summary.currencyCode,
    });
    setSaving(false);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    setMessage(res.message);
    setTxnRef("");
    setReceiptRef("");
  };

  const handleVerify = async (paymentId: string, decision: "VERIFIED" | "REJECTED") => {
    setError(null);
    setMessage(null);
    const remarks = (verifyRemarks[paymentId] ?? "").trim();
    if (remarks.length < 5) {
      setError("Enter verification remarks (at least 5 characters).");
      return;
    }
    setSaving(true);
    const res = await verifyBookingPaymentAction({
      paymentId,
      applicationId,
      decision,
      remarks,
    });
    setSaving(false);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    setMessage(res.message);
  };

  return (
    <div className="space-y-4 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">Booking Payment & Verification</h3>
          <p className="text-xs text-muted-foreground">
            Recorded payments stay pending until verified by designated authority. Verified booking payment is required before final confirmation.
          </p>
        </div>
        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
            summary.satisfied
              ? "bg-emerald-100 text-emerald-800"
              : "bg-amber-100 text-amber-800"
          }`}
        >
          {summary.satisfied ? "Booking Payment Verified" : "Verification Pending"}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-3 rounded-md bg-muted/40 p-3 text-xs">
        <div>
          <p className="text-muted-foreground">Required Booking</p>
          <p className="font-semibold">
            {summary.currencyCode} {summary.requiredAmount.toLocaleString("en-IN")}
          </p>
        </div>
        <div>
          <p className="text-muted-foreground">Verified Received</p>
          <p className="font-semibold text-emerald-700">
            {summary.currencyCode} {summary.verifiedTotal.toLocaleString("en-IN")}
          </p>
        </div>
        <div>
          <p className="text-muted-foreground">Pending Verification</p>
          <p className="font-semibold text-amber-700">
            {summary.currencyCode} {summary.pendingTotal.toLocaleString("en-IN")}
          </p>
        </div>
      </div>

      <form onSubmit={handleRecord} className="grid gap-3 rounded-md border p-3 md:grid-cols-3">
        <div>
          <label className="block text-xs font-medium mb-1">Amount Received ({summary.currencyCode})</label>
          <input
            type="number"
            min="1"
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="w-full rounded-md border bg-background px-2.5 py-1.5 text-sm"
            required
          />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Payment Date</label>
          <input
            type="date"
            value={paymentDate}
            onChange={(e) => setPaymentDate(e.target.value)}
            className="w-full rounded-md border bg-background px-2.5 py-1.5 text-sm"
            required
          />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Payment Mode</label>
          <select
            value={paymentMode}
            onChange={(e) => setPaymentMode(e.target.value as BookingPaymentMode)}
            className="w-full rounded-md border bg-background px-2.5 py-1.5 text-sm"
          >
            {MODES.map((m) => (
              <option key={m} value={m}>
                {m.replace("_", " ")}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Transaction Reference *</label>
          <input
            type="text"
            value={txnRef}
            onChange={(e) => setTxnRef(e.target.value)}
            placeholder="UTR / Bank / Gateway Ref"
            className="w-full rounded-md border bg-background px-2.5 py-1.5 text-sm"
            required
          />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Receipt Reference</label>
          <input
            type="text"
            value={receiptRef}
            onChange={(e) => setReceiptRef(e.target.value)}
            placeholder="Optional receipt #"
            className="w-full rounded-md border bg-background px-2.5 py-1.5 text-sm"
          />
        </div>
        <div className="flex items-end">
          <Button type="submit" size="sm" loading={saving} className="w-full">
            Record Booking Payment
          </Button>
        </div>
      </form>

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

      {summary.payments.length > 0 ? (
        <div className="divide-y rounded-md border">
          {summary.payments.map((p) => (
            <div key={p.id} className="space-y-2 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold">
                    {p.currencyCode} {p.amountReceived.toLocaleString("en-IN")}
                  </span>{" "}
                  · {p.paymentMode} · Ref: <code>{p.transactionReference}</code>
                  {p.receiptReference ? ` · Receipt: ${p.receiptReference}` : ""}
                </div>
                <span
                  className={`rounded px-2 py-0.5 font-medium ${
                    p.verificationStatus === "VERIFIED"
                      ? "bg-emerald-100 text-emerald-800"
                      : p.verificationStatus === "REJECTED"
                        ? "bg-red-100 text-red-800"
                        : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {p.verificationStatus.replace("_", " ")}
                </span>
              </div>
              <p className="text-muted-foreground">
                Paid: {formatDisplayDate(p.paymentDate)} · Recorded: {formatDisplayDateTime(p.recordedAt)}
                {p.verifiedAt ? ` · Reviewed: ${formatDisplayDateTime(p.verifiedAt)}` : ""}
              </p>
              {p.verificationRemarks ? (
                <p className="text-muted-foreground">Remarks: {p.verificationRemarks}</p>
              ) : null}
              {summary.canVerify && p.verificationStatus === "PENDING_VERIFICATION" ? (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <input
                    type="text"
                    placeholder="Verification / reconciliation remarks (min 5 chars)"
                    value={verifyRemarks[p.id] ?? ""}
                    onChange={(e) =>
                      setVerifyRemarks((prev) => ({ ...prev, [p.id]: e.target.value }))
                    }
                    className="flex-1 rounded-md border bg-background px-2.5 py-1 text-xs"
                  />
                  <Button
                    type="button"
                    size="sm"
                    disabled={saving}
                    onClick={() => handleVerify(p.id, "VERIFIED")}
                  >
                    Verify
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={saving}
                    onClick={() => handleVerify(p.id, "REJECTED")}
                  >
                    Reject
                  </Button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
