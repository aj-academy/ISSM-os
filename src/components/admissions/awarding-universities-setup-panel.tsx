"use client";

import { useActionState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { AdmissionsSectionCard } from "@/components/admissions/ui";
import {
  upsertAwardingUniversityAction,
  type AdmissionsAwardingUniversityActionResult,
} from "@/server/actions/admissions-awarding-universities";
import type { AdmissionAwardingUniversity } from "@/types/admissions";

export function AwardingUniversitiesSetupPanel({
  universities,
  institutionId,
}: {
  universities: AdmissionAwardingUniversity[];
  institutionId: string;
}) {
  const router = useRouter();
  const [result, action, pending] = useActionState(
    async (_prev: AdmissionsAwardingUniversityActionResult | null, formData: FormData) => {
      const next = await upsertAwardingUniversityAction(formData);
      if (next.ok) router.refresh();
      return next;
    },
    null,
  );

  return (
    <AdmissionsSectionCard
      title="Awarding universities"
      description="Institution master for universities that can award the programme. Assign them to programme offerings below."
    >
      <div className="space-y-4">
        <form action={action} className="grid gap-3 md:grid-cols-2">
          <input type="hidden" name="institutionId" value={institutionId} />
          <input type="hidden" name="status" value="ACTIVE" />
          <label className="text-xs font-semibold uppercase">
            Code
            <input
              name="code"
              required
              maxLength={64}
              className="mt-1 h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
              placeholder="e.g. ALAGAPPA"
            />
          </label>
          <label className="text-xs font-semibold uppercase">
            Name
            <input
              name="name"
              required
              maxLength={200}
              className="mt-1 h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
              placeholder="Official display name"
            />
          </label>
          <label className="text-xs font-semibold uppercase md:col-span-2">
            Country (optional)
            <input
              name="country"
              maxLength={100}
              className="mt-1 h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
            />
          </label>
          {result && !result.ok ? (
            <p className="md:col-span-2 text-sm text-red-700" role="alert">
              {result.message}
            </p>
          ) : null}
          {result?.ok ? (
            <p className="md:col-span-2 text-sm text-emerald-700" role="status">
              {result.message}
            </p>
          ) : null}
          <div className="md:col-span-2">
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Add awarding university"}
            </Button>
          </div>
        </form>

        {universities.length === 0 ? (
          <p className="text-sm text-[var(--issm-muted)]">
            No awarding universities configured yet.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--issm-border)] rounded border border-[var(--issm-border)]">
            {universities.map((row) => (
              <li
                key={row.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"
              >
                <div>
                  <p className="m-0 font-medium">{row.name}</p>
                  <p className="m-0 text-xs text-[var(--issm-muted)]">
                    {row.code}
                    {row.country ? ` · ${row.country}` : ""} · {row.status}
                  </p>
                </div>
                <form action={action} className="flex items-center gap-2">
                  <input type="hidden" name="institutionId" value={institutionId} />
                  <input type="hidden" name="id" value={row.id} />
                  <input type="hidden" name="code" value={row.code} />
                  <input type="hidden" name="name" value={row.name} />
                  {row.country ? (
                    <input type="hidden" name="country" value={row.country} />
                  ) : null}
                  <input
                    type="hidden"
                    name="status"
                    value={row.status === "ACTIVE" ? "INACTIVE" : "ACTIVE"}
                  />
                  <Button type="submit" size="sm" variant="outline" disabled={pending}>
                    {row.status === "ACTIVE" ? "Deactivate" : "Activate"}
                  </Button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </div>
    </AdmissionsSectionCard>
  );
}
