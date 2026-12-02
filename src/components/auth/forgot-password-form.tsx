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

function resolveForgotModule(raw: string | null) {
  const normalized = String(raw ?? "").trim().toUpperCase();
  if (normalized === "GLOBAL") {
    return { moduleValue: "GLOBAL", backHref: "/super-admin/login" };
  }
  if (normalized === "SMART") {
    return { moduleValue: "SMART", backHref: "/login" };
  }
  const parsed = parseOsModule(normalized);
  if (parsed) {
    return { moduleValue: parsed, backHref: MODULE_LOGIN[parsed] };
  }
  return { moduleValue: "ACADEMICS", backHref: MODULE_LOGIN.ACADEMICS };
}

export function ForgotPasswordForm() {
  const searchParams = useSearchParams();
  const { moduleValue, backHref } = resolveForgotModule(searchParams.get("module"));
  const recoveryError = searchParams.get("error") === "recovery_link_invalid";
  const [state, formAction, pending] = useActionState(
    async (_prev: ActionResult | null, formData: FormData) =>
      forgotPasswordAction(formData),
    initialState,
  );

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="module" value={moduleValue} />
      {recoveryError ? (
        <p className="text-sm text-destructive" role="alert">
          This password reset link is invalid or has expired. Please request a new link.
        </p>
      ) : null}
      <div className="space-y-2">
        <Label htmlFor="email">Official email</Label>
        <Input id="email" name="email" type="email" autoComplete="username" required />
      </div>
      {state ? (
        <p
          className={state.ok ? "text-sm text-foreground" : "text-sm text-destructive"}
          role={state.ok ? "status" : "alert"}
        >
          {state.message}
        </p>
      ) : null}
      <Button type="submit" className="w-full" disabled={pending} loading={pending} loadingLabel="Sending...">
        Send reset link
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        <Link href={backHref} className="underline-offset-4 hover:underline">
          Back to sign in
        </Link>
      </p>
    </form>
  );
}
