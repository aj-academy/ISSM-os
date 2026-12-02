import Link from "next/link";
import { headers } from "next/headers";
import { BrandMark } from "@/components/layout/brand-mark";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  isValidTokenHash,
  parseAllowedOtpType,
  recoveryFailurePath,
  resolveRecoveryNext,
} from "@/lib/auth/recovery-callback";

type SearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

async function requestOrigins(): Promise<string[]> {
  const h = await headers();
  const host = h.get("x-forwarded-host") || h.get("host");
  const proto = h.get("x-forwarded-proto") || "https";
  const origins = ["https://one.issm.in", "https://issm-os.vercel.app"];
  if (host) {
    origins.unshift(`${proto}://${host}`);
  }
  return [...new Set(origins)];
}

export default async function AuthRecoverPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const tokenHash = first(params.token_hash);
  const otpType = parseAllowedOtpType(first(params.type));
  const nextParam = first(params.next);
  const redirectToParam = first(params.redirect_to);

  const next = resolveRecoveryNext({
    nextParam,
    redirectToParam,
    allowedOrigins: await requestOrigins(),
    otpType: otpType ?? "recovery",
  });

  const invalid = !isValidTokenHash(tokenHash) || otpType === null;
  if (invalid) {
    const failure = recoveryFailurePath(next);
    return (
      <main className="issm-login">
        <Card className="w-full max-w-md shrink-0">
          <CardHeader>
            <BrandMark />
            <CardTitle className="pt-4">Reset link unavailable</CardTitle>
            <CardDescription>
              This password reset link is invalid or incomplete. Request a new email to continue.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild className="w-full">
              <Link href={failure}>Request a new reset link</Link>
            </Button>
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
          <CardTitle className="pt-4">Continue password reset</CardTitle>
          <CardDescription>
            Confirm to open the secure password form. This step protects against automatic email
            link scanners.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action="/auth/recover/confirm" method="post" className="space-y-4">
            <input type="hidden" name="token_hash" value={tokenHash!} />
            <input type="hidden" name="type" value={otpType!} />
            {nextParam ? <input type="hidden" name="next" value={nextParam} /> : null}
            {redirectToParam ? (
              <input type="hidden" name="redirect_to" value={redirectToParam} />
            ) : null}
            <Button type="submit" className="w-full">
              Continue to reset password
            </Button>
          </form>
          <p className="mt-4 text-center text-sm text-muted-foreground">
            <Link href={recoveryFailurePath(next)} className="underline-offset-4 hover:underline">
              Request a new reset link
            </Link>
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
