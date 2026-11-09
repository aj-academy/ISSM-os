"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { loginAction, type ActionResult } from "@/server/auth/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { OsModule } from "@/lib/modules/catalog";

const initialState: ActionResult | null = null;

export type LoginModule = OsModule | "GLOBAL" | "SMART";

export function LoginForm({ module }: { module: LoginModule }) {
  const searchParams = useSearchParams();
  const [showPassword, setShowPassword] = useState(false);
  const [state, formAction, pending] = useActionState(
    async (_prev: ActionResult | null, formData: FormData) => loginAction(formData),
    initialState,
  );

  const forgotHref =
    module === "GLOBAL" || module === "SMART"
      ? "/forgot-password?module=ACADEMICS"
      : `/forgot-password?module=${module}`;

  return (
    <form action={formAction} className="text-left">
      <input type="hidden" name="module" value={module} />
      <input type="hidden" name="next" value={searchParams.get("next") ?? ""} />
      <div className="issm-field">
        <label htmlFor="email">Official email</label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          required
          placeholder="name@issm.ac.in"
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
