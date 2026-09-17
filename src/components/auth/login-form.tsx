"use client";

import { useActionState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { loginAction, type ActionResult } from "@/server/auth/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { OsModule } from "@/lib/modules/catalog";
import { loginRolesForModule, type LoginRoleOption } from "@/lib/auth/login-roles";

const initialState: ActionResult | null = null;

export type LoginModule = OsModule | "GLOBAL";

export function LoginForm({ module }: { module: LoginModule }) {
  const searchParams = useSearchParams();
  const [state, formAction, pending] = useActionState(
    async (_prev: ActionResult | null, formData: FormData) => loginAction(formData),
    initialState,
  );

  const forgotHref =
    module === "GLOBAL" ? "/forgot-password?module=ACADEMICS" : `/forgot-password?module=${module}`;

  const roleOptions: LoginRoleOption[] =
    module === "GLOBAL" ? [] : loginRolesForModule(module as OsModule);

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
      {roleOptions.length > 0 ? (
        <div className="issm-field">
          <label htmlFor="requestedRole">Sign in as</label>
          <select
            id="requestedRole"
            name="requestedRole"
            required
            defaultValue={roleOptions[0]?.code}
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {roleOptions.map((option) => (
              <option key={option.code} value={option.code}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      ) : null}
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
