import { Suspense } from "react";
import { BrandMark } from "@/components/layout/brand-mark";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default function ResetPasswordPage() {
  return (
    <main className="issm-login">
      <Card className="w-full max-w-md shrink-0">
        <CardHeader>
          <BrandMark />
          <CardTitle className="pt-4">Choose a new password</CardTitle>
          <CardDescription>
            Use the link from your email, then set a new password.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Suspense>
            <ResetPasswordForm />
          </Suspense>
        </CardContent>
      </Card>
    </main>
  );
}
