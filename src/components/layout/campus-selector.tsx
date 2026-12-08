"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CAMPUS_QUERY_PARAM, type CampusView } from "@/lib/campus/view-context";
import { clearAllSoftDeskCaches } from "@/lib/academics/soft-desk-page-cache";
import { setCampusViewAction } from "@/server/actions/campus-view";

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
          value={view.selected?.id ?? ""}
          disabled={pending || view.campuses.length === 0}
          onChange={(event) => onChoose(event.target.value)}
          className="mt-1 h-8 w-full cursor-pointer rounded border border-[var(--issm-line)] bg-white px-2 text-[12px] text-[var(--issm-ink)]"
        >
          <option value="">Select a campus</option>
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
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const requested = searchParams.get(CAMPUS_QUERY_PARAM);
  const syncedRequest = useRef<string | null>(null);

  useEffect(() => {
    if (!requested || requested === view.selected?.id || syncedRequest.current === requested) return;
    syncedRequest.current = requested;
    startTransition(async () => {
      const result = await setCampusViewAction(requested);
      if (!result.ok) {
        setError(result.message);
        const params = new URLSearchParams(searchParams.toString());
        params.delete(CAMPUS_QUERY_PARAM);
        const next = params.toString();
        router.replace(next ? `${pathname}?${next}` : pathname);
        return;
      }
      clearAllSoftDeskCaches();
      router.refresh();
    });
  }, [pathname, requested, router, searchParams, view.selected?.id]);

  function choose(campusId: string) {
    if (!campusId) return;
    const params = new URLSearchParams(searchParams.toString());
    params.set(CAMPUS_QUERY_PARAM, campusId);
    startTransition(async () => {
      setError(null);
      const result = await setCampusViewAction(campusId);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      clearAllSoftDeskCaches();
      router.push(`${pathname}?${params.toString()}`);
      router.refresh();
    });
  }

  return <CampusSelectorView view={view} pending={pending} error={error} onChoose={choose} />;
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
