"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { IssmBreadcrumb } from "@/components/layout/issm-app-shell";

export type ShellPageChromeState = {
  pageTitle?: string;
  pageSubtitle?: string;
  breadcrumbs?: IssmBreadcrumb[];
  institutionLabel?: string;
  institutionShortName?: string | null;
};

type ShellPageChromeContextValue = {
  chrome: ShellPageChromeState;
  setChrome: (next: ShellPageChromeState) => void;
};

const ShellPageChromeContext = createContext<ShellPageChromeContextValue | null>(null);

export function ShellPageChromeProvider({ children }: { children: ReactNode }) {
  const [chrome, setChrome] = useState<ShellPageChromeState>({});
  const value = useMemo(() => ({ chrome, setChrome }), [chrome]);
  return (
    <ShellPageChromeContext.Provider value={value}>{children}</ShellPageChromeContext.Provider>
  );
}

export function useShellPageChrome() {
  return useContext(ShellPageChromeContext);
}

/**
 * Optional per-route chrome overrides for a persistent module layout.
 * Renders nothing; updates the mounted shell topbar/sidebar metadata.
 */
export function ShellPageChrome({
  pageTitle,
  pageSubtitle,
  breadcrumbs,
  institutionLabel,
  institutionShortName,
}: ShellPageChromeState) {
  const ctx = useShellPageChrome();
  const setChrome = ctx?.setChrome;
  const crumbsKey = JSON.stringify(breadcrumbs ?? null);

  useEffect(() => {
    if (!setChrome) return;
    setChrome({
      pageTitle,
      pageSubtitle,
      breadcrumbs,
      institutionLabel,
      institutionShortName,
    });
    return () => {
      setChrome({});
    };
    // crumbsKey stands in for breadcrumbs identity
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional stable serialize
  }, [setChrome, pageTitle, pageSubtitle, crumbsKey, institutionLabel, institutionShortName]);

  return null;
}
