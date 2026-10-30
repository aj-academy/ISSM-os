import { notFound } from "next/navigation";
import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AdmissionsDesignSystemShowcase } from "@/components/admissions/design-system-showcase";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";

export const dynamic = "force-dynamic";

/**
 * Development / privileged preview of the Admissions design system.
 * Hidden in production unless ALLOW_DESIGN_SYSTEM_SHOWCASE=1.
 * Not linked from sidebar navigation.
 */
export default async function AdmissionsDesignSystemPage() {
  const allowInProduction = process.env.ALLOW_DESIGN_SYSTEM_SHOWCASE === "1";
  if (process.env.NODE_ENV === "production" && !allowInProduction) {
    notFound();
  }

  const ctx = await guardAdmissionsStaffRoute();
  const privileged =
    ctx.canManageLeadOps ||
    ctx.admissionsRole === "GLOBAL_SUPER_ADMIN" ||
    ctx.admissionsRole === "SUPER_ADMIN" ||
    ctx.admissionsRole === "MODULE_ADMIN";
  if (!privileged) {
    notFound();
  }

  return (
    <>
      <ShellPageChrome
        pageTitle="Design system"
        pageSubtitle="Premium Admissions foundation preview"
      />
      <AdmissionsDesignSystemShowcase />
    </>
  );
}
