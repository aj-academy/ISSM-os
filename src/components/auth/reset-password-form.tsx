"use client";

import { useActionState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { resetPasswordAction, type ActionResult } from "@/server/auth/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { parseOsModule } from "@/lib/modules/catalog";
import { MODULE_LOGIN } from "@/lib/modules/paths";

const initialState: ActionResult | null = null;

export function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const moduleParam = (searchParams.get("module") || "ACADEMICS").trim().toUpperCase();
  const moduleCode = parseOsModule(moduleParam) ?? "ACADEMICS";
  const signInHref = moduleParam === "VENDOR" ? "/vendor/login" : MODULE_LOGIN[moduleCode];
  const forgotHref =
    moduleParam === "VENDOR"
      ? "/vendor/forgot-password"
      : `/forgot-password?module=${encodeURIComponent(moduleCode)}`;
  const [state, formAction, pending] = useActionState(
    async (_prev: ActionResult | null, formData: FormData) =>
      resetPasswordAction(formData),
    initialState,
  );

  return (
    <form action={formAction} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="password">New password</Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
        />
        {state && !state.ok && state.fieldErrors?.password ? (
          <p className="text-sm text-destructive">{state.fieldErrors.password}</p>
        ) : null}
      </div>
      <div className="space-y-2">
        <Label htmlFor="confirmPassword">Confirm password</Label>
        <Input
          id="confirmPassword"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          required
        />
        {state && !state.ok && state.fieldErrors?.confirmPassword ? (
          <p className="text-sm text-destructive">{state.fieldErrors.confirmPassword}</p>
        ) : null}
      </div>
      {state ? (
        <p
          className={state.ok ? "text-sm text-foreground" : "text-sm text-destructive"}
          role="status"
        >
          {state.message}
        </p>
      ) : null}
      <Button type="submit" className="w-full" disabled={pending} loading={pending} loadingLabel="Updating...">
        Update password
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        <Link href={forgotHref} className="underline-offset-4 hover:underline">
          Request a new reset link
        </Link>
        {" · "}
        <Link href={signInHref} className="underline-offset-4 hover:underline">
          Back to sign in
        </Link>
      </p>
    </form>
  );
}
