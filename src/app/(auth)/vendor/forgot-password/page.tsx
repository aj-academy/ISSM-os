import { Suspense } from "react";
import { IssmLogo } from "@/components/shared/issm-logo";
import { VendorForgotForm } from "@/components/vendor-portal/vendor-forgot-form";

export default function VendorForgotPasswordPage() {
  return (
    <main className="issm-login">
      <div className="issm-login-card">
        <div className="mb-5 flex justify-center">
          <IssmLogo variant="login" />
        </div>
        <h1 className="m-0 text-[22px] font-bold text-[var(--issm-navy)]">Reset password</h1>
        <p className="issm-login-sub mb-6 mt-2 text-xs text-[var(--issm-muted)]">
          We will email a secure link so you can choose a new password.
        </p>
        <Suspense>
          <VendorForgotForm />
        </Suspense>
      </div>
    </main>
  );
}
