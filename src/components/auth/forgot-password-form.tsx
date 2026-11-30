"use client";

import { useActionState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { forgotPasswordAction, type ActionResult } from "@/server/auth/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { parseOsModule } from "@/lib/modules/catalog";
import { MODULE_LOGIN } from "@/lib/modules/paths";

const initialState: ActionResult | null = null;

export function ForgotPasswordForm() {
  const searchParams = useSearchParams();
  const moduleCode = parseOsModule(searchParams.get("module")) ?? "ACADEMICS";
  const recoveryError = searchParams.get("error") === "recovery_link_invalid";
  const [state, formAction, pending] = useActionState(
    async (_prev: ActionResult | null, formData: FormData) =>
      forgotPasswordAction(formData),
    initialState,
  );

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="module" value={moduleCode} />
      {recoveryError ? (
        <p className="text-sm text-destructive" role="alert">
          This reset link is invalid or has expired. Request a new password reset below.
        </p>
      ) : null}
      <div className="space-y-2">
        <Label htmlFor="email">Official email</Label>
        <Input id="email" name="email" type="email" autoComplete="username" required />
      </div>
      {state ? (
        <p
          className={state.ok ? "text-sm text-foreground" : "text-sm text-destructive"}
          role="status"
        >
          {state.message}
        </p>
      ) : null}
      <Button type="submit" className="w-full" disabled={pending} loading={pending} loadingLabel="Sending...">
        Send reset link
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        <Link href={MODULE_LOGIN[moduleCode]} className="underline-offset-4 hover:underline">
          Back to sign in
        </Link>
      </p>
    </form>
  );
}
