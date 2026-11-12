"use client";

import { useState } from "react";
import { AdmissionsMobileBottomNav } from "@/components/admissions/nav/mobile-bottom-nav";
import { AdmissionsMobileNavDrawer } from "@/components/admissions/nav/mobile-nav-drawer";
import type { NavLink } from "@/lib/navigation/types";

/**
 * Mobile Admissions navigation surface: bottom shortcuts + full More drawer.
 * Soft-integrated beside the existing IssmAppShell (does not replace Wave 0 drawer yet).
 */
export function AdmissionsMobileNavigation({
  links,
  current,
  userName,
  roleLabel,
  institutionLabel,
  institutionShortName,
}: {
  links: NavLink[];
  current: string;
  userName?: string;
  roleLabel?: string;
  institutionLabel?: string | null;
  institutionShortName?: string | null;
}) {
  const [moreOpen, setMoreOpen] = useState(false);

  return (
    <>
      <AdmissionsMobileBottomNav
        links={links}
        current={current}
        onMore={() => setMoreOpen(true)}
      />
      <AdmissionsMobileNavDrawer
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        links={links}
        current={current}
        userName={userName}
        roleLabel={roleLabel}
        institutionLabel={institutionLabel}
        institutionShortName={institutionShortName}
      />
    </>
  );
}
