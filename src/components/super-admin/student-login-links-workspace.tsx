"use client";
import { IssmPendingLabel } from "@/components/ux/issm-loader";

import { useActionState } from "react";
import { useAcademicToast } from "@/components/academic/academic-toast";
import {
  decideStudentLoginLinkAction,
  proposeStudentLoginLinkAction,
} from "@/server/actions/student-login-links";
import type { StudentLoginLinkRow } from "@/lib/identity/student-login-link";

const inputClass =
  "w-full max-w-md rounded-md border border-[var(--issm-line)] bg-white px-3 py-2 text-sm";

export function StudentLoginLinksWorkspace({
  rows,
  loadError,
}: {
  rows: StudentLoginLinkRow[];
  loadError: string | null;
}) {
  const toast = useAcademicToast();
  const [proposeState, proposeAction, proposePending] = useActionState(
    async (_prev: { ok: boolean; message: string } | null, formData: FormData) => {
      const next = await proposeStudentLoginLinkAction(formData);
      if (next.ok) toast.success(next.message);
      else toast.error(next.message);
      return next;
    },
    null,
  );
  const [decideState, decideAction, decidePending] = useActionState(
    async (_prev: { ok: boolean; message: string } | null, formData: FormData) => {
      const next = await decideStudentLoginLinkAction(formData);
      if (next.ok) toast.success(next.message);
      else toast.error(next.message);
      return next;
    },
    null,
  );

  return (
    <div className="space-y-6">
      <p className="max-w-3xl text-sm text-[var(--issm-ink-muted)]">
        A proposal links two existing student logins when the institution and register number match.
        Confirming a matching proposal grants Placements on the academic login. It does not merge accounts, change passwords, or remove the original login.
      </p>
      {loadError ? <p className="text-sm">{loadError}</p> : null}
      <form action={proposeAction} data-issm-confirm="save" className="space-y-3">
        <label className="block text-sm">
          Academic user id
          <input name="canonicalUserId" required className={inputClass} autoComplete="off" />
        </label>
        <label className="block text-sm">
          Placement user id
          <input name="legacyUserId" required className={inputClass} autoComplete="off" />
        </label>
        <button type="submit" disabled={proposePending} className="rounded-md border px-3 py-2 text-sm">
          <IssmPendingLabel pending={proposePending} label="Saving…">Save proposal</IssmPendingLabel>
        </button>
        {proposeState && !proposeState.ok ? <p className="text-sm">{proposeState.message}</p> : null}
      </form>
      <div className="issm-table-wrap min-w-0 max-w-full">
        <table className="w-full text-left text-sm">
          <thead>
            <tr>
              <th className="px-2 py-2">Status</th>
              <th className="px-2 py-2">Access</th>
              <th className="px-2 py-2">Academic user</th>
              <th className="px-2 py-2">Placement user</th>
              <th className="px-2 py-2">Review</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-2 py-3">
                  No proposals.
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.id} className="border-t border-[var(--issm-line)]">
                  <td className="px-2 py-2">{row.status}</td>
                  <td className="px-2 py-2">{row.access_grant_status}</td>
                  <td className="px-2 py-2 font-mono text-xs">{row.canonical_user_id}</td>
                  <td className="px-2 py-2 font-mono text-xs">{row.legacy_user_id}</td>
                  <td className="px-2 py-2">
                    {row.status === "PROPOSED" ? (
                      <form action={decideAction} data-issm-confirm="update" className="flex gap-2">
                        <input type="hidden" name="proposalId" value={row.id} />
                        <button
                          type="submit"
                          name="decision"
                          value="confirm"
                          disabled={decidePending}
                          className="rounded-md border px-2 py-1 text-xs"
                        >
                          Confirm
                        </button>
                        <button
                          type="submit"
                          name="decision"
                          value="reject"
                          disabled={decidePending}
                          className="rounded-md border px-2 py-1 text-xs"
                        >
                          Reject
                        </button>
                      </form>
                    ) : row.status === "CONFIRMED" && row.access_grant_status === "RELEASED" ? (
                      <form action={decideAction} data-issm-confirm="update">
                        <input type="hidden" name="proposalId" value={row.id} />
                        <button
                          type="submit"
                          name="decision"
                          value="withdraw"
                          disabled={decidePending}
                          className="rounded-md border px-2 py-1 text-xs"
                        >
                          Withdraw grant
                        </button>
                      </form>
                    ) : null}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {decideState && !decideState.ok ? <p className="text-sm">{decideState.message}</p> : null}
    </div>
  );
}
