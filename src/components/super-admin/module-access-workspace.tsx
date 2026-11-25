"use client";

import { useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AcademicConfirmDialog } from "@/components/academic/academic-confirm-dialog";
import { useAcademicToast } from "@/components/academic/academic-toast";
import { useIssmConfirm } from "@/components/feedback/issm-confirm-provider";
import { planMutationToast } from "@/lib/feedback/mutation-toast";
import { AcademicPagination } from "@/components/academic/academic-pagination";
import { Button } from "@/components/ui/button";
import { OS_MODULES, type OsModule } from "@/lib/modules/catalog";
import {
  moduleAccessLabel,
  moduleRoleLabel,
  userStatusLabel,
} from "@/lib/super-admin/role-labels";
import {
  grantModuleAccessAction,
  revokeModuleAccessAction,
} from "@/server/actions/super-admin-platform";
import type { PlatformUserDirectoryRow } from "@/server/services/global-admin/platform-access";

export function SuperAdminModuleAccessWorkspace({
  users,
  page,
  pageCount,
  total,
  loadError,
}: {
  users: PlatformUserDirectoryRow[];
  page: number;
  pageCount: number;
  total: number;
  loadError?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const toast = useAcademicToast();
  const { confirm } = useIssmConfirm();
  const [userId, setUserId] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState<OsModule | null>(null);
  const query = searchParams.get("q") ?? "";

  const selected = users.find((row) => row.id === userId) ?? null;

  function updateParams(patch: Record<string, string>) {
    const next = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (!value || value === "ALL") next.delete(key);
      else next.set(key, value);
    }
    if (!("page" in patch)) next.delete("page");
    const qs = next.toString();
    startTransition(() => {
      router.replace(qs ? `${pathname}?${qs}` : pathname);
    });
  }

  function pageHref(target: number) {
    const next = new URLSearchParams(searchParams.toString());
    if (target <= 1) next.delete("page");
    else next.set("page", String(target));
    const qs = next.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  }

  function refresh() {
    router.refresh();
  }

  function publishResult(result: { ok: boolean; message?: string | null } | null) {
    const notice = planMutationToast(result, { success: "Changes saved successfully." });
    toast[notice.tone](notice.message);
    if (!result?.ok) setError(result?.message ?? notice.message);
    return Boolean(result?.ok);
  }

  async function grant(module: OsModule) {
    if (!selected) return;
    const accepted = await confirm({ action: "UPDATE" });
    if (!accepted) return;
    startTransition(async () => {
      setError(null);
      let result: { ok: boolean; message?: string | null } | null = null;
      try {
        result = await grantModuleAccessAction({ userId: selected.id, module });
      } catch {
        result = null;
      }
      if (!publishResult(result)) return;
      refresh();
    });
  }

  function revoke(module: OsModule) {
    if (!selected) return;
    startTransition(async () => {
      setError(null);
      let result: { ok: boolean; message?: string | null } | null = null;
      try {
        result = await revokeModuleAccessAction({ userId: selected.id, module });
      } catch {
        result = null;
      }
      setConfirmRevoke(null);
      if (!publishResult(result)) return;
      refresh();
    });
  }

  return (
    <div className="space-y-4">
      {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}
      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      <div className="grid gap-3 md:grid-cols-2">
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">Search users</span>
          <input
            key={query}
            defaultValue={query}
            placeholder="Name or email"
            className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
            onBlur={(event) => updateParams({ q: event.target.value.trim() })}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                updateParams({ q: (event.target as HTMLInputElement).value.trim() });
              }
            }}
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">Select user</span>
          <select
            value={userId}
            onChange={(event) => setUserId(event.target.value)}
            className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
          >
            <option value="">Choose a user</option>
            {users.map((row) => (
              <option key={row.id} value={row.id}>
                {row.full_name} — {row.email}
              </option>
            ))}
          </select>
        </label>
      </div>

      <AcademicPagination
        total={total}
        page={page}
        pageCount={pageCount}
        previousHref={pageHref(page - 1)}
        nextHref={pageHref(page + 1)}
      />

      {!selected ? (
        <p className="text-sm text-muted-foreground">
          Select a user to grant or revoke Academics, Admissions, or Placements access. Module access
          does not automatically grant Module Admin.
        </p>
      ) : (
        <div className="space-y-3">
          <p className="text-sm">
            <span className="font-medium">{selected.full_name}</span>
            <span className="text-muted-foreground"> · {selected.email} · {userStatusLabel(selected.status)}</span>
          </p>
          {OS_MODULES.map((module) => {
            const enabled = selected.module_access.includes(module);
            const roles = selected.module_roles
              .filter((item) => item.module === module)
              .map((item) => moduleRoleLabel(item.role));
            const admissions =
              module === "ADMISSIONS"
                ? selected.admissions_roles.map((code) => moduleRoleLabel(code))
                : [];
            return (
              <div key={module} className="rounded-md border border-[var(--issm-line)] px-3 py-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="text-sm">
                    <p className="font-semibold">{moduleAccessLabel(module)}</p>
                    <p className="text-muted-foreground">Access: {enabled ? "Enabled" : "Disabled"}</p>
                    <p className="text-muted-foreground">
                      Role: {[...roles, ...admissions].length ? [...roles, ...admissions].join(", ") : "—"}
                    </p>
                  </div>
                  {enabled ? (
                    <Button
                      type="button"
                      size="compact"
                      variant="outline"
                      disabled={pending || selected.status !== "ACTIVE"}
                      onClick={() => setConfirmRevoke(module)}
                    >
                      Revoke access
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="compact"
                      disabled={pending || selected.status !== "ACTIVE"}
                      onClick={() => grant(module)}
                    >
                      Grant access
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {confirmRevoke && selected ? (
        <AcademicConfirmDialog
          title="Revoke module access"
          message={`Revoke ${moduleAccessLabel(confirmRevoke)} access for ${selected.full_name}? This does not delete the user or remove module admin roles automatically.`}
          confirmLabel="Revoke access"
          destructive
          pending={pending}
          onClose={() => setConfirmRevoke(null)}
          onConfirm={() => revoke(confirmRevoke)}
        />
      ) : null}
    </div>
  );
}
