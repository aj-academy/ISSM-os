"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import { AcademicConfirmDialog } from "@/components/academic/academic-confirm-dialog";
import { useAcademicToast } from "@/components/academic/academic-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  assignPlacementCoordinatorAction,
  revokePlacementCoordinatorAction,
} from "@/server/actions/placement-team";
import type { PlacementTeamMember } from "@/server/services/placement/team";

type Candidate = { id: string; full_name: string; email: string };

export function PlacementTeamWorkspace({
  members,
  candidates,
  loadError,
}: {
  members: PlacementTeamMember[];
  candidates: Candidate[];
  loadError?: string;
}) {
  const router = useRouter();
  const toast = useAcademicToast();
  const [pending, startTransition] = useTransition();
  const [addOpen, setAddOpen] = useState(false);
  const [mode, setMode] = useState<"existing" | "invite">("existing");
  const [userId, setUserId] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [revokeId, setRevokeId] = useState<string | null>(null);
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return members.filter((row) => {
      if (roleFilter !== "ALL" && row.role !== roleFilter) return false;
      if (statusFilter !== "ALL" && row.status !== statusFilter) return false;
      if (!q) return true;
      return (
        row.full_name.toLowerCase().includes(q) || row.email.toLowerCase().includes(q)
      );
    });
  }, [members, query, roleFilter, statusFilter]);

  function closeAdd() {
    setAddOpen(false);
    setError(null);
    setUserId("");
    setFullName("");
    setEmail("");
    setPhone("");
    setMode("existing");
  }

  function submitAdd() {
    startTransition(async () => {
      setError(null);
      const result =
        mode === "existing"
          ? await assignPlacementCoordinatorAction({ userId })
          : await assignPlacementCoordinatorAction({
              fullName,
              email,
              phone: phone || null,
            });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      toast.success(result.message);
      closeAdd();
      router.refresh();
    });
  }

  function revoke() {
    if (!revokeId) return;
    startTransition(async () => {
      const result = await revokePlacementCoordinatorAction(revokeId);
      setRevokeId(null);
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success(result.message);
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      <div className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-3">
        <h1 className="text-[18px] font-semibold text-[var(--issm-ink)]">Team</h1>
        <p className="mt-1 text-[13px] text-[var(--issm-muted)]">
          Placement Admin manages Placement Coordinators. Academics and Admissions users are not
          created here.
        </p>
      </div>

      {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}

      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-[180px] flex-1 text-sm">
          <span className="mb-1 block text-muted-foreground">Search</span>
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Name or email"
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">Role</span>
          <select
            value={roleFilter}
            onChange={(event) => setRoleFilter(event.target.value)}
            className="h-10 cursor-pointer rounded-[10px] border border-input bg-white px-3 text-sm"
          >
            <option value="ALL">All</option>
            <option value="PLACEMENT_COORDINATOR">Placement Coordinator</option>
          </select>
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">Status</span>
          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            className="h-10 cursor-pointer rounded-[10px] border border-input bg-white px-3 text-sm"
          >
            <option value="ALL">All</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </select>
        </label>
        <Button type="button" size="compact" onClick={() => setAddOpen(true)}>
          Add User
        </Button>
      </div>

      <div className="overflow-x-auto rounded-md border border-[var(--issm-line)] bg-white">
        <table className="min-w-full text-left text-sm">
          <thead className="border-b border-[var(--issm-line)] bg-[#f7f8fb] text-[12px] text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-semibold">User</th>
              <th className="px-3 py-2 font-semibold">Email</th>
              <th className="px-3 py-2 font-semibold">Role</th>
              <th className="px-3 py-2 font-semibold">Scope</th>
              <th className="px-3 py-2 font-semibold">Status</th>
              <th className="px-3 py-2 font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-muted-foreground">
                  No Placement Coordinators yet. Use Add User to invite or assign one.
                </td>
              </tr>
            ) : (
              filtered.map((row) => (
                <tr key={row.user_id} className="border-b border-[var(--issm-line)]/70">
                  <td className="px-3 py-2 font-medium">{row.full_name}</td>
                  <td className="px-3 py-2 text-muted-foreground">{row.email}</td>
                  <td className="px-3 py-2">Placement Coordinator</td>
                  <td className="px-3 py-2">Placements</td>
                  <td className="px-3 py-2">{row.status === "ACTIVE" ? "Active" : row.status}</td>
                  <td className="px-3 py-2">
                    <Button
                      type="button"
                      size="row"
                      variant="outline"
                      disabled={pending}
                      onClick={() => setRevokeId(row.user_id)}
                    >
                      Deactivate
                    </Button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {addOpen ? (
        <AcademicsLargeModal
          title="Add Placement team member"
          subtitle="Role is fixed to Placement Coordinator"
          onClose={closeAdd}
          error={error}
          footer={
            <>
              <Button type="button" size="compact" variant="outline" disabled={pending} onClick={closeAdd}>
                Cancel
              </Button>
              <Button
                type="button"
                size="compact"
                disabled={
                  pending ||
                  (mode === "existing" ? !userId : !fullName.trim() || !email.trim())
                }
                onClick={submitAdd}
              >
                {pending ? "Saving..." : "Create"}
              </Button>
            </>
          }
        >
          <div className="space-y-3 text-sm">
            <div className="flex gap-2">
              <Button
                type="button"
                size="row"
                variant={mode === "existing" ? "default" : "outline"}
                onClick={() => setMode("existing")}
              >
                Existing user
              </Button>
              <Button
                type="button"
                size="row"
                variant={mode === "invite" ? "default" : "outline"}
                onClick={() => setMode("invite")}
              >
                Invite new
              </Button>
            </div>
            <p>
              <span className="text-muted-foreground">Role:</span> Placement Coordinator
            </p>
            {mode === "existing" ? (
              <label className="block">
                <span className="mb-1 block text-muted-foreground">
                  User <span className="text-[var(--issm-danger)]" aria-hidden>*</span>
                </span>
                <select
                  value={userId}
                  onChange={(event) => setUserId(event.target.value)}
                  className="h-10 w-full cursor-pointer rounded-[10px] border border-input bg-white px-3 text-sm"
                >
                  <option value="">Choose an active user</option>
                  {candidates.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.full_name} — {row.email}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <>
                <label className="block">
                  <span className="mb-1 block text-muted-foreground">
                    Name <span className="text-[var(--issm-danger)]" aria-hidden>*</span>
                  </span>
                  <Input value={fullName} onChange={(event) => setFullName(event.target.value)} />
                </label>
                <label className="block">
                  <span className="mb-1 block text-muted-foreground">
                    Official Email <span className="text-[var(--issm-danger)]" aria-hidden>*</span>
                  </span>
                  <Input
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-muted-foreground">Mobile (optional)</span>
                  <Input value={phone} onChange={(event) => setPhone(event.target.value)} />
                </label>
              </>
            )}
          </div>
        </AcademicsLargeModal>
      ) : null}

      {revokeId ? (
        <AcademicConfirmDialog
          title="Remove Placement Coordinator"
          message="Remove Placement Coordinator access for this user? They keep their account but lose Placements operational access from this role."
          confirmLabel="Deactivate"
          destructive
          pending={pending}
          onClose={() => setRevokeId(null)}
          onConfirm={revoke}
        />
      ) : null}
    </div>
  );
}
