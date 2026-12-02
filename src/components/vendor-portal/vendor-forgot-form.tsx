"use client";

import { useActionState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { vendorForgotPasswordAction } from "@/server/auth/vendor-actions";
import type { ActionResult } from "@/server/auth/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const initialState: ActionResult | null = null;

export function VendorForgotForm() {
  const searchParams = useSearchParams();
  const recoveryError = searchParams.get("error") === "recovery_link_invalid";
  const [state, formAction, pending] = useActionState(
    async (_prev: ActionResult | null, formData: FormData) =>
      vendorForgotPasswordAction(formData),
    initialState,
  );

  return (
    <form action={formAction} className="text-left">
      {recoveryError ? (
        <p className="notice mb-3 text-[11px] text-destructive" role="alert">
          This password reset link is invalid or has expired. Please request a new link.
        </p>
      ) : null}
      <div className="issm-field">
        <label htmlFor="email">Work email</label>
        <Input id="email" name="email" type="email" required autoComplete="username" />
      </div>
      {state ? (
        <p
          className={`notice mb-3 text-[11px] ${state.ok ? "" : "text-destructive"}`}
          role="status"
        >
          {state.message}
        </p>
      ) : null}
      <Button type="submit" className="h-11 w-full" disabled={pending} loading={pending} loadingLabel="Sending...">
        Send reset link
      </Button>
      <p className="mt-4 text-center text-[11px]">
        <Link href="/vendor/login" className="font-bold text-[var(--issm-brand-dark)]">
          Back to sign in
        </Link>
      </p>
    </form>
  );
}
