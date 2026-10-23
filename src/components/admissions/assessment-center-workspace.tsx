"use client";

import { useMemo, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Code2, ListChecks } from "lucide-react";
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
import { createMetTestAction, updateMetTestDraftAction } from "@/server/actions/admissions-met-tests";
import type { AssessmentCenterStats } from "@/lib/admissions/assessment-center";
import type { AdmissionMetTestListItem } from "@/lib/admissions/met-tests";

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
  assessmentSchemaReady = true,
}: {
  tests: AssessmentCenterRow[];
  stats: AssessmentCenterStats;
  institutionId: string;
  canManage: boolean;
  loadError?: string;
  /** False when the Assessment Center columns are not on this database yet. */
  assessmentSchemaReady?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return tests;
    return tests.filter((test) =>
      `${test.title} ${test.code} ${test.status} ${test.delivery_mode}`.toLowerCase().includes(needle),
    );
  }, [query, tests]);

  const create = async (formData: FormData) => {
    const result = await createMetTestAction(formData);
    if (!result.ok || !result.id) {
      return {
        ok: false as const,
        message: result.ok ? "The assessment could not be created." : result.message,
      };
    }
    return { ok: true as const, id: result.id };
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
              <CreateAssessmentWizard
                institutionId={institutionId}
                assessmentSchemaReady={assessmentSchemaReady}
                onCreate={create}
              />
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

const MIGRATION_WARNING =
  "HTML assessments need the assessment center migration before they can be saved. Native assessments can still be drafted. Nothing has been saved.";

function CreateAssessmentWizard({
  institutionId,
  assessmentSchemaReady,
  onCreate,
}: {
  institutionId: string;
  assessmentSchemaReady: boolean;
  onCreate: (formData: FormData) => Promise<{ ok: true; id: string } | { ok: false; message: string }>;
}) {
  const [method, setMethod] = useState<"NATIVE" | "HTML" | null>(null);
  const [step, setStep] = useState<1 | 2>(1);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [draftHref, setDraftHref] = useState<string | null>(null);
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const choose = (next: "NATIVE" | "HTML") => {
    setMethod(next);
    setStep(2);
    setFieldErrors({});
    setFormError(null);
    setDraftHref(null);
  };

  const submitDetails = (formData: FormData) => {
    const errors: Record<string, string> = {};
    const code = String(formData.get("code") ?? "").trim();
    const title = String(formData.get("title") ?? "").trim();
    const duration = Number(formData.get("durationMinutes"));
    const passMark = Number(formData.get("passMark"));
    if (!code) errors.code = "Enter an assessment code.";
    if (!title) errors.title = "Enter an assessment name.";
    if (!Number.isFinite(duration) || duration < 5 || duration > 480) {
      errors.durationMinutes = "Duration must be between 5 and 480 minutes.";
    }
    if (!Number.isFinite(passMark) || passMark < 0 || passMark > 100) {
      errors.passMark = "Pass mark must be between 0 and 100.";
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setFormError("Fix the highlighted fields. The assessment was not saved.");
      return;
    }
    if (method === "HTML" && !assessmentSchemaReady) {
      setFormError(MIGRATION_WARNING);
      return;
    }
    formData.set("code", code);
    formData.set("title", title);
    setFormError(null);
    setDraftHref(null);
    startTransition(async () => {
      const created = await onCreate(formData);
      if (!created.ok) {
        setFormError(created.message);
        return;
      }
      const cameraRequested = method === "NATIVE" && String(formData.get("cameraRequired")) === "true";
      if (cameraRequested) {
        const cameraForm = new FormData();
        cameraForm.set("institutionId", institutionId);
        cameraForm.set("id", created.id);
        cameraForm.set("cameraRequired", "true");
        const saved = await updateMetTestDraftAction(cameraForm);
        if (!saved.ok) {
          setDraftHref(`/admissions/applications/met-tests/${created.id}?step=build`);
          setFormError(`${saved.message} The draft exists, and Camera required was not saved.`);
          return;
        }
      }
      router.push(`/admissions/applications/met-tests/${created.id}?step=build`);
    });
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <ol className="grid gap-2 sm:grid-cols-3" aria-label="Creation steps">
        {[
          ["1", "Select method"],
          ["2", "Assessment details"],
          ["3", "Build assessment"],
        ].map(([number, label], index) => {
          const current = index + 1 === step;
          return (
            <li
              key={label}
              aria-current={current ? "step" : undefined}
              className={`rounded-lg border px-3 py-2 text-sm ${
                current
                  ? "border-[var(--issm-brand)] bg-[var(--issm-surface)]"
                  : "border-[var(--issm-line)] text-[var(--issm-muted)]"
              }`}
            >
              <span className="font-semibold">Step {number}</span>
              <span className="mt-0.5 block">{label}</span>
            </li>
          );
        })}
      </ol>

      {!assessmentSchemaReady ? (
        <p className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950" role="status">
          {MIGRATION_WARNING}
        </p>
      ) : null}
      {formError ? (
        <p className="text-sm text-red-700" role="alert">
          {formError}
        </p>
      ) : null}
      {draftHref ? (
        <p className="text-sm">
          <Link className="font-medium underline" href={draftHref}>
            Open the saved draft
          </Link>
        </p>
      ) : null}

      {step === 1 || !method ? (
        <div className="grid gap-3 md:grid-cols-2">
          <MethodCard
            title="Native Assessment"
            description="Create MCQ, logical reasoning, and descriptive tests"
            action="Select"
            icon={<ListChecks aria-hidden className="h-5 w-5" />}
            onSelect={() => choose("NATIVE")}
          />
          <MethodCard
            title="Custom HTML Assessment"
            description="Paste existing HTML, CSS, and JavaScript examinations"
            action="Select"
            icon={<Code2 aria-hidden className="h-5 w-5" />}
            onSelect={() => choose("HTML")}
          />
        </div>
      ) : (
        <AdmissionsSectionCard
          title={method === "HTML" ? "Custom HTML Assessment" : "Native Assessment"}
          description="Programme and intake stay on the applicant file. Assign this assessment after it is published."
          actions={
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setStep(1);
                setMethod(null);
                setFormError(null);
              }}
            >
              Change method
            </Button>
          }
        >
          <form
            className="grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              submitDetails(new FormData(event.currentTarget));
            }}
          >
            <input type="hidden" name="institutionId" value={institutionId} />
            <input type="hidden" name="deliveryMode" value={method} />
            <AdmissionsField id="assessment-code" label="Assessment code" required error={fieldErrors.code}>
              <Input
                id="assessment-code"
                name="code"
                required
                autoComplete="off"
                placeholder={method === "HTML" ? "HTML-UG-2026" : "MET-UG-2026"}
                aria-invalid={fieldErrors.code ? true : undefined}
              />
            </AdmissionsField>
            <AdmissionsField id="assessment-name" label="Assessment name" required error={fieldErrors.title}>
              <Input
                id="assessment-name"
                name="title"
                required
                aria-invalid={fieldErrors.title ? true : undefined}
              />
            </AdmissionsField>
            <div className="grid gap-3 sm:grid-cols-2">
              <AdmissionsField
                id="assessment-duration"
                label="Duration (minutes)"
                error={fieldErrors.durationMinutes}
              >
                <Input
                  id="assessment-duration"
                  name="durationMinutes"
                  type="number"
                  min={5}
                  max={480}
                  defaultValue={60}
                  required
                />
              </AdmissionsField>
              <AdmissionsField id="assessment-pass" label="Pass mark" error={fieldErrors.passMark}>
                <Input
                  id="assessment-pass"
                  name="passMark"
                  type="number"
                  min={0}
                  max={100}
                  defaultValue={40}
                  required
                />
              </AdmissionsField>
            </div>
            {method === "NATIVE" && assessmentSchemaReady ? (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="cameraRequired" value="true" />
                Camera required
              </label>
            ) : null}
            {method === "HTML" && !assessmentSchemaReady ? (
              <p className="m-0 text-sm text-amber-950">This HTML assessment cannot be saved on this database yet.</p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={pending || (method === "HTML" && !assessmentSchemaReady)}>
                {pending ? "Saving draft…" : method === "HTML" ? "Continue to HTML editor" : "Continue to question builder"}
              </Button>
              <Button asChild type="button" variant="outline">
                <Link href="/admissions/assessments?tab=library">Assessment Library</Link>
              </Button>
            </div>
          </form>
        </AdmissionsSectionCard>
      )}
    </div>
  );
}

function MethodCard({
  title,
  description,
  action,
  icon,
  onSelect,
}: {
  title: string;
  description: string;
  action: string;
  icon: ReactNode;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className="flex h-full flex-col items-start gap-3 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] p-5 text-left shadow-[var(--issm-shadow-soft)] hover:border-[var(--issm-brand)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--issm-brand)]"
    >
      <span className="inline-flex h-10 w-10 items-center justify-center rounded-md bg-[var(--issm-surface-muted)]">
        {icon}
      </span>
      <span>
        <span className="block text-base font-semibold">{title}</span>
        <span className="mt-1 block text-sm text-[var(--issm-muted)]">{description}</span>
      </span>
      <span className="text-sm font-semibold text-[var(--issm-brand)]">{action}</span>
    </button>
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
