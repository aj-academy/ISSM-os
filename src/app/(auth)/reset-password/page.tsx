import { Suspense } from "react";
import Link from "next/link";
import { BrandMark } from "@/components/layout/brand-mark";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { resolveResetModuleNavigation } from "@/lib/auth/recovery-callback";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { logger } from "@/lib/logger/logger";
import {
  hasRecoveryResetDoneCookie,
  verifyActiveRecoverySession,
} from "@/server/auth/recovery-state-cookies";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const { signInHref, forgotHref } = resolveResetModuleNavigation(first(params.module));

  let hasValidRecovery = false;
  let disabledAccount = false;
  const resetDone = await hasRecoveryResetDoneCookie();

  if (isPublicSupabaseConfigured()) {
    try {
      const supabase = await createAuthenticatedServerClient();
      const verification = await verifyActiveRecoverySession(supabase);
      hasValidRecovery = verification.ok;
      disabledAccount = !verification.ok && verification.reason === "ACCOUNT_DISABLED";
      if (!verification.ok && !resetDone) {
        logger.warn("Reset password page rejected direct or invalid access", {
          reason: verification.reason,
        });
      }
    } catch (error) {
      logger.warn("Reset password page verification threw", {
        reason: error instanceof Error ? error.name : "UNKNOWN",
      });
      hasValidRecovery = false;
    }
  }

  if (!hasValidRecovery && !resetDone) {
    return (
      <main className="issm-login">
        <Card className="w-full max-w-md shrink-0">
          <CardHeader>
            <BrandMark />
            <CardTitle className="pt-4">
              {disabledAccount ? "Account unavailable" : "Reset link unavailable"}
            </CardTitle>
            <CardDescription>
              {disabledAccount
                ? "This account is disabled. Contact the administrator."
                : "This password reset link is invalid or has expired. Please request a new link."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Button asChild className="w-full">
              <Link href={forgotHref}>Request a new reset link</Link>
            </Button>
            <p className="text-center text-sm text-muted-foreground">
              <Link href={signInHref} className="underline-offset-4 hover:underline">
                Back to sign in
              </Link>
            </p>
          </CardContent>
        </Card>
      </main>
    );
  }

  return (
    <main className="issm-login">
      <Card className="w-full max-w-md shrink-0">
        <CardHeader>
          <BrandMark />
          <CardTitle className="pt-4">
            {resetDone && !hasValidRecovery ? "Password updated" : "Choose a new password"}
          </CardTitle>
          <CardDescription>
            {resetDone && !hasValidRecovery
              ? "Sign in with your new password to access your workspace."
              : "Set a strong new password of at least 8 characters for your ISSM account."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Suspense>
            <ResetPasswordForm initialCompleted={resetDone && !hasValidRecovery} />
          </Suspense>
        </CardContent>
      </Card>
    </main>
  );
}
