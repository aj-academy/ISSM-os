"use client";

import { useActionState } from "react";
import { submitVendorLeadAction } from "@/server/actions/vendor-portal";
import type { ActionResult } from "@/server/auth/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const initialState: ActionResult | null = null;

export function VendorSubmitLeadForm() {
  const [state, formAction, pending] = useActionState(
    async (_prev: ActionResult | null, formData: FormData) =>
      submitVendorLeadAction(formData),
    initialState,
  );

  return (
    <form action={formAction} className="mx-auto max-w-xl space-y-4 rounded-xl border border-[#d7e0ea] bg-white p-5">
      <div>
        <label className="text-xs font-semibold" htmlFor="studentName">
          Student name *
        </label>
        <Input id="studentName" name="studentName" required maxLength={120} />
        {state && !state.ok && state.fieldErrors?.studentName ? (
          <p className="text-xs text-destructive">{state.fieldErrors.studentName}</p>
        ) : null}
      </div>
      <div>
        <label className="text-xs font-semibold" htmlFor="mobile">
          Mobile *
        </label>
        <Input id="mobile" name="mobile" required maxLength={20} />
      </div>
      <div>
        <label className="text-xs font-semibold" htmlFor="email">
          Email
        </label>
        <Input id="email" name="email" type="email" />
      </div>
      <div>
        <label className="text-xs font-semibold" htmlFor="programmeCode">
          Programme / Offering code
        </label>
        <Input id="programmeCode" name="programmeCode" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="text-xs font-semibold" htmlFor="city">
            City
          </label>
          <Input id="city" name="city" />
        </div>
        <div>
          <label className="text-xs font-semibold" htmlFor="state">
            State
          </label>
          <Input id="state" name="state" />
        </div>
      </div>
      <div>
        <label className="text-xs font-semibold" htmlFor="vendorReference">
          Vendor reference
        </label>
        <Input id="vendorReference" name="vendorReference" />
      </div>
      <div>
        <label className="text-xs font-semibold" htmlFor="notes">
          Notes
        </label>
        <textarea
          id="notes"
          name="notes"
          rows={3}
          className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
        />
      </div>
      {state ? (
        <p className={`text-sm ${state.ok ? "text-emerald-700" : "text-destructive"}`} role="status">
          {state.message}
        </p>
      ) : null}
      <Button type="submit" disabled={pending} className="h-11 w-full">
        {pending ? "Submitting..." : "Submit lead"}
      </Button>
    </form>
  );
}
