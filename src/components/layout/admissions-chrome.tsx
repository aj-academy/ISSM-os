"use client";

import {
  createContext,
  Suspense,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { IssmAppShell } from "@/components/layout/issm-app-shell";
import { AdmissionsMobileNavigation } from "@/components/admissions/nav";
import { AdmissionsNotificationBell } from "@/components/notifications/admissions-notification-bell";
import { AdmissionsNotificationProvider } from "@/components/notifications/admissions-notification-provider";
import {
  deriveAdmissionsChrome,
  type AdmissionsChromeState,
} from "@/lib/navigation/admissions-chrome";
import type { NavLink } from "@/lib/navigation/types";
import type { OsModule } from "@/lib/modules/catalog";
import type { CampusView } from "@/lib/campus/view-context";

type ChromeOverride = {
  pathname: string;
  chrome: AdmissionsChromeState;
};

type AdmissionsChromeContextValue = {
  setChrome: (pathname: string, next: AdmissionsChromeState) => void;
};

const AdmissionsChromeContext = createContext<AdmissionsChromeContextValue | null>(null);

export function useAdmissionsChromeOptional() {
  return useContext(AdmissionsChromeContext);
}

/** Sync page-level shell chrome into the persistent Admissions layout. */
export function AdmissionsChromeSync({
  pageTitle,
  pageSubtitle,
  sidebarCurrent,
}: {
  pageTitle: string;
  pageSubtitle?: string;
  sidebarCurrent: string;
}) {
  const ctx = useAdmissionsChromeOptional();
  const pathname = usePathname() || "/admissions/dashboard";

  useEffect(() => {
    if (!ctx) return;
    ctx.setChrome(pathname, { pageTitle, pageSubtitle, sidebarCurrent });
  }, [ctx, pathname, pageTitle, pageSubtitle, sidebarCurrent]);

  return null;
}

/**
 * Persistent Admissions application frame.
 * Keeps sidebar / logo / user section mounted across route transitions;
 * only `children` (main content) swap during navigation loading.
 */
export function AdmissionsAppFrame({
  userName,
  roleLabel,
  sidebarLinks,
  modules,
  institutionLabel,
  institutionShortName,
  campusView = null,
  notificationConfig,
  children,
}: {
  userName: string;
  roleLabel: string;
  sidebarLinks: NavLink[];
  modules: OsModule[];
  institutionLabel?: string;
  institutionShortName?: string | null;
  /** Loaded by the server layout. This frame is a client component and only forwards it. */
  campusView?: CampusView | null;
  notificationConfig?: {
    enabled: boolean;
    webPushEnabled: boolean;
    vapidPublicKey: string | null;
    userId: string;
    institutionId: string;
  };
  children: ReactNode;
}) {
  const pathname = usePathname() || "/admissions/dashboard";
  const [override, setOverride] = useState<ChromeOverride | null>(null);

  const derived = useMemo(() => deriveAdmissionsChrome(pathname), [pathname]);
  const chrome = override?.pathname === pathname ? override.chrome : derived;

  const contextValue = useMemo(
    () => ({
      setChrome: (nextPathname: string, next: AdmissionsChromeState) => {
        setOverride({ pathname: nextPathname, chrome: next });
      },
    }),
    [],
  );

  // Print / export surfaces previously rendered without the app shell.
  const shellLess = /\/letter(?:\/|$)/.test(pathname) || /\/reports\/export(?:\/|$)/.test(pathname);

  if (shellLess) {
    return <>{children}</>;
  }

  const notificationsEnabled = Boolean(notificationConfig?.enabled);

  return (
    <AdmissionsChromeContext.Provider value={contextValue}>
      <AdmissionsNotificationProvider
        enabled={notificationsEnabled}
        webPushEnabled={Boolean(notificationConfig?.webPushEnabled)}
        vapidPublicKey={notificationConfig?.vapidPublicKey ?? null}
        userId={notificationConfig?.userId ?? ""}
        institutionId={notificationConfig?.institutionId ?? ""}
      >
        <div className="issm-adm-frame-with-mobile-nav max-w-[100vw] overflow-x-hidden">
          <IssmAppShell
            module="ADMISSIONS"
            pageTitle={chrome.pageTitle}
            pageSubtitle={chrome.pageSubtitle}
            userName={userName}
            roleLabel={roleLabel}
            sidebarLinks={sidebarLinks}
            sidebarCurrent={chrome.sidebarCurrent}
            modules={modules}
            headerExtras={notificationsEnabled ? <AdmissionsNotificationBell /> : undefined}
            suppressPageTitle
            institutionLabel={institutionLabel}
            institutionShortName={institutionShortName}
            campusView={campusView}
          >
            <div className="min-w-0 max-w-full overflow-x-hidden">{children}</div>
          </IssmAppShell>
          {/*
            Integration cutover: mobile bottom nav + More drawer is the only Admissions
            mobile navigation. Shell hamburger/drawer is suppressed via CSS under this frame.
            Desktop AdmissionsSidebar is embedded inside IssmAppShell.
          */}
          <Suspense fallback={null}>
            <AdmissionsMobileNavigation
              links={sidebarLinks}
              current={chrome.sidebarCurrent}
              userName={userName}
              roleLabel={roleLabel}
              institutionLabel={institutionLabel}
              institutionShortName={institutionShortName}
            />
          </Suspense>
        </div>
      </AdmissionsNotificationProvider>
    </AdmissionsChromeContext.Provider>
  );
}
