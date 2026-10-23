"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AcademicConfirmDialog } from "@/components/academic/academic-confirm-dialog";
import { Button } from "@/components/ui/button";
import type { CampusOption } from "@/lib/campus/view-context";
import { updateCampusAction } from "@/server/actions/campus-admin";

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
  const [drafts, setDrafts] = useState<Record<string, { name: string; displayOrder: string; status: "ACTIVE" | "INACTIVE" }>>(
    () =>
      Object.fromEntries(
        campuses.map((campus) => [
          campus.id,
          {
            name: campus.name,
            displayOrder: String(campus.displayOrder),
            status: campus.status === "INACTIVE" ? "INACTIVE" : "ACTIVE",
          },
        ]),
      ),
  );

  function save(campus: CampusOption) {
    const draft = drafts[campus.id];
    if (!draft) return;
    if (draft.status === "INACTIVE" && campus.status !== "INACTIVE") {
      setConfirmCampus(campus);
      return;
    }
    persist(campus);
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
    <div className="space-y-4">
      {error ? <p className="text-sm text-[var(--issm-danger)]">{error}</p> : null}
      <p className="text-sm text-muted-foreground">
        Campus code stays stable. Deactivating a campus is blocked while staff still have an active assignment there.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-sm">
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
                      onChange={(event) =>
                        setDrafts((current) => ({
                          ...current,
                          [campus.id]: { ...draft, name: event.target.value },
                        }))
                      }
                      className="h-8 w-full rounded border border-[var(--issm-line)] bg-white px-2"
                    />
                  </td>
                  <td className="py-2 pr-3">
                    <input
                      aria-label={`${campus.code} display order`}
                      type="number"
                      value={draft.displayOrder}
                      onChange={(event) =>
                        setDrafts((current) => ({
                          ...current,
                          [campus.id]: { ...draft, displayOrder: event.target.value },
                        }))
                      }
                      className="h-8 w-24 rounded border border-[var(--issm-line)] bg-white px-2"
                    />
                  </td>
                  <td className="py-2 pr-3">
                    <select
                      aria-label={`${campus.code} status`}
                      value={draft.status}
                      onChange={(event) =>
                        setDrafts((current) => ({
                          ...current,
                          [campus.id]: {
                            ...draft,
                            status: event.target.value === "INACTIVE" ? "INACTIVE" : "ACTIVE",
                          },
                        }))
                      }
                      className="h-8 rounded border border-[var(--issm-line)] bg-white px-2"
                    >
                      <option value="ACTIVE">Active</option>
                      <option value="INACTIVE">Inactive</option>
                    </select>
                  </td>
                  <td className="py-2">
                    <Button type="button" size="compact" disabled={pending} onClick={() => save(campus)}>
                      Save
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {confirmCampus ? (
        <AcademicConfirmDialog
          title="Deactivate campus"
          message={`Deactivate ${confirmCampus.name}? Staff with an active assignment there must be closed first.`}
          confirmLabel="Deactivate"
          destructive
          pending={pending}
          onClose={() => setConfirmCampus(null)}
          onConfirm={() => {
            const campus = confirmCampus;
            setConfirmCampus(null);
            persist(campus);
          }}
        />
      ) : null}
    </div>
  );
}
