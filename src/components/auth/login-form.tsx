"use client";

import { useActionState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { loginAction, type ActionResult } from "@/server/auth/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { OsModule } from "@/lib/modules/catalog";

const initialState: ActionResult | null = null;

export function LoginForm({ module }: { module: OsModule }) {
  const searchParams = useSearchParams();
  const [state, formAction, pending] = useActionState(
    async (_prev: ActionResult | null, formData: FormData) => loginAction(formData),
    initialState,
  );

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="module" value={module} />
      <input type="hidden" name="next" value={searchParams.get("next") ?? ""} />
      <div className="space-y-2">
        <Label htmlFor="email">Official email</Label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          required
          placeholder="name@issm.ac.in"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="password">Password</Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
      </div>
      {state && !state.ok ? (
        <p className="text-sm text-destructive" role="alert">
          {state.message}
        </p>
      ) : null}
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Signing in..." : "Sign in"}
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        <Link
          href={`/forgot-password?module=${module}`}
          className="underline-offset-4 hover:underline"
        >
          Forgot password
        </Link>
      </p>
    </form>
  );
}
