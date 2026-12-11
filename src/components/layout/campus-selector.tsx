"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  CAMPUS_ALL_VALUE,
  CAMPUS_QUERY_PARAM,
  type CampusView,
} from "@/lib/campus/view-context";
import { shouldSkipCampusRouterRefresh } from "@/lib/campus/campus-switch-refresh";
import { clearAllSoftDeskCaches, softReplaceUrl } from "@/lib/academics/soft-desk-page-cache";

function refreshAfterCampusSwitch(pathname: string, router: { refresh: () => void }, startTransition: (cb: () => void) => void) {
  // SoftDesk / Users routes become data-ready via campus-changed listeners.
  // Full RSC remount remains for cookie-scoped pages without a SoftDesk path.
  if (shouldSkipCampusRouterRefresh(pathname)) return;
  startTransition(() => router.refresh());
}

export const CAMPUS_CHANGED_EVENT = "issm:campus-changed";

async function postCampusSwitch(
  campusId: string,
  signal: AbortSignal,
): Promise<
  { ok: true; campusId: string | null; campusName?: string } | { ok: false; message: string }
> {
  const response = await fetch("/api/campus-view", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ campusId }),
    signal,
    cache: "no-store",
  });
  const payload = (await response.json().catch(() => null)) as
    | { ok?: boolean; campusId?: string | null; campusName?: string; message?: string }
    | null;
  if (!response.ok || !payload?.ok) {
    return {
      ok: false,
      message: payload?.message ?? "Campus view could not be updated.",
    };
  }
  return {
    ok: true,
    campusId: payload.campusId === undefined ? campusId : payload.campusId,
    campusName: payload.campusName,
  };
}

export function CampusSelectorView({
  view,
  pending,
  error,
  onChoose,
}: {
  view: CampusView;
  pending: boolean;
  error: string | null;
  onChoose: (campusId: string) => void;
}) {
  return (
    <div
      className="border-b border-[var(--issm-line)] px-3 py-2"
      data-testid="campus-selector"
      aria-busy={pending}
    >
      <label className="block text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
        Campus
        <select
          aria-label="Campus"
          value={view.selected?.id ?? (view.allowAllOption ? CAMPUS_ALL_VALUE : "")}
          disabled={pending || view.campuses.length === 0}
          onChange={(event) => onChoose(event.target.value)}
          className="mt-1 h-8 w-full cursor-pointer rounded border border-[var(--issm-line)] bg-white px-2 text-[12px] text-[var(--issm-ink)]"
        >
          {view.allowAllOption ? (
            <option value={CAMPUS_ALL_VALUE}>All</option>
          ) : (
            <option value="">Select a campus</option>
          )}
          {view.campuses.map((campus) => (
            <option key={campus.id} value={campus.id}>
              {campus.name}
            </option>
          ))}
        </select>
      </label>
      {view.selected ? (
        <p className="mt-1 text-[11px] font-semibold text-[var(--issm-navy)]" data-testid="campus-viewing-badge">
          Viewing: {view.selected.name}
          {pending ? " (switching…)" : ""}
        </p>
      ) : view.allowAllOption && view.campuses.length > 0 ? (
        <p className="mt-1 text-[11px] font-semibold text-[var(--issm-navy)]" data-testid="campus-viewing-badge">
          Viewing: All
          {pending ? " (switching…)" : ""}
        </p>
      ) : (
        <p className="mt-1 text-[10px] text-[var(--issm-muted)]">Choose a campus before campus-sensitive changes.</p>
      )}
      {view.campuses.length === 0 ? (
        <p className="mt-1 text-[10px] text-[var(--issm-muted)]">No active campuses are available.</p>
      ) : null}
      {error ? (
        <p className="mt-1 text-[10px] text-[var(--issm-danger)]" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function CampusSelector({ view }: { view: CampusView }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [, startTransition] = useTransition();
  const [switching, setSwitching] = useState(false);
  const [optimisticCampusId, setOptimisticCampusId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requested = searchParams.get(CAMPUS_QUERY_PARAM);
  const syncedRequest = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const switchSeqRef = useRef(0);

  const effectiveOptimisticId =
    optimisticCampusId === CAMPUS_ALL_VALUE
      ? view.selected != null
        ? CAMPUS_ALL_VALUE
        : null
      : optimisticCampusId && optimisticCampusId !== view.selected?.id
        ? optimisticCampusId
        : null;

  useEffect(() => {
    if (!requested || requested === view.selected?.id || syncedRequest.current === requested) return;
    syncedRequest.current = requested;
    const seq = ++switchSeqRef.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setSwitching(true);
    setOptimisticCampusId(requested);

    void postCampusSwitch(requested, controller.signal)
      .then((result) => {
        if (controller.signal.aborted || seq !== switchSeqRef.current) return;
        setSwitching(false);
        if (!result.ok) {
          setOptimisticCampusId(null);
          clearAllSoftDeskCaches();
          setError(result.message);
          const params = new URLSearchParams(searchParams.toString());
          params.delete(CAMPUS_QUERY_PARAM);
          const next = params.toString();
          softReplaceUrl(next ? `${pathname}?${next}` : pathname);
          startTransition(() => router.refresh());
          return;
        }
        window.dispatchEvent(
          new CustomEvent(CAMPUS_CHANGED_EVENT, {
            detail: { campusId: result.campusId, campusName: result.campusName },
          }),
        );
        refreshAfterCampusSwitch(pathname, router, startTransition);
      })
      .catch(() => {
        if (controller.signal.aborted || seq !== switchSeqRef.current) return;
        setSwitching(false);
        setOptimisticCampusId(null);
      });
  }, [pathname, requested, router, searchParams, view.selected?.id]);

  function choose(campusId: string) {
    if (!campusId) return;
    if (campusId === CAMPUS_ALL_VALUE && !view.allowAllOption) return;
    const seq = ++switchSeqRef.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setError(null);
    setOptimisticCampusId(campusId);
    setSwitching(true);

    const params = new URLSearchParams(searchParams.toString());
    if (campusId === CAMPUS_ALL_VALUE) {
      params.delete(CAMPUS_QUERY_PARAM);
    } else {
      params.set(CAMPUS_QUERY_PARAM, campusId);
    }
    const qs = params.toString();
    softReplaceUrl(qs ? `${pathname}?${qs}` : pathname);

    void postCampusSwitch(campusId, controller.signal)
      .then((result) => {
        if (controller.signal.aborted || seq !== switchSeqRef.current) return;
        setSwitching(false);
        if (!result.ok) {
          setOptimisticCampusId(null);
          clearAllSoftDeskCaches();
          setError(result.message);
          startTransition(() => router.refresh());
          return;
        }
        window.dispatchEvent(
          new CustomEvent(CAMPUS_CHANGED_EVENT, {
            detail: { campusId: result.campusId, campusName: result.campusName },
          }),
        );
        refreshAfterCampusSwitch(pathname, router, startTransition);
      })
      .catch(() => {
        if (controller.signal.aborted || seq !== switchSeqRef.current) return;
        setSwitching(false);
        setOptimisticCampusId(null);
        setError("Campus switch was interrupted. Please try again.");
      });
  }

  const optimisticSelected =
    effectiveOptimisticId === CAMPUS_ALL_VALUE
      ? null
      : effectiveOptimisticId
        ? view.campuses.find((campus) => campus.id === effectiveOptimisticId) ?? view.selected
        : view.selected;

  const effectiveView: CampusView = {
    ...view,
    selected: optimisticSelected,
    selectionRequired: optimisticSelected == null,
  };

  return (
    <CampusSelectorView
      view={effectiveView}
      pending={switching}
      error={error}
      onChoose={choose}
    />
  );
}

export function CampusViewingBadge({ name }: { name: string }) {
  return (
    <span
      data-testid="campus-viewing-badge"
      className="inline-flex items-center rounded-full border border-[var(--issm-line)] bg-white px-2.5 py-1 text-[11px] font-semibold text-[var(--issm-navy)]"
    >
      Viewing: {name}
    </span>
  );
}
