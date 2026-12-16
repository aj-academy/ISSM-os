"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  buildSoftDeskPageKey,
  clearAllSoftDeskCaches,
  SoftDeskPageCache,
  withSoftDeskAuthCampus,
} from "@/lib/academics/soft-desk-page-cache";
import { AcademicOpsPanel } from "@/components/dashboard/academic-ops-panel";
import { DashboardError } from "@/components/dashboard/dashboard-status";
import { DashboardMetricBars } from "@/components/dashboard/dashboard-metric-bars";
import { EmptyDashboardState } from "@/components/dashboard/empty-dashboard-state";
import {
  AcademicsCommandKpi,
  AcademicsCommandKpiGrid,
} from "@/components/dashboard/academics-command-kpi";
import { SectionHeader } from "@/components/dashboard/section-header";
import { TodaysClassesPanel } from "@/components/dashboard/todays-classes-panel";
import { AdmissionsProgressLoader } from "@/components/admissions/ui";
import type { SuperAdminDashboardDto } from "@/types/dashboard";

type OverviewPayload = Pick<
  SuperAdminDashboardDto,
  | "activeStudents"
  | "activeStudentsCountIncomplete"
  | "activeFaculty"
  | "activeFacultyCountIncomplete"
  | "activeEnrolments"
  | "activeEnrolmentsCountIncomplete"
  | "pendingImportMappings"
> & { ok?: boolean; message?: string; timings?: Record<string, number> };

type WidgetsPayload = Pick<
  SuperAdminDashboardDto,
  | "activeProgrammes"
  | "activeAssignments"
  | "studentsWithoutEnrolment"
  | "structure"
  | "structureCountsIncomplete"
  | "recent"
  | "todaysClasses"
  | "academicOps"
> & { ok?: boolean; message?: string; timings?: Record<string, number> };

type LoadPhase = "overview" | "widgets" | "ready" | "error";

/**
 * Admissions-style deferred desk: shell paints immediately, overview KPIs first,
 * then secondary structure/ops widgets. Never paints fake zero KPIs while pending.
 */
export function AdminDashboardDesk({
  configured,
  deskAuthKey = "session",
  selectedCampusId = null,
}: {
  configured: boolean;
  deskAuthKey?: string;
  selectedCampusId?: string | null;
}) {
  const router = useRouter();
  const baseCampusId = selectedCampusId ?? null;
  const [campusOverride, setCampusOverride] = useState<{ base: string | null; value: string } | null>(null);
  const activeCampusId =
    campusOverride && campusOverride.base === baseCampusId
      ? campusOverride.value || null
      : baseCampusId;
  const [phase, setPhase] = useState<LoadPhase>("overview");
  const [error, setError] = useState<string | undefined>();
  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [widgets, setWidgets] = useState<WidgetsPayload | null>(null);
  const [firstUsableMs, setFirstUsableMs] = useState<number | null>(null);
  const [fullyLoadedMs, setFullyLoadedMs] = useState<number | null>(null);
  const startedAtRef = useRef<number>(0);
  const abortRef = useRef<AbortController | null>(null);
  const fetchGenRef = useRef(0);
  const overviewCacheRef = useRef(new SoftDeskPageCache<OverviewPayload>({ ttlMs: 120_000, maxEntries: 12 }));
  const widgetsCacheRef = useRef(new SoftDeskPageCache<WidgetsPayload>({ ttlMs: 120_000, maxEntries: 12 }));

  const effectiveAuthKey =
    activeCampusId && deskAuthKey !== "session"
      ? withSoftDeskAuthCampus(deskAuthKey, activeCampusId)
      : deskAuthKey;

  useEffect(() => {
    const onCampusChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ campusId?: string | null }>).detail;
      // Include All (null) so GSA/multi-campus SoftDesk does not keep the prior campus override.
      if (detail && "campusId" in detail) {
        setCampusOverride({ base: baseCampusId, value: detail.campusId ?? "" });
      }
    };
    window.addEventListener("issm:campus-changed", onCampusChanged);
    return () => window.removeEventListener("issm:campus-changed", onCampusChanged);
  }, [baseCampusId]);

  useEffect(() => {
    const ovCache = overviewCacheRef.current;
    const wgCache = widgetsCacheRef.current;
    return () => {
      ovCache.dispose();
      wgCache.dispose();
    };
  }, []);

  useEffect(() => {
    if (!configured) return;
    const gen = ++fetchGenRef.current;
    abortRef.current?.abort();
    const abort = new AbortController();
    abortRef.current = abort;
    startedAtRef.current = Date.now();
    let cancelled = false;

    const ovCache = overviewCacheRef.current;
    const wgCache = widgetsCacheRef.current;
    ovCache.bindAuthKey(effectiveAuthKey);
    wgCache.bindAuthKey(effectiveAuthKey);

    const ovKey = buildSoftDeskPageKey(
      { authKey: effectiveAuthKey, resource: "academics-dashboard-overview" },
      { campus: activeCampusId ?? "default" },
    );
    const wgKey = buildSoftDeskPageKey(
      { authKey: effectiveAuthKey, resource: "academics-dashboard-widgets" },
      { campus: activeCampusId ?? "default" },
    );

    const cachedOverview = ovCache.get(ovKey)?.rows[0] ?? null;
    const cachedWidgets = wgCache.get(wgKey)?.rows[0] ?? null;
    if (cachedOverview && cachedWidgets) {
      setError(undefined);
      setOverview(cachedOverview);
      setWidgets(cachedWidgets);
      setPhase("ready");
      setFirstUsableMs(Date.now() - startedAtRef.current);
      setFullyLoadedMs(Date.now() - startedAtRef.current);
      return () => {
        cancelled = true;
        abort.abort();
      };
    }

    setError(undefined);
    setOverview(cachedOverview);
    setWidgets(cachedWidgets);
    setPhase(cachedOverview ? "widgets" : "overview");

    const expectedCampusId =
      activeCampusId && /^[0-9a-f-]{36}$/i.test(activeCampusId) ? activeCampusId : undefined;

    void (async () => {
      try {
        const body = JSON.stringify({ debugTiming: true, expectedCampusId });
        const overviewPromise = cachedOverview
          ? Promise.resolve({ status: 200, json: cachedOverview })
          : fetch("/api/academics/admin/dashboard/overview", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body,
              signal: abort.signal,
              cache: "no-store",
            }).then(async (r) => ({ status: r.status, json: (await r.json()) as OverviewPayload }));
        // Fire widgets in parallel with overview on cold load (do not block KPIs on secondary panels).
        const widgetsPromise = cachedWidgets
          ? Promise.resolve({ status: 200, json: cachedWidgets })
          : fetch("/api/academics/admin/dashboard/widgets", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body,
              signal: abort.signal,
              cache: "no-store",
            }).then(async (r) => ({ status: r.status, json: (await r.json()) as WidgetsPayload }));

        const overviewRes = await overviewPromise;
        if (cancelled || abort.signal.aborted || gen !== fetchGenRef.current) return;
        if (overviewRes.status === 403 || overviewRes.status === 401) {
          clearAllSoftDeskCaches();
          setOverview(null);
          setWidgets(null);
          setError(overviewRes.json.message ?? "Your campus access has changed.");
          setPhase("error");
          router.refresh();
          return;
        }
        if (overviewRes.status >= 400 || overviewRes.json.ok === false) {
          setError(overviewRes.json.message ?? "Dashboard overview could not be loaded.");
          setPhase("error");
          return;
        }
        if (!cachedOverview) {
          ovCache.set(ovKey, { rows: [overviewRes.json], total: 1 });
        }
        setOverview(overviewRes.json);
        setFirstUsableMs(Date.now() - startedAtRef.current);
        setPhase(cachedWidgets ? "ready" : "widgets");

        const widgetsRes = await widgetsPromise;
        if (cancelled || abort.signal.aborted || gen !== fetchGenRef.current) return;
        if (widgetsRes.status === 403 || widgetsRes.status === 401) {
          clearAllSoftDeskCaches();
          setOverview(null);
          setWidgets(null);
          setError(widgetsRes.json.message ?? "Your campus access has changed.");
          setPhase("error");
          router.refresh();
          return;
        }
        if (widgetsRes.status >= 400 || widgetsRes.json.ok === false) {
          setError(widgetsRes.json.message ?? "Secondary dashboard widgets could not be loaded.");
          setPhase("ready");
          setFullyLoadedMs(Date.now() - startedAtRef.current);
          return;
        }
        if (!cachedWidgets) {
          wgCache.set(wgKey, { rows: [widgetsRes.json], total: 1 });
        }
        setWidgets(widgetsRes.json);
        setFullyLoadedMs(Date.now() - startedAtRef.current);
        setPhase("ready");
      } catch (err) {
        if (cancelled || abort.signal.aborted || gen !== fetchGenRef.current) return;
        setError(err instanceof Error ? err.message : "Dashboard could not be loaded.");
        setPhase("error");
      }
    })();

    return () => {
      cancelled = true;
      abort.abort();
    };
  }, [configured, effectiveAuthKey, activeCampusId, router]);

  if (!configured) return null;

  const pendingValue = "—";
  const studentsValue =
    overview == null
      ? pendingValue
      : overview.activeStudentsCountIncomplete
        ? pendingValue
        : overview.activeStudents;
  const facultyValue =
    overview == null
      ? pendingValue
      : overview.activeFacultyCountIncomplete
        ? pendingValue
        : overview.activeFaculty;
  const enrolmentsValue =
    overview == null
      ? pendingValue
      : overview.activeEnrolmentsCountIncomplete
        ? pendingValue
        : overview.activeEnrolments;
  const pendingMappingsValue = overview == null ? pendingValue : overview.pendingImportMappings;

  const showEmpty =
    overview != null &&
    !overview.activeStudentsCountIncomplete &&
    !overview.activeFacultyCountIncomplete &&
    overview.activeStudents === 0 &&
    overview.activeFaculty === 0;

  return (
    <>
      {error && phase === "error" ? <DashboardError message={error} /> : null}
      {error && phase !== "error" ? (
        <p className="text-sm text-muted-foreground" role="status">
          {error}
        </p>
      ) : null}

      {showEmpty ? (
        <EmptyDashboardState
          title="No students have been added yet"
          description="Institution counts will appear after student and faculty profiles are created."
          actionHref="/academics/admin/students"
          actionLabel="Add students"
        />
      ) : null}

      <section className="space-y-2.5">
        <SectionHeader
          title="Academics Command Center"
          description="Live academic counts for the selected campus."
        />
        <AcademicsCommandKpiGrid>
          <AcademicsCommandKpi
            label="Active students"
            value={studentsValue}
            href="/academics/admin/students"
            icon="students"
            tone="brand"
            hint="Open student directory"
          />
          <AcademicsCommandKpi
            label="Faculty"
            value={facultyValue}
            href="/academics/admin/faculty"
            icon="faculty"
            tone="default"
            hint="Open faculty directory"
          />
          <AcademicsCommandKpi
            label="Active enrolments"
            value={enrolmentsValue}
            href="/academics/admin/students"
            icon="enrolments"
            tone="success"
            hint="Students with academic placement"
          />
          <AcademicsCommandKpi
            label="Needs attention"
            value={pendingMappingsValue}
            href="/academics/admin/pending-mappings"
            icon="attention"
            tone="warning"
            hint="Pending academic mappings"
          />
        </AcademicsCommandKpiGrid>
        {phase === "overview" ? (
          <div className="pt-1" aria-live="polite">
            <AdmissionsProgressLoader
              label="Loading overview counts"
              detail="Fetching academic KPIs…"
              tone="brand"
            />
          </div>
        ) : null}
      </section>

      {phase === "widgets" || (phase === "ready" && !widgets) ? (
        <div className="pt-1" aria-live="polite">
          <AdmissionsProgressLoader
            label="Loading structure and operations"
            detail="Academic overview and needs-attention panels…"
            tone="brand"
          />
        </div>
      ) : null}

      {widgets ? (
        <>
          <section className="grid gap-3 lg:grid-cols-2">
            {widgets.structureCountsIncomplete ? (
              <section className="rounded-md border border-[var(--issm-line)] bg-white p-3">
                <h2 className="text-[14px] font-semibold text-[var(--issm-ink)]">Academic Structure</h2>
                <p className="mt-2 text-[12px] text-[var(--issm-muted)]" role="status">
                  Structure counts are temporarily unavailable. Totals are not shown as zero.
                </p>
              </section>
            ) : (
              <DashboardMetricBars
                title="Academic Structure"
                items={[
                  {
                    label: "Programmes",
                    value: widgets.structure.programmes,
                    href: "/academics/admin/academic?tab=programmes",
                  },
                  {
                    label: "Batches",
                    value: widgets.structure.batches,
                    href: "/academics/admin/academic?tab=batches",
                  },
                  {
                    label: "Semesters",
                    value: widgets.structure.semesters,
                    href: "/academics/admin/academic?tab=semesters",
                  },
                  {
                    label: "Sections",
                    value: widgets.structure.sections,
                    href: "/academics/admin/academic?tab=sections",
                  },
                  {
                    label: "Subjects",
                    value: widgets.structure.subjects,
                    href: "/academics/admin/academic?tab=subjects",
                  },
                ]}
              />
            )}
            <DashboardMetricBars
              title="Marks workflow"
              items={[
                {
                  label: "Not started",
                  value: widgets.academicOps.marks.notStarted,
                  href: "/academics/admin/marks",
                },
                {
                  label: "Draft",
                  value: widgets.academicOps.marks.draft,
                  href: "/academics/admin/marks",
                },
                {
                  label: "Submitted",
                  value: widgets.academicOps.marks.submitted,
                  href: "/academics/admin/marks",
                },
                {
                  label: "Locked",
                  value: widgets.academicOps.marks.locked,
                  href: "/academics/admin/marks",
                },
                {
                  label: "Published",
                  value: widgets.academicOps.marks.published,
                  href: "/academics/admin/marks",
                },
              ]}
            />
          </section>

          <AcademicOpsPanel
            ops={widgets.academicOps}
            roleVariant="admin"
            assessmentsHref="/academics/admin/assessments"
            marksHref="/academics/admin/marks"
            notificationsHref="/academics/admin/notifications"
            announcementsHref="/academics/admin/announcements"
            documentsHref="/academics/admin/documents"
            showQuickActions={false}
          />

          <TodaysClassesPanel metric={widgets.todaysClasses} />
        </>
      ) : null}

      {process.env.NODE_ENV !== "production" && (firstUsableMs != null || fullyLoadedMs != null) ? (
        <p className="sr-only" data-dashboard-timing={`${firstUsableMs ?? ""}:${fullyLoadedMs ?? ""}`}>
          Dashboard first usable {firstUsableMs ?? "—"}ms, fully loaded {fullyLoadedMs ?? "—"}ms
        </p>
      ) : null}
    </>
  );
}
