"use client";

import { useEffect, useRef, useState } from "react";
import { CAMPUS_CHANGED_EVENT } from "@/components/layout/campus-selector";
import { DashboardError } from "@/components/dashboard/dashboard-status";
import { SuperAdminDashboardView } from "@/components/super-admin/dashboard-view";
import {
  SoftDeskPageCache,
  buildSoftDeskPageKey,
  clearAllSoftDeskCaches,
} from "@/lib/academics/soft-desk-page-cache";
import { IssmLoader } from "@/components/ux/issm-loader";
import type { GlobalSuperAdminDashboardDto } from "@/server/services/global-admin/dashboard";
import type { PlatformDataOverviewDto } from "@/server/services/global-admin/platform-data";
import type { PlatformStorageOverviewDto } from "@/server/services/global-admin/platform-storage";

type OverviewResponse = GlobalSuperAdminDashboardDto & {
  ok?: boolean;
  message?: string;
};

type SecondaryResponse = {
  ok?: boolean;
  message?: string;
  platformData?: PlatformDataOverviewDto | null;
  storageOverview?: PlatformStorageOverviewDto | null;
  platformDataError?: string;
  storageError?: string;
};

type CampusStamp = { campusId: string | null; campusName?: string };

function campusCacheKey(campusId: string | null) {
  return campusId ?? "all";
}

/**
 * SoftDesk-style GSA dashboard: primary KPIs first, deferred platform/storage,
 * campus-changed refetch without waiting on a full RSC remount.
 */
export function SuperAdminDashboardDesk({
  initialData,
  initialLoadError,
  initialCampusId = null,
}: {
  initialData: GlobalSuperAdminDashboardDto | null;
  initialLoadError?: string;
  initialCampusId?: string | null;
}) {
  const [campusStamp, setCampusStamp] = useState<CampusStamp>({
    campusId: initialCampusId,
  });
  const [data, setData] = useState<GlobalSuperAdminDashboardDto | null>(initialData);
  const [loadError, setLoadError] = useState<string | undefined>(initialLoadError);
  const [platformData, setPlatformData] = useState<PlatformDataOverviewDto | null>(null);
  const [storageOverview, setStorageOverview] = useState<PlatformStorageOverviewDto | null>(null);
  const [platformDataError, setPlatformDataError] = useState<string | undefined>();
  const [storageError, setStorageError] = useState<string | undefined>();
  const [kpiPending, setKpiPending] = useState(false);
  const [secondaryPending, setSecondaryPending] = useState(Boolean(initialData));
  const overviewCacheRef = useRef(
    new SoftDeskPageCache<OverviewResponse>({ ttlMs: 120_000, maxEntries: 8 }),
  );
  const seededRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const genRef = useRef(0);

  useEffect(() => {
    const cache = overviewCacheRef.current;
    return () => cache.dispose();
  }, []);

  useEffect(() => {
    const onCampusChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ campusId?: string | null; campusName?: string }>).detail;
      setCampusStamp({
        campusId: detail?.campusId ?? null,
        campusName: detail?.campusName,
      });
    };
    window.addEventListener(CAMPUS_CHANGED_EVENT, onCampusChanged);
    return () => window.removeEventListener(CAMPUS_CHANGED_EVENT, onCampusChanged);
  }, []);

  useEffect(() => {
    const gen = ++genRef.current;
    abortRef.current?.abort();
    const abort = new AbortController();
    abortRef.current = abort;

    const campusKey = campusCacheKey(campusStamp.campusId);
    const cache = overviewCacheRef.current;
    cache.bindAuthKey(`gsa-dashboard:${campusKey}`);
    const ovKey = buildSoftDeskPageKey(
      { authKey: `gsa-dashboard:${campusKey}`, resource: "gsa-dashboard-overview" },
      { campus: campusKey },
    );

    if (!seededRef.current && initialData && campusStamp.campusId === initialCampusId) {
      cache.set(ovKey, { rows: [initialData], total: 1 });
      seededRef.current = true;
    }

    const cached = cache.get(ovKey)?.rows[0] ?? null;

    // Never show previous-campus KPIs under the newly selected campus label.
    if (cached) {
      setData(cached);
      setLoadError(undefined);
      setKpiPending(false);
    } else {
      setData(null);
      setPlatformData(null);
      setStorageOverview(null);
      setPlatformDataError(undefined);
      setStorageError(undefined);
      setKpiPending(true);
    }

    void (async () => {
      try {
        let overview = cached;
        if (!overview) {
          const overviewRes = await fetch("/api/super-admin/dashboard/overview", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              debugTiming: true,
              expectedCampusId: campusStamp.campusId,
              expectAllCampuses: campusStamp.campusId == null,
            }),
            signal: abort.signal,
            cache: "no-store",
          }).then(async (r) => ({
            status: r.status,
            json: (await r.json()) as OverviewResponse,
          }));

          if (abort.signal.aborted || gen !== genRef.current) return;

          if (overviewRes.status === 401 || overviewRes.status === 403) {
            clearAllSoftDeskCaches();
            setData(null);
            setLoadError(overviewRes.json.message ?? "Your campus access has changed.");
            setKpiPending(false);
            return;
          }
          if (overviewRes.status === 409) {
            return;
          }
          if (overviewRes.status >= 400 || overviewRes.json.ok === false) {
            setData(null);
            setLoadError(overviewRes.json.message ?? "Dashboard could not be loaded.");
            setKpiPending(false);
            return;
          }
          overview = overviewRes.json;
          cache.set(ovKey, { rows: [overview], total: 1 });
          setData(overview);
          setLoadError(undefined);
          setKpiPending(false);
        }

        setSecondaryPending(true);
        const secondaryRes = await fetch("/api/super-admin/dashboard/secondary", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
          signal: abort.signal,
          cache: "no-store",
        }).then(async (r) => ({
          status: r.status,
          json: (await r.json()) as SecondaryResponse,
        }));

        if (abort.signal.aborted || gen !== genRef.current) return;
        if (secondaryRes.status >= 400 || secondaryRes.json.ok === false) {
          setPlatformData(null);
          setStorageOverview(null);
          setPlatformDataError(secondaryRes.json.message ?? "Platform data could not be loaded.");
          setStorageError(secondaryRes.json.message ?? "Storage could not be loaded.");
          setSecondaryPending(false);
          return;
        }
        setPlatformData(secondaryRes.json.platformData ?? null);
        setStorageOverview(secondaryRes.json.storageOverview ?? null);
        setPlatformDataError(secondaryRes.json.platformDataError);
        setStorageError(secondaryRes.json.storageError);
        setSecondaryPending(false);
      } catch (err) {
        if (abort.signal.aborted || gen !== genRef.current) return;
        setLoadError(err instanceof Error ? err.message : "Dashboard could not be loaded.");
        setKpiPending(false);
        setSecondaryPending(false);
      }
    })();

    return () => {
      abort.abort();
    };
  }, [campusStamp.campusId, initialCampusId, initialData]);

  if (loadError && !data) {
    return <DashboardError message={loadError} />;
  }

  if (!data) {
    return (
      <div className="flex min-h-[12rem] items-center justify-center" aria-busy="true">
        <IssmLoader variant="section" label={kpiPending ? "Loading campus overview…" : "Loading dashboard…"} />
      </div>
    );
  }

  return (
    <div className="relative">
      {kpiPending ? (
        <div className="mb-3" aria-live="polite">
          <IssmLoader variant="inline" label="Updating campus overview…" />
        </div>
      ) : null}
      <SuperAdminDashboardView
        data={data}
        platformData={platformData}
        storageOverview={storageOverview}
        platformDataError={platformDataError}
        storageError={storageError}
      />
      {secondaryPending && !platformData && !storageOverview ? (
        <div className="mt-3" aria-live="polite">
          <IssmLoader variant="inline" label="Loading platform panels…" />
        </div>
      ) : null}
    </div>
  );
}
