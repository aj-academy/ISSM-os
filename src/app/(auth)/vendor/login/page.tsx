import { Suspense } from "react";
import Link from "next/link";
import { IssmLogo } from "@/components/shared/issm-logo";
import { VendorLoginForm } from "@/components/vendor-portal/vendor-login-form";

export default function VendorLoginPage() {
  return (
    <main className="issm-login">
      <div className="issm-login-card">
        <div className="mb-5 flex justify-center">
          <IssmLogo variant="login" />
        </div>
        <p className="m-0 text-xs text-[var(--issm-muted)]">ISSM College OS</p>
        <h1 className="m-0 mt-2 text-[22px] font-bold text-[var(--issm-navy)]">
          Vendor Portal
        </h1>
        <p className="issm-login-sub mb-6 mt-2 text-xs text-[var(--issm-muted)]">
          Sign in to submit and track admissions leads for your organisation.
        </p>
        <Suspense fallback={null}>
          <VendorLoginForm />
        </Suspense>
        <p className="issm-login-credit mt-5 text-[10px] text-[#98a2b3]">
          <Link href="/" className="font-extrabold text-[var(--issm-brand-dark)] no-underline hover:underline">
            Back to home
          </Link>
        </p>
      </div>
    </main>
  );
}
