"use client";

import { useActionState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { loginAction, type ActionResult } from "@/server/auth/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { OsModule } from "@/lib/modules/catalog";

const initialState: ActionResult | null = null;

export function LoginForm({ module }: { module: OsModule }) {
  const searchParams = useSearchParams();
  const [state, formAction, pending] = useActionState(
    async (_prev: ActionResult | null, formData: FormData) => loginAction(formData),
    initialState,
  );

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
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
      </div>
      <div className="forgot mb-3 text-right">
        <Link
          href={`/forgot-password?module=${module}`}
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
