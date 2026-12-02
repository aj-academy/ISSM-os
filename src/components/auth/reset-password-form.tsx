"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { resetPasswordAction, type ActionResult } from "@/server/auth/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { resolveResetModuleNavigation } from "@/lib/auth/recovery-callback";

const initialState: ActionResult | null = null;

export function ResetPasswordForm({
  initialCompleted = false,
}: {
  initialCompleted?: boolean;
}) {
  const searchParams = useSearchParams();
  const { signInHref, forgotHref } = resolveResetModuleNavigation(searchParams.get("module"));
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [clientErrors, setClientErrors] = useState<{
    password?: string;
    confirmPassword?: string;
  }>({});
  const [state, formAction, pending] = useActionState(
    async (_prev: ActionResult | null, formData: FormData) =>
      resetPasswordAction(formData),
    initialState,
  );

  const completed = Boolean(state?.ok || initialCompleted);
  const successMessage =
    (state?.ok ? state.message : null) ??
    "Your password has been reset successfully. Please sign in with your new password.";

  if (completed) {
    return (
      <div className="space-y-4">
        <p className="text-sm font-medium text-foreground" role="status">
          {successMessage}
        </p>
        <Button asChild className="w-full">
          <Link href={signInHref}>Sign in</Link>
        </Button>
      </div>
    );
  }

  const passwordError = clientErrors.password ?? (state && !state.ok ? state.fieldErrors?.password : undefined);
  const confirmError =
    clientErrors.confirmPassword ??
    (state && !state.ok ? state.fieldErrors?.confirmPassword : undefined);
  const showExpiredLinkCta =
    state &&
    !state.ok &&
    !state.fieldErrors &&
    /invalid|expired/i.test(state.message);

  return (
    <form
      action={formAction}
      className="space-y-4"
      onSubmit={(event) => {
        if (pending) {
          event.preventDefault();
          return;
        }
        const formData = new FormData(event.currentTarget);
        const password = String(formData.get("password") ?? "");
        const confirmPassword = String(formData.get("confirmPassword") ?? "");
        const nextErrors: { password?: string; confirmPassword?: string } = {};
        if (password.length < 8) {
          nextErrors.password = "Password must be at least 8 characters.";
        }
        if (confirmPassword.length < 8) {
          nextErrors.confirmPassword = "Confirm your password.";
        } else if (password !== confirmPassword) {
          nextErrors.confirmPassword = "Passwords do not match.";
        }
        if (Object.keys(nextErrors).length > 0) {
          setClientErrors(nextErrors);
          event.preventDefault();
          return;
        }
        setClientErrors({});
      }}
    >
      <div className="space-y-2">
        <Label htmlFor="password">New password</Label>
        <div className="relative">
          <Input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            minLength={8}
            required
            className="pr-16"
            aria-invalid={Boolean(passwordError)}
            onChange={() => {
              if (clientErrors.password) {
                setClientErrors((prev) => ({ ...prev, password: undefined }));
              }
            }}
          />
          <button
            type="button"
            className="absolute inset-y-0 right-2 my-auto h-8 rounded px-2 text-[11px] font-semibold text-[var(--issm-brand-dark)] hover:underline"
            onClick={() => setShowPassword((value) => !value)}
            aria-pressed={showPassword}
          >
            {showPassword ? "Hide" : "Show"}
          </button>
        </div>
        <p className="text-xs text-muted-foreground">Use at least 8 characters.</p>
        {passwordError ? (
          <p className="text-sm text-destructive" role="alert">
            {passwordError}
          </p>
        ) : null}
      </div>
      <div className="space-y-2">
        <Label htmlFor="confirmPassword">Confirm password</Label>
        <div className="relative">
          <Input
            id="confirmPassword"
            name="confirmPassword"
            type={showConfirmPassword ? "text" : "password"}
            autoComplete="new-password"
            minLength={8}
            required
            className="pr-16"
            aria-invalid={Boolean(confirmError)}
            onChange={() => {
              if (clientErrors.confirmPassword) {
                setClientErrors((prev) => ({ ...prev, confirmPassword: undefined }));
              }
            }}
          />
          <button
            type="button"
            className="absolute inset-y-0 right-2 my-auto h-8 rounded px-2 text-[11px] font-semibold text-[var(--issm-brand-dark)] hover:underline"
            onClick={() => setShowConfirmPassword((value) => !value)}
            aria-pressed={showConfirmPassword}
          >
            {showConfirmPassword ? "Hide" : "Show"}
          </button>
        </div>
        {confirmError ? (
          <p className="text-sm text-destructive" role="alert">
            {confirmError}
          </p>
        ) : null}
      </div>
      {state ? (
        <p
          className={state.ok ? "text-sm text-foreground" : "text-sm text-destructive"}
          role={state.ok ? "status" : "alert"}
        >
          {state.message}
        </p>
      ) : null}
      {showExpiredLinkCta ? (
        <Button asChild variant="outline" className="w-full">
          <Link href={forgotHref}>Request a new reset link</Link>
        </Button>
      ) : null}
      <Button
        type="submit"
        className="w-full"
        disabled={pending}
        loading={pending}
        loadingLabel="Updating..."
      >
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
