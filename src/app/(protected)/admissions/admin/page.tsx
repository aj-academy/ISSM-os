import Link from "next/link";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { AdmissionsPageHeader, AdmissionsSectionCard } from "@/components/admissions/ui";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

const ADMIN_LINKS: Array<{
  title: string;
  description: string;
  href: string;
}> = [
  {
    title: "Dashboard",
    description: "Command Center KPIs, queues, and funnel for this institution.",
    href: "/admissions/dashboard",
  },
  {
    title: "Team",
    description: "Assign Admissions roles and manage staff access.",
    href: "/admissions/team",
  },
  {
    title: "Settings",
    description: "Configure admission cycles, intakes, and programme offerings.",
    href: "/admissions/settings",
  },
  {
    title: "Leads",
    description: "Enquiry CRM — track leads through to conversion.",
    href: "/admissions/leads",
  },
  {
    title: "Imports",
    description: "Bulk lead intake — upload CSV/XLSX, review, and confirm.",
    href: "/admissions/imports",
  },
  {
    title: "Integrations",
    description: "Meta, Google Ads, Sheets, Website API — common lead intake.",
    href: "/admissions/integrations",
  },
  {
    title: "Automation",
    description: "Journey rules, WhatsApp and Email templates, channel setup and delivery history.",
    href: "/admissions/automation",
  },
  {
    title: "Applications",
    description: "Review and manage applicant applications end to end.",
    href: "/admissions/applications",
  },
  {
    title: "Interviews",
    description: "Schedule, evaluate, and finalize admissions interviews.",
    href: "/admissions/interviews",
  },
  {
    title: "Offers",
    description: "Issue, accept, and manage admission offers.",
    href: "/admissions/offers",
  },
  {
    title: "Confirmed Admissions",
    description: "Confirm admissions and hand over students to Academics.",
    href: "/admissions/confirmed",
  },
];

export default async function AdmissionsAdminPage() {
  const session = await guardModuleRoleRoute("ADMISSIONS", [
    "MODULE_ADMIN",
    "SUPER_ADMIN",
    "GLOBAL_SUPER_ADMIN",
  ]);

  return (
    <DashboardShell
      title="Admissions Admin"
      roleLabel="Admin"
      userName={session.user.full_name}
      sidebarCurrent="admin"
      module="ADMISSIONS"
      pageSubtitle="Admissions module administration"
    >
      <div className="space-y-6">
        <AdmissionsPageHeader
          title="Admissions Admin"
          description="Module Admin landing for Admissions. Jump to any workspace below."
        />

        <AdmissionsSectionCard title="Workspaces">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {ADMIN_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="block rounded-lg border border-[var(--issm-line)] bg-white p-4 transition hover:border-[var(--issm-blue)]/40 hover:shadow-[0_1px_2px_rgba(16,24,40,0.06)]"
              >
                <p className="m-0 text-sm font-bold text-[var(--issm-ink)]">{link.title}</p>
                <p className="m-0 mt-1 text-xs text-[var(--issm-muted)]">{link.description}</p>
              </Link>
            ))}
          </div>
        </AdmissionsSectionCard>
      </div>
    </DashboardShell>
  );
}
