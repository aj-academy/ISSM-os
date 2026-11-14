"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { loginAction, type ActionResult } from "@/server/auth/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { OsModule } from "@/lib/modules/catalog";
import { authReasonMessage, parseAuthReason } from "@/lib/session/auth-reasons";
import { safeReturnPath } from "@/lib/modules/paths";

const initialState: ActionResult | null = null;

export type LoginModule = OsModule | "GLOBAL" | "SMART";

export function LoginForm({ module }: { module: LoginModule }) {
  const searchParams = useSearchParams();
  const [showPassword, setShowPassword] = useState(false);
  const [state, formAction, pending] = useActionState(
    async (_prev: ActionResult | null, formData: FormData) => loginAction(formData),
    initialState,
  );

  const requestedNext = searchParams.get("next") ?? "";
  // Same-origin validated return path (filters, record context preserved in query).
  const next = safeReturnPath(requestedNext);
  const reason = parseAuthReason(searchParams.get("reason"));
  const reasonMessage = reason ? authReasonMessage(reason) : null;

  const forgotHref =
    module === "GLOBAL" || module === "SMART"
      ? "/forgot-password?module=ACADEMICS"
      : `/forgot-password?module=${module}`;

  // Global Super Admin stays email-only; other roles may use short usernames.
  const emailOnly = module === "GLOBAL";

  return (
    <form action={formAction} className="text-left">
      <input type="hidden" name="module" value={module} />
      <input type="hidden" name="next" value={next} />
      <div className="issm-field">
        <label htmlFor="email">{emailOnly ? "Official email" : "Email or username"}</label>
        <Input
          id="email"
          name="email"
          type={emailOnly ? "email" : "text"}
          autoComplete="username"
          required
          placeholder={emailOnly ? "name@issm.ac.in" : "name@issm.ac.in or short username"}
          inputMode={emailOnly ? "email" : "text"}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
        />
      </div>
      <div className="issm-field">
        <label htmlFor="password">Password</label>
        <div className="relative">
          <Input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            required
            className="pr-16"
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
      </div>
      <div className="forgot mb-3 text-right">
        <Link
          href={forgotHref}
          className="text-[11px] font-bold text-[var(--issm-brand-dark)] no-underline hover:underline"
        >
          Forgot password
        </Link>
      </div>
      {reasonMessage ? (
        <p className="notice mb-3 text-[11px]" role="status">
          {reasonMessage}
          {next ? " You will return to your previous page after sign-in." : null}
        </p>
      ) : null}
      {state && !state.ok ? (
        <p className="notice mb-3 text-[11px]" role="alert">
          {state.message}
        </p>
      ) : null}
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Signing in..." : "Sign in"}
      </Button>
    </form>
  );
}
