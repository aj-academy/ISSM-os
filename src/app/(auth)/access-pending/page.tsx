import Link from "next/link";
import { IssmLogo } from "@/components/shared/issm-logo";
import { Button } from "@/components/ui/button";
import { SignOutButton } from "@/components/layout/sign-out-button";

export default function AccessPendingPage() {
  return (
    <main className="issm-login">
      <div className="issm-login-card text-left">
        <div className="mb-5 flex justify-center">
          <IssmLogo variant="login" />
        </div>
        <p className="m-0 text-xs text-[var(--issm-muted)]">ISSM College OS</p>
        <h1 className="m-0 mt-2 text-[22px] font-bold text-[var(--issm-navy)]">
          Access pending
        </h1>
        <p className="mt-3 text-sm text-[var(--issm-muted)]">
          Your account is signed in, but no active module assignment was found.
          Contact your college administrator to request access.
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Button asChild variant="outline">
            <Link href="/">Return home</Link>
          </Button>
          <SignOutButton />
        </div>
      </div>
    </main>
  );
}
