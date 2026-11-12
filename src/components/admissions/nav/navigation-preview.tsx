"use client";

import { useMemo, useState } from "react";
import { AdmissionsSidebar } from "@/components/admissions/nav/admissions-sidebar";
import { AdmissionsMobileBottomNav } from "@/components/admissions/nav/mobile-bottom-nav";
import { AdmissionsMobileNavDrawer } from "@/components/admissions/nav/mobile-nav-drawer";
import { AdmissionsNavigationSearchTrigger } from "@/components/admissions/nav/navigation-search-trigger";
import { AdmissionsInstitutionContext } from "@/components/admissions/nav/institution-context";
import { AdmissionsSectionCard } from "@/components/admissions/ui";
import { buildAdmissionsNavLinksForRole } from "@/lib/navigation/admissions-nav-model";

const PREVIEW_ROLES = [
  "Counsellor",
  "Admissions Manager",
  "Admin",
  "Application Reviewer",
  "Interview Panel Member",
] as const;

/**
 * Synthetic navigation gallery for the gated design-system showcase.
 */
export function AdmissionsNavigationPreview() {
  const [role, setRole] = useState<(typeof PREVIEW_ROLES)[number]>("Counsellor");
  const [collapsed, setCollapsed] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [searchNote, setSearchNote] = useState("Submit a sample query to preview routing intent.");

  const links = useMemo(() => buildAdmissionsNavLinksForRole(role), [role]);

  return (
    <div className="space-y-4">
      <AdmissionsSectionCard
        title="Navigation preview"
        description="Role-aware desktop sidebar, mobile bottom bar, and More drawer — synthetic data only. Full shell swap awaits Wave 0 (#302) merge."
        actions={
          <div className="flex flex-wrap gap-2">
            <label className="flex items-center gap-2 text-[12px] text-[var(--issm-muted)]">
              Role
              <select
                className="h-9 rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] bg-white px-2 text-[12px] text-[var(--issm-ink)]"
                value={role}
                onChange={(event) => setRole(event.target.value as (typeof PREVIEW_ROLES)[number])}
              >
                {PREVIEW_ROLES.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="issm-adm-focus-ring h-9 rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] px-3 text-[12px] font-semibold"
              onClick={() => setCollapsed((value) => !value)}
            >
              {collapsed ? "Expand sidebar" : "Collapse sidebar"}
            </button>
          </div>
        }
      >
        <div className="grid gap-4 xl:grid-cols-[auto_minmax(0,1fr)]">
          <div className="overflow-hidden rounded-[var(--issm-radius)] border border-[var(--issm-line)]">
            <AdmissionsSidebar
              links={links}
              current="dashboard"
              userName="Demo Counsellor"
              roleLabel={role}
              institutionLabel="ISSM Business School — Bengaluru Main Campus Demonstration Name"
              institutionShortName="ISSM-BLR"
              previewCollapsed={collapsed}
            />
          </div>

          <div className="space-y-4">
            <div className="rounded-[var(--issm-radius)] border border-[var(--issm-line)] bg-[var(--issm-bg)] p-3">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <AdmissionsInstitutionContext
                  institutionLabel="ISSM Business School — Bengaluru Main Campus Demonstration Name"
                  institutionShortName="ISSM-BLR"
                />
                <AdmissionsNavigationSearchTrigger
                  onSubmit={(query) =>
                    setSearchNote(
                      query.trim()
                        ? `Would route authorized search for “${query.trim()}”.`
                        : "Empty query → leads list (existing behaviour).",
                    )
                  }
                />
              </div>
              <p className="m-0 text-[12px] text-[var(--issm-muted)]">{searchNote}</p>
              <p className="m-0 mt-2 text-[12px] text-[var(--issm-muted)]">
                Authorized destinations for <strong>{role}</strong>: {links.length}
              </p>
            </div>

            <div className="relative overflow-hidden rounded-[var(--issm-radius)] border border-[var(--issm-line)] bg-[var(--issm-surface)]">
              <div className="min-h-[180px] p-4 text-[13px] text-[var(--issm-muted)]">
                Mobile frame preview — bottom navigation respects role permissions. Dead Lead Desk
                shortcuts are omitted when unauthorized.
              </div>
              <AdmissionsMobileBottomNav
                links={links}
                current="dashboard"
                onMore={() => setMoreOpen(true)}
              />
            </div>
          </div>
        </div>
      </AdmissionsSectionCard>

      <AdmissionsMobileNavDrawer
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        links={links}
        current="dashboard"
        userName="Demo Counsellor"
        roleLabel={role}
        institutionLabel="ISSM Business School — Bengaluru Main Campus Demonstration Name"
        institutionShortName="ISSM-BLR"
      />
    </div>
  );
}
