"use client";

import { useMemo, useState } from "react";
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
  AdmissionsStatCard,
  AdmissionsStatusBadge,
  AdmissionsTabs,
} from "@/components/admissions/ui";
import { createMetTestAction } from "@/server/actions/admissions-met-tests";
import type { AssessmentCenterStats } from "@/lib/admissions/assessment-center";
import type { AdmissionMetTestListItem } from "@/lib/admissions/met-tests";
import { HTML_ASSESSMENT_GUIDE } from "@/lib/admissions/html-assessment";

export type AssessmentCenterRow = AdmissionMetTestListItem & {
  max_marks: number | null;
  assigned: number;
  completed: number;
};

export function AssessmentCenterWorkspace({
  tests,
  stats,
  institutionId,
  canManage,
  loadError,
}: {
  tests: AssessmentCenterRow[];
  stats: AssessmentCenterStats;
  institutionId: string;
  canManage: boolean;
  loadError?: string;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return tests;
    return tests.filter((test) =>
      `${test.title} ${test.code} ${test.status} ${test.delivery_mode}`.toLowerCase().includes(needle),
    );
  }, [query, tests]);

  const create = async (formData: FormData) => {
    setError(null);
    const result = await createMetTestAction(formData);
    if (!result.ok || !result.id) {
      setError(result.ok ? "The assessment could not be created." : result.message);
      return;
    }
    router.push(`/admissions/applications/met-tests/${result.id}`);
  };

  return (
    <div className="space-y-4">
      <AdmissionsPageHeader
        title="Assessment Center"
        description="Create native or custom HTML admission assessments, assign them from an application, and review results. Applicants never see marks."
        actions={
          <Button asChild size="sm" variant="outline">
            <Link href="/admissions/queues/assessments">Legacy result queue</Link>
          </Button>
        }
      />
      {loadError ? (
        <p className="text-sm text-red-700" role="alert">
          {loadError}
        </p>
      ) : null}
      {message ? <p className="text-sm text-emerald-800">{message}</p> : null}
      {error ? (
        <p className="text-sm text-red-700" role="alert">
          {error}
        </p>
      ) : null}

      <AdmissionsTabs
        syncToUrl
        tabs={[
          {
            id: "overview",
            label: "Overview",
            content: (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <AdmissionsStatCard label="Total assessments" value={stats.total} />
                <AdmissionsStatCard label="Active assessments" value={stats.active} tone="brand" />
                <AdmissionsStatCard label="Assigned candidates" value={stats.assigned} />
                <AdmissionsStatCard label="Completed attempts" value={stats.completed} tone="success" />
                <AdmissionsStatCard label="Pending attempts" value={stats.pendingAttempts} tone="warning" />
                <AdmissionsStatCard label="Pending evaluations" value={stats.pendingEvaluations} tone="warning" />
                <AdmissionsStatCard label="Passed candidates" value={stats.passed} tone="success" />
                <AdmissionsStatCard label="Failed candidates" value={stats.failed} tone="danger" />
              </div>
            ),
          },
          {
            id: "library",
            label: "Library",
            content: (
              <div className="space-y-3">
                <Input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search name, code, or status"
                  aria-label="Search assessments"
                />
                {filtered.length === 0 ? (
                  <AdmissionsEmptyState
                    title="No assessments yet"
                    description="Create a native question paper or paste a custom HTML assessment."
                  />
                ) : (
                  <LibraryTable tests={filtered} />
                )}
              </div>
            ),
          },
          {
            id: "create",
            label: "Create",
            content: canManage ? (
              <div className="grid gap-4 lg:grid-cols-2">
                <CreateCard
                  mode="NATIVE"
                  title="Native question builder"
                  body="MCQ, true/false, short answer, descriptive, numerical, and logical questions. Objective items are marked on the server."
                  institutionId={institutionId}
                  onCreate={create}
                />
                <CreateCard
                  mode="HTML"
                  title="Custom HTML assessment"
                  body={HTML_ASSESSMENT_GUIDE}
                  institutionId={institutionId}
                  onCreate={create}
                />
              </div>
            ) : (
              <AdmissionsEmptyState title="View only" description="You cannot create assessments." />
            ),
          },
          {
            id: "assigned",
            label: "Assigned",
            content: (
              <AdmissionsSectionCard
                title="Assigned candidates"
                description="Assignments stay on the applicant file so a test cannot cross institutions."
              >
                <p className="m-0 text-sm text-[var(--issm-muted)]">
                  Open the application, then use Send assessment. {stats.assigned} candidate
                  {stats.assigned === 1 ? "" : "s"} currently have an attempt. {stats.pendingAttempts} are
                  still open.
                </p>
                <Button asChild size="sm" className="mt-3" variant="outline">
                  <Link href="/admissions/applications">Open applications</Link>
                </Button>
              </AdmissionsSectionCard>
            ),
          },
          {
            id: "results",
            label: "Results",
            content: (
              <AdmissionsSectionCard
                title="Submissions and results"
                description="Official marks are visible here and on the applicant file. Unverified HTML scores are not passes."
              >
                <p className="m-0 text-sm text-[var(--issm-muted)]">
                  {stats.completed} submitted attempts. {stats.pendingEvaluations} still need evaluation or
                  verification. {stats.passed} official passes and {stats.failed} official fails.
                </p>
                <Button asChild size="sm" className="mt-3" variant="outline">
                  <Link href="/admissions/applications">Review on the applicant file</Link>
                </Button>
              </AdmissionsSectionCard>
            ),
          },
          {
            id: "interviews",
            label: "Interviews",
            content: (
              <AdmissionsSectionCard
                title="Interview assessments"
                description="Scheduling, panels, and evaluations already live in Interviews. This center does not replace them."
              >
                <Button asChild size="sm">
                  <Link href="/admissions/interviews">Open interviews</Link>
                </Button>
              </AdmissionsSectionCard>
            ),
          },
          {
            id: "reports",
            label: "Reports",
            content: (
              <AdmissionsSectionCard title="Assessment report" description="Counts from the current institution.">
                <ul className="m-0 list-disc space-y-1 pl-5 text-sm">
                  <li>{stats.active} published assessments</li>
                  <li>{stats.completed} completed attempts</li>
                  <li>{stats.pendingEvaluations} pending evaluations</li>
                  <li>{stats.passed} passed and {stats.failed} failed on official results</li>
                </ul>
                <div className="mt-3">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setMessage("Report figures above are live. No separate export was generated.");
                    }}
                  >
                    Refresh note
                  </Button>
                </div>
              </AdmissionsSectionCard>
            ),
          },
        ]}
      />
    </div>
  );
}

function CreateCard({
  mode,
  title,
  body,
  institutionId,
  onCreate,
}: {
  mode: "NATIVE" | "HTML";
  title: string;
  body: string;
  institutionId: string;
  onCreate: (formData: FormData) => Promise<void>;
}) {
  return (
    <AdmissionsSectionCard title={title} description={body}>
      <form action={onCreate} className="grid gap-3">
        <input type="hidden" name="institutionId" value={institutionId} />
        <input type="hidden" name="deliveryMode" value={mode} />
        <AdmissionsField id={`${mode}-code`} label="Code" required>
          <Input id={`${mode}-code`} name="code" required placeholder={mode === "HTML" ? "HTML-UG-2026" : "MET-UG-2026"} />
        </AdmissionsField>
        <AdmissionsField id={`${mode}-title`} label="Assessment name" required>
          <Input id={`${mode}-title`} name="title" required />
        </AdmissionsField>
        <div className="grid gap-3 sm:grid-cols-2">
          <AdmissionsField id={`${mode}-duration`} label="Duration (minutes)">
            <Input id={`${mode}-duration`} name="durationMinutes" type="number" min={5} max={480} defaultValue={60} />
          </AdmissionsField>
          <AdmissionsField id={`${mode}-pass`} label="Pass mark">
            <Input id={`${mode}-pass`} name="passMark" type="number" min={0} max={100} defaultValue={40} />
          </AdmissionsField>
        </div>
        <Button type="submit" size="sm">
          {mode === "HTML" ? "Paste HTML next" : "Build questions"}
        </Button>
      </form>
    </AdmissionsSectionCard>
  );
}

function LibraryTable({ tests }: { tests: AssessmentCenterRow[] }) {
  return (
    <AdmissionsDataTable stickyHeader>
      <thead>
        <tr>
          <th>Assessment</th>
          <th>Type</th>
          <th>Duration</th>
          <th>Max</th>
          <th>Pass</th>
          <th>Assigned</th>
          <th>Completed</th>
          <th>Status</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>
        {tests.map((test) => (
          <tr key={test.id}>
            <td>
              <div className="font-semibold">{test.title}</div>
              <div className="font-mono text-[11px] text-[var(--issm-muted)]">{test.code}</div>
            </td>
            <td>{test.delivery_mode === "HTML" ? "Custom HTML" : "Native"}</td>
            <td>{test.duration_minutes} min</td>
            <td>{test.max_marks == null ? "In HTML" : test.max_marks}</td>
            <td>{test.pass_mark}</td>
            <td>{test.assigned}</td>
            <td>{test.completed}</td>
            <td>
              <AdmissionsStatusBadge label={test.status} />
            </td>
            <td>
              <div className="flex flex-wrap gap-2">
                <Button asChild size="sm" variant="outline">
                  <Link href={`/admissions/applications/met-tests/${test.id}`}>
                    {test.status === "DRAFT" ? "Edit draft" : "Preview"}
                  </Link>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link href="/admissions/applications">Assign</Link>
                </Button>
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </AdmissionsDataTable>
  );
}
