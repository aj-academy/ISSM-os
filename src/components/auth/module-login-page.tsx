import Link from "next/link";
import { Suspense } from "react";
import { BrandMark } from "@/components/layout/brand-mark";
import { LoginForm } from "@/components/auth/login-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { OsModule } from "@/lib/modules/catalog";
import { MODULE_LABEL } from "@/lib/modules/catalog";

export function ModuleLoginPage({ module }: { module: OsModule }) {
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-8">
      <Card className="w-full max-w-md">
        <CardHeader>
          <BrandMark product={MODULE_LABEL[module]} />
          <p className="pt-4 text-sm font-medium text-muted-foreground">ISSM College OS</p>
          <h1 className="text-lg font-semibold">{MODULE_LABEL[module]}</h1>
          <CardTitle>Sign in</CardTitle>
          <CardDescription>
            Sign in with the official email issued by the college. Accounts are
            created by administrators only.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Suspense>
            <LoginForm module={module} />
          </Suspense>
          <p className="text-center text-sm text-muted-foreground">
            <Link href="/" className="underline-offset-4 hover:underline">
              Back to Module Selection
            </Link>
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
