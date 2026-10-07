"use client";

import { useState } from "react";
import Link from "next/link";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import {
  SuperAdminIconAction,
  SuperAdminIconActions,
} from "@/components/super-admin/super-admin-icon-action";
import { Button } from "@/components/ui/button";
import { MODULE_CTA, type OsModule } from "@/lib/modules/catalog";
import type { ModuleCatalogueRow } from "@/server/services/global-admin/governance";

const MODULE_HOME: Record<OsModule, string> = {
  ACADEMICS: "/academics/admin",
  ADMISSIONS: "/admissions/dashboard",
  PLACEMENTS: "/placements/dashboard",
};

export function SuperAdminModulesWorkspace({
  modules,
  loadError,
}: {
  modules: ModuleCatalogueRow[];
  loadError?: string;
}) {
  const [selected, setSelected] = useState<ModuleCatalogueRow | null>(null);

  return (
    <div className="space-y-4">
      {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}
      {!loadError && modules.length === 0 ? (
        <p className="text-sm text-muted-foreground">No modules are available in the catalogue.</p>
      ) : null}

      {modules.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--issm-line)] text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Module</th>
                <th className="py-2 pr-3 font-medium">Status</th>
                <th className="py-2 pr-3 font-medium">Users with access</th>
                <th className="py-2 pr-3 font-medium">Module Admins</th>
                <th className="py-2 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {modules.map((row) => (
                <tr key={row.code} className="border-b border-[var(--issm-line)]/70 align-top">
                  <td className="py-2 pr-3">
                    <p className="font-medium">{row.name}</p>
                    <p className="text-xs text-muted-foreground">{row.description}</p>
                  </td>
                  <td className="py-2 pr-3">{row.status}</td>
                  <td className="py-2 pr-3">{row.accessCount}</td>
                  <td className="py-2 pr-3">{row.adminCount}</td>
                  <td className="py-2">
                    <SuperAdminIconActions>
                      <SuperAdminIconAction
                        label="View module details"
                        icon="view"
                        data-action="VIEW_MODULE"
                        onClick={() => setSelected(row)}
                      />
                    </SuperAdminIconActions>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {selected ? (
        <AcademicsLargeModal
          title={selected.name}
          subtitle={selected.status}
          onClose={() => setSelected(null)}
          footer={
            <>
              <Button type="button" size="compact" variant="outline" onClick={() => setSelected(null)}>
                Close
              </Button>
              <Button type="button" size="compact" asChild>
                <Link href={MODULE_HOME[selected.code]}>{MODULE_CTA[selected.code]}</Link>
              </Button>
            </>
          }
        >
          <div className="grid gap-4 text-sm sm:grid-cols-2">
            <p className="sm:col-span-2">
              <span className="text-muted-foreground">Description</span>
              <br />
              {selected.description}
            </p>
            <p>
              <span className="text-muted-foreground">Users with access</span>
              <br />
              {selected.accessCount}
            </p>
            <p>
              <span className="text-muted-foreground">Module Admins</span>
              <br />
              {selected.adminCount}
            </p>
            <p className="sm:col-span-2 text-muted-foreground">
              Operational work for this module stays inside the module workspace. Super Admin manages
              platform access and Module Admin assignment only.
            </p>
          </div>
        </AcademicsLargeModal>
      ) : null}
    </div>
  );
}
