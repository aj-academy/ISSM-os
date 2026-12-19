"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { loginAction, type ActionResult } from "@/server/auth/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { OsModule } from "@/lib/modules/catalog";
import { safeReturnPath } from "@/lib/modules/paths";
import { authReasonMessage, parseAuthReason } from "@/lib/session/auth-reasons";
import { cn } from "@/lib/utils";

const initialState: ActionResult | null = null;

export type LoginModule = OsModule | "GLOBAL" | "SMART";

function RequiredMark() {
  return (
    <span className="ml-0.5 font-bold text-[var(--issm-brand,#d91d52)]" aria-hidden>
      *
    </span>
  );
}

export function LoginForm({ module }: { module: LoginModule }) {
  const searchParams = useSearchParams();
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [state, formAction, pending] = useActionState(
    async (_prev: ActionResult | null, formData: FormData) => loginAction(formData),
    initialState,
  );

  const next = safeReturnPath(searchParams.get("next"));
  const reasonCode = parseAuthReason(searchParams.get("reason"));
  const reasonMessage = reasonCode ? authReasonMessage(reasonCode) : null;

  const forgotHref = `/forgot-password?module=${module}`;

  // Global Super Admin stays email-only; other roles may use short usernames.
  const emailOnly = module === "GLOBAL";
  const identityLabel = emailOnly ? "Official email" : "Email or username";
  const admissionsChrome = module === "ADMISSIONS";

  function validateBeforeSubmit(formData: FormData) {
    const email = String(formData.get("email") ?? "").trim();
    const password = String(formData.get("password") ?? "");
    const nextErrors: { email?: string; password?: string } = {};
    if (!email) {
      nextErrors.email = emailOnly ? "Official email is required." : "Email or username is required.";
    } else if (emailOnly && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      nextErrors.email = "Enter a valid official email address.";
    }
    if (!password) {
      nextErrors.password = "Password is required.";
    } else if (password.length < 6) {
      nextErrors.password = "Password must be at least 6 characters.";
    }
    setFieldErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  }

  return (
    <form
      action={formAction}
      className="text-left"
      noValidate={admissionsChrome}
      onSubmit={(event) => {
        if (!admissionsChrome) return;
        const formData = new FormData(event.currentTarget);
        if (!validateBeforeSubmit(formData)) {
          event.preventDefault();
        }
      }}
    >
      <input type="hidden" name="module" value={module} />
      <input type="hidden" name="next" value={next} />
      <div className="issm-field">
        <label htmlFor="email">
          {identityLabel}
          {admissionsChrome ? <RequiredMark /> : null}
        </label>
        <Input
          id="email"
          name="email"
          type={emailOnly ? "email" : "text"}
          autoComplete="username"
          required
          aria-invalid={Boolean(fieldErrors.email)}
          aria-describedby={fieldErrors.email ? "login-email-error" : undefined}
          placeholder={emailOnly ? "name@issm.ac.in" : "name@issm.ac.in or short username"}
          inputMode={emailOnly ? "email" : "text"}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className={cn(
            fieldErrors.email &&
              "border-[var(--issm-brand)] focus-visible:border-[var(--issm-brand)] focus-visible:ring-[var(--issm-focus-ring)]",
          )}
          onChange={() => {
            if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: undefined }));
          }}
        />
        {fieldErrors.email ? (
          <p
            id="login-email-error"
            className="m-0 mt-1 text-[11px] font-semibold text-[var(--issm-brand,#d91d52)]"
            role="alert"
          >
            {fieldErrors.email}
          </p>
        ) : null}
      </div>
      <div className="issm-field">
        <label htmlFor="password">
          Password
          {admissionsChrome ? <RequiredMark /> : null}
        </label>
        <div className="relative">
          <Input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            required
            aria-invalid={Boolean(fieldErrors.password)}
            aria-describedby={fieldErrors.password ? "login-password-error" : undefined}
            className={cn(
              "pr-16",
              fieldErrors.password &&
                "border-[var(--issm-brand)] focus-visible:border-[var(--issm-brand)] focus-visible:ring-[var(--issm-focus-ring)]",
            )}
            onChange={() => {
              if (fieldErrors.password) setFieldErrors((prev) => ({ ...prev, password: undefined }));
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
        {fieldErrors.password ? (
          <p
            id="login-password-error"
            className="m-0 mt-1 text-[11px] font-semibold text-[var(--issm-brand,#d91d52)]"
            role="alert"
          >
            {fieldErrors.password}
          </p>
        ) : null}
      </div>
      <div className="forgot mb-3 text-right">
        <Link
          href={forgotHref}
          className="text-[11px] font-bold text-[var(--issm-brand-dark)] no-underline hover:underline"
        >
          Forgot password
        </Link>
      </div>
      {state && !state.ok ? (
        <p className="notice mb-3 text-[11px]" role="alert">
          {state.message}
        </p>
      ) : reasonMessage ? (
        <p
          className={cn(
            "mb-3 rounded border px-2.5 py-2 text-[11px]",
            reasonCode === "signed_out"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "notice",
          )}
          role="status"
        >
          {reasonMessage}
        </p>
      ) : null}
      <Button type="submit" className="w-full" disabled={pending} loading={pending} loadingLabel="Signing in...">
        Sign in
      </Button>
    </form>
  );
}
