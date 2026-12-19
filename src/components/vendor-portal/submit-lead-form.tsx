"use client";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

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
  useActionResultToast(state);

  return (
    <form data-issm-confirm="save" action={formAction} className="mx-auto max-w-xl space-y-4 rounded-xl border border-[#d7e0ea] bg-white p-5">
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
          Programme code
        </label>
        <Input id="programmeCode" name="programmeCode" />
      </div>
      <div>
        <label className="text-xs font-semibold" htmlFor="city">
          City
        </label>
        <Input id="city" name="city" />
      </div>
      <div>
        <label className="text-xs font-semibold" htmlFor="externalReference">
          External Reference
        </label>
        <Input id="externalReference" name="externalReference" maxLength={120} />
      </div>
      {state ? (
        <p className={`text-sm ${state.ok ? "text-emerald-700" : "text-destructive"}`} role="status">
          {state.message}
        </p>
      ) : null}
      <Button type="submit" disabled={pending} className="h-11 w-full" loading={pending} loadingLabel="Submitting...">
        Submit lead
      </Button>
    </form>
  );
}
