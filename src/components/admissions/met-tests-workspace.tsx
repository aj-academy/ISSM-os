"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsField,
  AdmissionsPageHeader,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
} from "@/components/admissions/ui";
import {
  createMetTestAction,
  type AdmissionsMetTestActionResult,
} from "@/server/actions/admissions-met-tests";
import {
  MET_RUNNER_READY,
  type AdmissionMetTestListItem,
} from "@/lib/admissions/met-tests";

export function AdmissionsMetTestsWorkspace({
  tests,
  institutionId,
  canManage,
  loadError,
}: {
  tests: AdmissionMetTestListItem[];
  institutionId: string;
  canManage: boolean;
  loadError?: string;
}) {
  const router = useRouter();
  const [showCreate, setShowCreate] = useState(false);
  const [createResult, createAction, createPending] = useActionState(
    async (_prev: AdmissionsMetTestActionResult | null, formData: FormData) => {
      const result = await createMetTestAction(formData);
      if (result.ok && result.id) {
        router.push(`/admissions/applications/met-tests/${result.id}`);
      }
      return result;
    },
    null,
  );

  return (
    <div className="space-y-4">
      <AdmissionsPageHeader
        title="MET tests"
        description="Assessment test bank (separate from application forms). Publish a test, then use Send MET on an application. Prefer auto-scorable question types; SHORT_TEXT forces manual PENDING_REVIEW."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant="outline">
              <Link href="/admissions/applications">Back to Applications</Link>
            </Button>
            {canManage ? (
              <Button type="button" size="sm" onClick={() => setShowCreate((v) => !v)}>
                {showCreate ? "Cancel" : "Create Test"}
              </Button>
            ) : null}
          </div>
        }
      />

      {!MET_RUNNER_READY ? (
        <AdmissionsSectionCard
          title="Runner readiness"
          description="MET test builder is available. Secure student runner (timer, token access, auto-submit) is not wired yet — do not fake attempts."
        >
          <p className="m-0 text-sm text-[var(--issm-muted)]">
            Staff can still schedule assessments via the existing assessment attempt pipeline on an
            application. The dedicated MET runner will attach to published tests when ready.
          </p>
        </AdmissionsSectionCard>
      ) : null}

      {loadError ? (
        <p className="text-sm text-red-700" role="alert">
          {loadError}
        </p>
      ) : null}

      {showCreate && canManage ? (
        <AdmissionsSectionCard title="Create MET test">
          <form action={createAction} className="grid gap-3 md:grid-cols-2">
            <input type="hidden" name="institutionId" value={institutionId} />
            <AdmissionsField id="code" label="Code" required>
              <Input id="code" name="code" required placeholder="MET-UG-2026" />
            </AdmissionsField>
            <AdmissionsField id="title" label="Title" required>
              <Input id="title" name="title" required />
            </AdmissionsField>
            <AdmissionsField id="durationMinutes" label="Duration (minutes)">
              <Input id="durationMinutes" name="durationMinutes" type="number" defaultValue={60} />
            </AdmissionsField>
            <AdmissionsField id="passMark" label="Pass mark">
              <Input id="passMark" name="passMark" type="number" defaultValue={40} />
            </AdmissionsField>
            {createResult && !createResult.ok ? (
              <p className="md:col-span-2 text-sm text-red-700">{createResult.message}</p>
            ) : null}
            <div className="md:col-span-2">
              <Button type="submit" size="sm" disabled={createPending}>
                {createPending ? "Creating…" : "Create draft test"}
              </Button>
            </div>
          </form>
        </AdmissionsSectionCard>
      ) : null}

      <AdmissionsSectionCard title="Tests" description={`${tests.length} test${tests.length === 1 ? "" : "s"}`}>
        {tests.length === 0 ? (
          <AdmissionsEmptyState
            title="No MET tests yet"
            description="Create a draft test and add auto-scorable questions."
          />
        ) : (
          <AdmissionsDataTable stickyHeader>
            <thead>
              <tr>
                <th>Title</th>
                <th>Code</th>
                <th>Duration</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {tests.map((test) => (
                <tr key={test.id}>
                  <td className="font-semibold">{test.title}</td>
                  <td className="font-mono text-[11px]">{test.code}</td>
                  <td>{test.duration_minutes} min</td>
                  <td>
                    <AdmissionsStatusBadge label={test.status} />
                  </td>
                  <td>
                    <Button asChild size="sm" variant="outline">
                      <Link href={`/admissions/applications/met-tests/${test.id}`}>Open</Link>
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </AdmissionsDataTable>
        )}
      </AdmissionsSectionCard>
    </div>
  );
}
