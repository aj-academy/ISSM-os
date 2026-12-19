"use client";

import { useActionState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { vendorLoginAction } from "@/server/auth/vendor-actions";
import type { ActionResult } from "@/server/auth/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { safeReturnPath } from "@/lib/modules/paths";

const initialState: ActionResult | null = null;

export function VendorLoginForm() {
  const searchParams = useSearchParams();
  const next = safeReturnPath(searchParams.get("next"));
  const [state, formAction, pending] = useActionState(
    async (_prev: ActionResult | null, formData: FormData) => vendorLoginAction(formData),
    initialState,
  );

  return (
    <form action={formAction} className="text-left">
      <input type="hidden" name="next" value={next} />
      <div className="issm-field">
        <label htmlFor="email">Email or username</label>
        <Input
          id="email"
          name="email"
          type="text"
          autoComplete="username"
          required
          placeholder="you@partner.com or short username"
          inputMode="text"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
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
          href="/vendor/forgot-password"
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
      <Button type="submit" className="h-11 w-full" disabled={pending} loading={pending} loadingLabel="Signing in...">
        Sign in
      </Button>
    </form>
  );
}
