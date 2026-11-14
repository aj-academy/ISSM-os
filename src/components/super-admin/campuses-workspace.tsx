"use client";

import { useMemo, useState, useTransition } from "react";
import { useDirtyNavigationGuard } from "@/components/drafts/use-dirty-navigation-guard";
import { useRouter } from "next/navigation";
import { AcademicConfirmDialog } from "@/components/academic/academic-confirm-dialog";
import { Button } from "@/components/ui/button";
import type { CampusOption } from "@/lib/campus/view-context";
import { updateCampusAction } from "@/server/actions/campus-admin";

type CampusDraft = { name: string; displayOrder: string; status: "ACTIVE" | "INACTIVE" };

export function planCampusSave(
  campus: CampusOption,
  draft: { status: "ACTIVE" | "INACTIVE" } | undefined,
): { confirm: CampusOption | null; persist: boolean } {
  if (!draft) return { confirm: null, persist: false };
  if (draft.status === "INACTIVE" && campus.status !== "INACTIVE") {
    return { confirm: campus, persist: false };
  }
  return { confirm: null, persist: true };
}

export function planCampusDeactivationChoice(choice: "confirm" | "cancel"): { persist: boolean } {
  return { persist: choice === "confirm" };
}

function draftFor(campus: CampusOption): CampusDraft {
  return {
    name: campus.name,
    displayOrder: String(campus.displayOrder),
    status: campus.status === "INACTIVE" ? "INACTIVE" : "ACTIVE",
  };
}

export function SuperAdminCampusesWorkspaceView({
  campuses,
  drafts,
  error,
  pending,
  confirmCampus,
  onDraft,
  onSave,
  onCancelDeactivate,
  onConfirmDeactivate,
}: {
  campuses: CampusOption[];
  drafts: Record<string, CampusDraft>;
  error: string | null;
  pending: boolean;
  confirmCampus: CampusOption | null;
  onDraft: (campusId: string, patch: Partial<CampusDraft>) => void;
  onSave: (campus: CampusOption) => void;
  onCancelDeactivate: () => void;
  onConfirmDeactivate: () => void;
}) {
  return (
    <div className="space-y-4">
      {error ? (
        <p className="text-sm text-[var(--issm-danger)]" role="alert">
          {error}
        </p>
      ) : null}
      <p className="text-sm text-muted-foreground">
        Campus code stays stable. Deactivating a campus is blocked while staff still have an active assignment there.
      </p>
      <div className="min-w-0 max-w-full overflow-x-auto max-[1024px]:[contain:inline-size]">
        <table className="hidden w-full min-w-[720px] text-left text-sm min-[1025px]:table">
          <thead>
            <tr className="border-b border-[var(--issm-line)] text-muted-foreground">
              <th className="py-2 pr-3 font-medium">Code</th>
              <th className="py-2 pr-3 font-medium">Name</th>
              <th className="py-2 pr-3 font-medium">Order</th>
              <th className="py-2 pr-3 font-medium">Status</th>
              <th className="py-2 font-medium">Save</th>
            </tr>
          </thead>
          <tbody>
            {campuses.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-6 text-muted-foreground">
                  No campuses are available for this institution.
                </td>
              </tr>
            ) : null}
            {campuses.map((campus) => {
              const draft = drafts[campus.id];
              if (!draft) return null;
              return (
                <tr key={campus.id} className="border-b border-[var(--issm-line)]/70">
                  <td className="py-2 pr-3 font-medium">{campus.code}</td>
                  <td className="py-2 pr-3">
                    <input
                      aria-label={`${campus.code} name`}
                      value={draft.name}
                      onChange={(event) => onDraft(campus.id, { name: event.target.value })}
                      className="h-8 w-full rounded border border-[var(--issm-line)] bg-white px-2"
                    />
                  </td>
                  <td className="py-2 pr-3">
                    <input
                      aria-label={`${campus.code} display order`}
                      type="number"
                      value={draft.displayOrder}
                      onChange={(event) => onDraft(campus.id, { displayOrder: event.target.value })}
                      className="h-8 w-24 rounded border border-[var(--issm-line)] bg-white px-2"
                    />
                  </td>
                  <td className="py-2 pr-3">
                    <select
                      aria-label={`${campus.code} status`}
                      value={draft.status}
                      onChange={(event) =>
                        onDraft(campus.id, {
                          status: event.target.value === "INACTIVE" ? "INACTIVE" : "ACTIVE",
                        })
                      }
                      className="h-8 rounded border border-[var(--issm-line)] bg-white px-2"
                    >
                      <option value="ACTIVE">Active</option>
                      <option value="INACTIVE">Inactive</option>
                    </select>
                  </td>
                  <td className="py-2">
                    <Button
                      type="button"
                      size="compact"
                      disabled={pending}
                      aria-label={`Save ${campus.code}`}
                      onClick={() => onSave(campus)}
                    >
                      Save
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ul className="m-0 min-w-0 list-none space-y-3 p-0 min-[1025px]:hidden">
        {campuses.map((campus) => {
          const draft = drafts[campus.id];
          if (!draft) return null;
          return (
            <li key={`card-${campus.id}`} className="min-w-0 rounded-lg border border-[var(--issm-line)] bg-white p-3">
              <p className="m-0 text-sm font-semibold">{campus.code}</p>
              <label className="mt-2 block text-xs font-semibold text-muted-foreground">
                Name
                <input
                  aria-label={`${campus.code} name`}
                  value={draft.name}
                  onChange={(event) => onDraft(campus.id, { name: event.target.value })}
                  className="mt-1 h-11 w-full rounded border border-[var(--issm-line)] bg-white px-2 text-sm"
                />
              </label>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <label className="block text-xs font-semibold text-muted-foreground">
                  Order
                  <input
                    aria-label={`${campus.code} display order`}
                    type="number"
                    value={draft.displayOrder}
                    onChange={(event) => onDraft(campus.id, { displayOrder: event.target.value })}
                    className="mt-1 h-11 w-full rounded border border-[var(--issm-line)] bg-white px-2 text-sm"
                  />
                </label>
                <label className="block text-xs font-semibold text-muted-foreground">
                  Status
                  <select
                    aria-label={`${campus.code} status`}
                    value={draft.status}
                    onChange={(event) =>
                      onDraft(campus.id, {
                        status: event.target.value === "INACTIVE" ? "INACTIVE" : "ACTIVE",
                      })
                    }
                    className="mt-1 h-11 w-full rounded border border-[var(--issm-line)] bg-white px-2 text-sm"
                  >
                    <option value="ACTIVE">Active</option>
                    <option value="INACTIVE">Inactive</option>
                  </select>
                </label>
              </div>
              <Button
                type="button"
                size="compact"
                disabled={pending}
                aria-label={`Save ${campus.code}`}
                className="mt-3 h-11"
                onClick={() => onSave(campus)}
              >
                Save
              </Button>
            </li>
          );
        })}
      </ul>
      {confirmCampus ? (
        <AcademicConfirmDialog
          title="Deactivate campus"
          message={`Deactivate ${confirmCampus.name}? Staff with an active assignment there must be closed first.`}
          confirmLabel="Deactivate"
          destructive
          pending={pending}
          onClose={onCancelDeactivate}
          onConfirm={onConfirmDeactivate}
        />
      ) : null}
    </div>
  );
}

export function SuperAdminCampusesWorkspace({
  campuses,
  loadError,
}: {
  campuses: CampusOption[];
  loadError?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(loadError ?? null);
  const [confirmCampus, setConfirmCampus] = useState<CampusOption | null>(null);
  const [drafts, setDrafts] = useState<Record<string, CampusDraft>>(() =>
    Object.fromEntries(campuses.map((campus) => [campus.id, draftFor(campus)])),
  );
  const campusesDirty = useMemo(() => {
    return campuses.some((campus) => {
      const draft = drafts[campus.id];
      if (!draft) return false;
      const baseline = draftFor(campus);
      return (
        draft.name !== baseline.name ||
        draft.displayOrder !== baseline.displayOrder ||
        draft.status !== baseline.status
      );
    });
  }, [campuses, drafts]);
  useDirtyNavigationGuard(campusesDirty);

  function save(campus: CampusOption) {
    const decision = planCampusSave(campus, drafts[campus.id]);
    if (decision.confirm) {
      setConfirmCampus(decision.confirm);
      return;
    }
    if (decision.persist) persist(campus);
  }

  function persist(campus: CampusOption) {
    const draft = drafts[campus.id];
    if (!draft) return;
    startTransition(async () => {
      setError(null);
      const result = await updateCampusAction({
        campusId: campus.id,
        name: draft.name,
        displayOrder: Number(draft.displayOrder),
        status: draft.status,
      });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      router.refresh();
    });
  }

  return (
    <SuperAdminCampusesWorkspaceView
      campuses={campuses}
      drafts={drafts}
      error={error}
      pending={pending}
      confirmCampus={confirmCampus}
      onDraft={(campusId, patch) =>
        setDrafts((current) => {
          const draft = current[campusId];
          if (!draft) return current;
          return { ...current, [campusId]: { ...draft, ...patch } };
        })
      }
      onSave={save}
      onCancelDeactivate={() => {
        if (!planCampusDeactivationChoice("cancel").persist) setConfirmCampus(null);
      }}
      onConfirmDeactivate={() => {
        const campus = confirmCampus;
        setConfirmCampus(null);
        if (campus && planCampusDeactivationChoice("confirm").persist) persist(campus);
      }}
    />
  );
}
