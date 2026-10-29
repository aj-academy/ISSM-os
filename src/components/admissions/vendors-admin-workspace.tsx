"use client";

import { useActionState, useState, useTransition } from "react";
import {
  inviteVendorUserAction,
  resetVendorUserAccessAction,
  setAdmissionVendorStatusAction,
  setVendorUserStatusAction,
  upsertAdmissionVendorAction,
} from "@/server/actions/admissions-vendors";
import type { ActionResult } from "@/server/auth/actions";
import type { AdmissionVendor } from "@/types/vendor-portal";

type VendorUserRow = {
  id: string;
  vendor_id: string;
  user_id: string;
  status: string;
  created_at: string;
  full_name: string;
  email: string;
  user_status: string;
};

const initial: ActionResult | null = null;

export function VendorsAdminWorkspace({
  vendors,
  usersByVendor,
  volumes,
}: {
  vendors: AdmissionVendor[];
  usersByVendor: Record<string, VendorUserRow[]>;
  volumes: Record<string, { total: number; duplicates: number; created: number }>;
}) {
  const [selectedId, setSelectedId] = useState(vendors[0]?.id ?? "");
  const selected = vendors.find((v) => v.id === selectedId) ?? null;
  const [saveState, saveAction, saving] = useActionState(
    async (_prev: ActionResult | null, formData: FormData) =>
      upsertAdmissionVendorAction(formData),
    initial,
  );
  const [inviteState, inviteAction, inviting] = useActionState(
    async (_prev: ActionResult | null, formData: FormData) =>
      inviteVendorUserAction(formData),
    initial,
  );
  const [pending, startTransition] = useTransition();

  return (
    <div className="space-y-6">
      <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
        <aside className="rounded-xl border border-[#d7e0ea] bg-white p-3">
          <p className="m-0 px-2 text-xs font-bold uppercase tracking-[0.08em] text-[var(--issm-muted)]">
            Vendors
          </p>
          <ul className="mt-2 space-y-1">
            {vendors.map((vendor) => (
              <li key={vendor.id}>
                <button
                  type="button"
                  onClick={() => setSelectedId(vendor.id)}
                  className={`w-full rounded-md px-3 py-2 text-left text-sm ${
                    selectedId === vendor.id ? "bg-[#eef3f8] font-semibold" : ""
                  }`}
                >
                  <div>{vendor.name}</div>
                  <div className="text-[11px] text-[var(--issm-muted)]">
                    {vendor.code} · {vendor.status}
                  </div>
                </button>
              </li>
            ))}
            {vendors.length === 0 ? (
              <li className="px-3 py-2 text-sm text-[var(--issm-muted)]">No vendors yet.</li>
            ) : null}
          </ul>
        </aside>

        <div className="space-y-4">
          <form action={saveAction} className="rounded-xl border border-[#d7e0ea] bg-white p-4 space-y-3">
            <h2 className="m-0 text-base font-bold">
              {selected ? "Edit vendor" : "Create vendor"}
            </h2>
            {selected ? <input type="hidden" name="id" value={selected.id} /> : null}
            <div className="grid gap-3 sm:grid-cols-2">
              {selected ? (
                <label className="text-xs font-semibold">
                  Code
                  <input
                    name="code"
                    readOnly
                    value={selected.code}
                    className="mt-1 h-9 w-full rounded-md border border-[#d7e0ea] bg-[#f7fafc] px-2 text-[var(--issm-muted)]"
                  />
                </label>
              ) : (
                <p className="sm:col-span-2 m-0 text-xs text-[var(--issm-muted)]">
                  Vendor code is assigned automatically on create (for example{" "}
                  <span className="font-semibold">VP-000001</span>).
                </p>
              )}
              <label className={`text-xs font-semibold ${selected ? "" : "sm:col-span-2"}`}>
                Name
                <input
                  name="name"
                  required
                  defaultValue={selected?.name ?? ""}
                  className="mt-1 h-9 w-full rounded-md border border-[#d7e0ea] px-2"
                />
              </label>
              <label className="text-xs font-semibold sm:col-span-2">
                Contact email
                <input
                  name="contactEmail"
                  type="email"
                  defaultValue={selected?.contact_email ?? ""}
                  className="mt-1 h-9 w-full rounded-md border border-[#d7e0ea] px-2"
                />
              </label>
              <label className="text-xs font-semibold">
                Status
                <select
                  name="status"
                  defaultValue={selected?.status ?? "ACTIVE"}
                  className="mt-1 h-9 w-full rounded-md border border-[#d7e0ea] px-2"
                >
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="SUSPENDED">SUSPENDED</option>
                  <option value="INACTIVE">INACTIVE</option>
                </select>
              </label>
            </div>
            {saveState ? (
              <p className={`text-sm ${saveState.ok ? "text-emerald-700" : "text-destructive"}`}>
                {saveState.message}
              </p>
            ) : null}
            <button
              type="submit"
              disabled={saving}
              className="rounded-md bg-[var(--issm-navy)] px-3 py-2 text-xs font-semibold text-white"
            >
              {saving ? "Saving..." : selected ? "Save changes" : "Create vendor"}
            </button>
            {selected ? (
              <button
                type="button"
                className="ml-2 text-xs font-semibold text-[var(--issm-brand-dark)]"
                onClick={() => {
                  setSelectedId("");
                }}
              >
                New vendor
              </button>
            ) : null}
          </form>

          {selected ? (
            <>
              <section className="rounded-xl border border-[#d7e0ea] bg-white p-4">
                <h2 className="m-0 text-base font-bold">Performance snapshot</h2>
                <div className="mt-3 grid grid-cols-3 gap-3 text-sm">
                  <div>Total: {volumes[selected.id]?.total ?? 0}</div>
                  <div>Accepted: {volumes[selected.id]?.created ?? 0}</div>
                  <div>Duplicates: {volumes[selected.id]?.duplicates ?? 0}</div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {(["ACTIVE", "SUSPENDED", "INACTIVE"] as const).map((status) => (
                    <button
                      key={status}
                      type="button"
                      disabled={pending || selected.status === status}
                      className="rounded-md border border-[#d7e0ea] px-3 py-1.5 text-xs font-semibold"
                      onClick={() =>
                        startTransition(async () => {
                          await setAdmissionVendorStatusAction(selected.id, status);
                        })
                      }
                    >
                      Mark {status}
                    </button>
                  ))}
                </div>
              </section>

              <section className="rounded-xl border border-[#d7e0ea] bg-white p-4 space-y-3">
                <h2 className="m-0 text-base font-bold">Vendor users</h2>
                <h3 className="m-0 text-sm font-semibold text-[var(--issm-muted)]">Create login</h3>
                <form action={inviteAction} className="grid gap-2 sm:grid-cols-3">
                  <input type="hidden" name="vendorId" value={selected.id} />
                  <input
                    name="fullName"
                    required
                    placeholder="Full name"
                    className="h-9 rounded-md border border-[#d7e0ea] px-2 text-sm"
                  />
                  <input
                    name="email"
                    type="email"
                    required
                    placeholder="Email"
                    className="h-9 rounded-md border border-[#d7e0ea] px-2 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={inviting}
                    className="h-9 rounded-md bg-[var(--issm-navy)] px-3 text-xs font-semibold text-white"
                  >
                    {inviting ? "Creating login..." : "Create login"}
                  </button>
                </form>
                {inviteState ? (
                  <p className={`text-sm ${inviteState.ok ? "text-emerald-700" : "text-destructive"}`}>
                    {inviteState.message}
                  </p>
                ) : null}
                <ul className="space-y-2">
                  {(usersByVendor[selected.id] ?? []).map((user) => (
                    <li
                      key={user.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#eef3f8] px-3 py-2 text-sm"
                    >
                      <div>
                        <div className="font-semibold">{user.full_name || user.email}</div>
                        <div className="text-[11px] text-[var(--issm-muted)]">
                          {user.email} · {user.status}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className="text-xs font-semibold"
                          onClick={() =>
                            startTransition(async () => {
                              await setVendorUserStatusAction(
                                user.id,
                                user.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE",
                              );
                            })
                          }
                        >
                          {user.status === "ACTIVE" ? "Suspend" : "Reactivate"}
                        </button>
                        <button
                          type="button"
                          className="text-xs font-semibold"
                          onClick={() =>
                            startTransition(async () => {
                              await resetVendorUserAccessAction(user.id);
                            })
                          }
                        >
                          Reset access
                        </button>
                      </div>
                    </li>
                  ))}
                  {(usersByVendor[selected.id] ?? []).length === 0 ? (
                    <li className="text-sm text-[var(--issm-muted)]">No vendor users yet.</li>
                  ) : null}
                </ul>
              </section>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
