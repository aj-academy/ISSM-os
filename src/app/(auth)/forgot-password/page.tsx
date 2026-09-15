import { Suspense } from "react";
import { BrandMark } from "@/components/layout/brand-mark";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default function ForgotPasswordPage() {
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-8">
      <Card className="w-full max-w-md">
        <CardHeader>
          <BrandMark />
          <CardTitle className="pt-4">Forgot password</CardTitle>
          <CardDescription>
            Enter your official email. If an account exists, a reset link will
            be sent.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Suspense>
            <ForgotPasswordForm />
          </Suspense>
        </CardContent>
      </Card>
    </main>
  );
}
