"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";

import { useEffect, useMemo, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Code2, ListChecks } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsField,
  AdmissionsModal,
  AdmissionsPageHeader,
  AdmissionsSectionCard,
  AdmissionsStatCard,
  AdmissionsStatusBadge,
  AdmissionsTabs,
} from "@/components/admissions/ui";
import { AssessmentMonitoringModal } from "@/components/admissions/assessment-monitoring-modal";
import {
  AssessmentLibraryMoreMenu,
  type AssessmentLibraryMenuAction,
} from "@/components/admissions/assessment-library-more-menu";
import {
  activateMetTestAction,
  archiveMetTestAction,
  createMetTestAction,
  deactivateMetTestAction,
  deleteMetTestDraftAction,
  duplicateMetTestAction,
  getMetTestDetailAction,
  updateMetTestDraftAction,
} from "@/server/actions/admissions-met-tests";
import { copyMetAttemptLinkAction } from "@/server/actions/admissions-met-runner";
import { listTestAttemptMonitoringSummariesAction } from "@/server/actions/admissions-assessment-monitoring";
import {
  loadAssessmentCenterApplicationsAction,
  loadAssessmentCenterAttemptsAction,
  loadAssessmentCodesReadyAction,
} from "@/server/actions/admissions-assessment-center";
import {
  assignedAttemptRows,
  formatAttemptMarks,
  resultAttemptRows,
  type AssessmentCenterAttemptRow,
  type AssessmentCenterStats,
} from "@/lib/admissions/assessment-center";
import { MET_ATTEMPT_STATUS_LABELS, type MetAttemptStatus } from "@/lib/admissions/met-runner";
import {
  ADMISSION_MET_TEST_STATUS_LABELS,
  type AdmissionMetTestListItem,
  type AdmissionMetTestStatus,
} from "@/lib/admissions/met-tests";

export type AssessmentCenterRow = AdmissionMetTestListItem & {
  max_marks: number | null;
  assigned: number;
  completed: number;
};

function attemptStatusLabel(status: string) {
  if (status in MET_ATTEMPT_STATUS_LABELS) {
    return MET_ATTEMPT_STATUS_LABELS[status as MetAttemptStatus];
  }
  return status;
}

export function AssessmentCenterWorkspace({
  tests,
  attempts: initialAttempts = [],
  stats,
  institutionId,
  canManage,
  loadError,
  assessmentSchemaReady = true,
  assessmentCodesReady: initialCodesReady = false,
  deferAttempts = false,
  deferApplicationHydrate = false,
}: {
  tests: AssessmentCenterRow[];
  attempts?: AssessmentCenterAttemptRow[];
  stats: AssessmentCenterStats;
  institutionId: string;
  canManage: boolean;
  loadError?: string;
  /** False when the Assessment Center columns are not on this database yet. */
  assessmentSchemaReady?: boolean;
  /** False when the code allocator is not on this database yet. */
  assessmentCodesReady?: boolean;
  /** When true, attempt snapshots + KPIs hydrate after paint via server action. */
  deferAttempts?: boolean;
  /** When true, applicant labels hydrate after paint (KPIs already accurate). */
  deferApplicationHydrate?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [liveTests, setLiveTests] = useState(tests);
  const [liveStats, setLiveStats] = useState(stats);
  const [attempts, setAttempts] = useState(initialAttempts);
  /** Overview/Library KPI readiness (accurate without applicant hydrate). */
  const [statsPending, setStatsPending] = useState(deferAttempts && initialAttempts.length === 0);
  /** Assigned/Results row labels — waits for application hydrate. */
  const [attemptsPending, setAttemptsPending] = useState(
    (deferAttempts && initialAttempts.length === 0) ||
      (deferApplicationHydrate && initialAttempts.length > 0),
  );
  const [assessmentCodesReady, setAssessmentCodesReady] = useState(initialCodesReady);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return liveTests;
    return liveTests.filter((test) =>
      `${test.title} ${test.code} ${test.status} ${test.delivery_mode}`.toLowerCase().includes(needle),
    );
  }, [query, liveTests]);
  const assignedRows = useMemo(() => assignedAttemptRows(attempts), [attempts]);
  const resultRows = useMemo(() => resultAttemptRows(attempts), [attempts]);
  const attemptStat = (value: number) => (statsPending ? "—" : value);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync RSC soft-nav props into mutable workspace state
    setLiveTests(tests);
  }, [tests]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync RSC soft-nav props into mutable workspace state
    setLiveStats(stats);
  }, [stats]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync RSC attempt snapshot before deferred hydrate
    setAttempts(initialAttempts);
  }, [initialAttempts]);

  useEffect(() => {
    if (!deferAttempts) return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- mark pending before async attempt hydrate starts
    setStatsPending(true);
    setAttemptsPending(true);
    void (async () => {
      const result = await loadAssessmentCenterAttemptsAction();
      if (cancelled) return;
      if (result.ok) {
        setAttempts(result.attempts);
        setLiveStats(result.stats);
        setLiveTests((prev) =>
          prev.map((test) => ({
            ...test,
            assigned: result.testCounts[test.id]?.assigned ?? test.assigned,
            completed: result.testCounts[test.id]?.completed ?? test.completed,
            max_marks:
              test.id in result.maxMarksByTestId
                ? result.maxMarksByTestId[test.id]
                : test.max_marks,
          })),
        );
        setStatsPending(false);
        if (result.applicationIds.length === 0) {
          setAttemptsPending(false);
          return;
        }
        const apps = await loadAssessmentCenterApplicationsAction(result.applicationIds);
        if (cancelled) return;
        if (apps.ok) {
          setAttempts((prev) =>
            prev.map((row) => {
              const meta = apps.applications[row.application_id];
              if (!meta) return row;
              return {
                ...row,
                applicant_name: meta.applicant_name,
                application_number: meta.application_number,
                programme_name: meta.programme_name,
              };
            }),
          );
        }
      } else {
        setStatsPending(false);
      }
      setAttemptsPending(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [deferAttempts]);

  useEffect(() => {
    if (deferAttempts || !deferApplicationHydrate) return;
    if (initialAttempts.length === 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- no applicants to hydrate; clear pending flag
      setAttemptsPending(false);
      return;
    }
    let cancelled = false;
    setAttemptsPending(true);
    const applicationIds = [...new Set(initialAttempts.map((row) => row.application_id))];
    void (async () => {
      const apps = await loadAssessmentCenterApplicationsAction(applicationIds);
      if (cancelled) return;
      if (apps.ok) {
        setAttempts((prev) =>
          prev.map((row) => {
            const meta = apps.applications[row.application_id];
            if (!meta) return row;
            return {
              ...row,
              applicant_name: meta.applicant_name,
              application_number: meta.application_number,
              programme_name: meta.programme_name,
            };
          }),
        );
      }
      setAttemptsPending(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [deferAttempts, deferApplicationHydrate, initialAttempts]);

  useEffect(() => {
    if (!canManage || initialCodesReady) return;
    let cancelled = false;
    void (async () => {
      const result = await loadAssessmentCodesReadyAction();
      if (cancelled || !result.ok) return;
      setAssessmentCodesReady(result.ready);
    })();
    return () => {
      cancelled = true;
    };
  }, [canManage, initialCodesReady]);

  const create = async (formData: FormData) => {
    const result = await createMetTestAction(formData);
    if (!result.ok || !result.id) {
      return {
        ok: false as const,
        message: result.ok ? "The assessment could not be created." : result.message,
      };
    }
    return { ok: true as const, id: result.id, code: result.code };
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
              <div
                className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
                aria-busy={statsPending}
                data-assessment-stats-pending={statsPending ? "true" : "false"}
              >
                <AdmissionsStatCard label="Total assessments" value={liveStats.total} />
                <AdmissionsStatCard label="Active assessments" value={liveStats.active} tone="brand" />
                <AdmissionsStatCard label="Assigned candidates" value={attemptStat(liveStats.assigned)} />
                <AdmissionsStatCard
                  label="Completed attempts"
                  value={attemptStat(liveStats.completed)}
                  tone="success"
                />
                <AdmissionsStatCard
                  label="Pending attempts"
                  value={attemptStat(liveStats.pendingAttempts)}
                  tone="warning"
                />
                <AdmissionsStatCard
                  label="Pending evaluations"
                  value={attemptStat(liveStats.pendingEvaluations)}
                  tone="warning"
                />
                <AdmissionsStatCard
                  label="Passed candidates"
                  value={attemptStat(liveStats.passed)}
                  tone="success"
                />
                <AdmissionsStatCard
                  label="Failed candidates"
                  value={attemptStat(liveStats.failed)}
                  tone="danger"
                />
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
                  <LibraryTable
                    tests={filtered}
                    institutionId={institutionId}
                    canManage={canManage}
                    onMessage={setMessage}
                    countsPending={statsPending}
                  />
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
                assessmentCodesReady={assessmentCodesReady}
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
              <AssignedAttemptsPanel rows={assignedRows} pending={attemptsPending} />
            ),
          },
          {
            id: "results",
            label: "Results",
            content: <ResultsAttemptsPanel rows={resultRows} pending={attemptsPending} />,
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
                  <li>{liveStats.active} published assessments</li>
                  <li>
                    {statsPending ? "—" : liveStats.completed} completed attempts
                  </li>
                  <li>
                    {statsPending ? "—" : liveStats.pendingEvaluations} pending evaluations
                  </li>
                  <li>
                    {statsPending
                      ? "Official pass/fail counts load with Results"
                      : `${liveStats.passed} passed and ${liveStats.failed} failed on official results`}
                  </li>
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

const HTML_SCHEMA_WARNING =
  "This HTML assessment cannot be saved on this database yet. The assessment center columns are missing. Nothing has been saved.";
const CODE_MIGRATION_WARNING =
  "Assessment codes cannot be assigned until the assessment code migration is applied. Nothing has been saved.";

type AssessmentMethod = "NATIVE" | "HTML";

type DraftFields = {
  title: string;
  duration: string;
  passMark: string;
  camera: boolean;
  snapshotInterval: "1" | "2" | "3" | "5";
  draftId: string | null;
  code: string | null;
};

const EMPTY_FIELDS: DraftFields = {
  title: "",
  duration: "60",
  passMark: "40",
  camera: false,
  snapshotInterval: "3",
  draftId: null,
  code: null,
};

function CreateAssessmentWizard({
  institutionId,
  assessmentSchemaReady,
  assessmentCodesReady,
  onCreate,
}: {
  institutionId: string;
  assessmentSchemaReady: boolean;
  assessmentCodesReady: boolean;
  onCreate: (
    formData: FormData,
  ) => Promise<{ ok: true; id: string; code?: string } | { ok: false; message: string }>;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const draftParam = searchParams?.get("draft") ?? "";
  const methodParam = searchParams?.get("method");
  const wizardParam = searchParams?.get("wizard");
  const initialMethod = methodParam === "HTML" || methodParam === "NATIVE" ? methodParam : null;
  const [method, setMethod] = useState<AssessmentMethod | null>(initialMethod);
  const [step, setStep] = useState<1 | 2>(wizardParam === "details" || (draftParam && wizardParam !== "method") ? 2 : 1);
  const [fields, setFields] = useState<Record<AssessmentMethod, DraftFields>>({
    NATIVE: { ...EMPTY_FIELDS },
    HTML: { ...EMPTY_FIELDS },
  });
  const [saved, setSaved] = useState<Record<AssessmentMethod, DraftFields>>({
    NATIVE: { ...EMPTY_FIELDS },
    HTML: { ...EMPTY_FIELDS },
  });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const current = method ? fields[method] : null;
  const htmlBlocked = method === "HTML" && !assessmentSchemaReady;
  const saveBlocked = !assessmentCodesReady || htmlBlocked;

  useEffect(() => {
    if (!draftParam) return;
    let cancelled = false;
    getMetTestDetailAction(draftParam).then((result) => {
      if (cancelled || !result.ok) return;
      const detail = result.detail;
      const loadedMethod: AssessmentMethod = detail.delivery_mode === "HTML" ? "HTML" : "NATIVE";
      const interval = Number(detail.snapshot_interval_minutes ?? 3);
      const loaded: DraftFields = {
        title: detail.title,
        duration: String(detail.duration_minutes),
        passMark: String(detail.pass_mark),
        camera: Boolean(detail.camera_required),
        snapshotInterval:
          interval === 1 || interval === 2 || interval === 5 ? String(interval) as "1" | "2" | "3" | "5" : "3",
        draftId: detail.id,
        code: detail.code,
      };
      setMethod(loadedMethod);
      setFields((prev) => ({ ...prev, [loadedMethod]: loaded }));
      setSaved((prev) => ({ ...prev, [loadedMethod]: loaded }));
      setStep(wizardParam === "method" ? 1 : 2);
    });
    return () => {
      cancelled = true;
    };
  }, [draftParam, wizardParam]);

  useEffect(() => {
    if (!method || !current) return;
    const baseline = saved[method];
    const dirty =
      current.title !== baseline.title ||
      current.duration !== baseline.duration ||
      current.passMark !== baseline.passMark ||
      current.camera !== baseline.camera ||
      current.snapshotInterval !== baseline.snapshotInterval;
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [current, method, saved]);

  const writeWizardUrl = (nextMethod: AssessmentMethod, nextStep: 1 | 2, draftId: string | null) => {
    const params = new URLSearchParams(searchParams?.toString() ?? "");
    params.set("tab", "create");
    params.set("method", nextMethod);
    params.set("wizard", nextStep === 2 ? "details" : "method");
    if (draftId) params.set("draft", draftId);
    else params.delete("draft");
    router.replace(`/admissions/assessments?${params.toString()}`, { scroll: false });
  };

  const updateCurrent = (patch: Partial<DraftFields>) => {
    if (!method) return;
    setFields((prev) => ({ ...prev, [method]: { ...prev[method], ...patch } }));
  };

  const submitDetails = () => {
    if (!method || !current) return;
    const errors: Record<string, string> = {};
    const title = current.title.trim();
    const duration = Number(current.duration);
    const passMark = Number(current.passMark);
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
    if (!assessmentCodesReady) {
      setFormError(CODE_MIGRATION_WARNING);
      return;
    }
    if (htmlBlocked) {
      setFormError(HTML_SCHEMA_WARNING);
      return;
    }
    setFormError(null);
    const draftId = current.draftId;
    startTransition(async () => {
      if (draftId) {
        const update = new FormData();
        update.set("institutionId", institutionId);
        update.set("id", draftId);
        update.set("title", title);
        update.set("durationMinutes", String(duration));
        update.set("passMark", String(passMark));
        if (method === "NATIVE") {
          update.set("cameraRequired", current.camera ? "true" : "false");
          update.set("snapshotIntervalMinutes", current.snapshotInterval);
        }
        const savedDraft = await updateMetTestDraftAction(update);
        if (!savedDraft.ok) {
          setFormError(savedDraft.message);
          return;
        }
        const next = { ...current, title, duration: String(duration), passMark: String(passMark) };
        setFields((prev) => ({ ...prev, [method]: next }));
        setSaved((prev) => ({ ...prev, [method]: next }));
        openBuilder(method, draftId);
        return;
      }

      const formData = new FormData();
      formData.set("institutionId", institutionId);
      formData.set("deliveryMode", method);
      formData.set("title", title);
      formData.set("durationMinutes", String(duration));
      formData.set("passMark", String(passMark));
      const created = await onCreate(formData);
      if (!created.ok) {
        setFormError(created.message);
        return;
      }
      const code = created.code ?? null;
      if (method === "NATIVE" && (current.camera || current.snapshotInterval !== "3")) {
        const cameraForm = new FormData();
        cameraForm.set("institutionId", institutionId);
        cameraForm.set("id", created.id);
        cameraForm.set("cameraRequired", current.camera ? "true" : "false");
        cameraForm.set("snapshotIntervalMinutes", current.snapshotInterval);
        const savedCamera = await updateMetTestDraftAction(cameraForm);
        if (!savedCamera.ok) {
          setFormError(`${savedCamera.message} The draft exists, and Camera required was not saved.`);
          const next = {
            ...current,
            title,
            duration: String(duration),
            passMark: String(passMark),
            draftId: created.id,
            code,
          };
          setFields((prev) => ({ ...prev, [method]: next }));
          setSaved((prev) => ({ ...prev, [method]: next }));
          writeWizardUrl(method, 2, created.id);
          return;
        }
      }
      const next = {
        ...current,
        title,
        duration: String(duration),
        passMark: String(passMark),
        draftId: created.id,
        code,
      };
      setFields((prev) => ({ ...prev, [method]: next }));
      setSaved((prev) => ({ ...prev, [method]: next }));
      openBuilder(method, created.id);
    });
  };

  const openBuilder = (nextMethod: AssessmentMethod, draftId: string) => {
    const params = new URLSearchParams(searchParams?.toString() ?? "");
    params.set("tab", "create");
    params.set("method", nextMethod);
    params.set("wizard", "details");
    params.set("draft", draftId);
    window.history.replaceState(window.history.state, "", `/admissions/assessments?${params.toString()}`);
    router.push(`/admissions/applications/met-tests/${draftId}?step=build`);
  };

  return (
    <div className="mx-auto w-full max-w-5xl space-y-4">
      <ol className="grid gap-2 sm:grid-cols-3" aria-label="Creation steps">
        {[
          ["1", "Select method"],
          ["2", "Assessment details"],
          ["3", "Build assessment"],
        ].map(([number, label], index) => {
          const currentStep = index + 1 === step;
          const complete = index + 1 < step;
          return (
            <li
              key={label}
              aria-current={currentStep ? "step" : undefined}
              className={`rounded-lg border px-4 py-3 text-sm ${
                currentStep
                  ? "border-[var(--issm-brand)] bg-[var(--issm-surface)]"
                  : "border-[var(--issm-line)] text-[var(--issm-muted)]"
              }`}
            >
              <span className="font-semibold">Step {number}</span>
              <span className="mt-0.5 block">{label}</span>
              {complete ? <span className="mt-1 block text-xs">Done</span> : null}
            </li>
          );
        })}
      </ol>

      {!assessmentCodesReady ? (
        <p className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950" role="status">
          {CODE_MIGRATION_WARNING}
        </p>
      ) : null}
      {method === "HTML" && !assessmentSchemaReady ? (
        <p className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950" role="status">
          {HTML_SCHEMA_WARNING}
        </p>
      ) : null}
      {formError ? (
        <p className="text-sm text-red-700" role="alert">
          {formError}
        </p>
      ) : null}

      {step === 1 || !method || !current ? (
        <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <MethodCard
              title="Native Assessment"
              description="Create MCQ, logical reasoning, and descriptive tests"
              selected={method === "NATIVE"}
              icon={<ListChecks aria-hidden className="h-6 w-6" />}
              onSelect={() => {
                setMethod("NATIVE");
                setFieldErrors({});
                setFormError(null);
              }}
            />
            <MethodCard
              title="Custom HTML Assessment"
              description="Paste existing HTML, CSS, and JavaScript examinations"
              selected={method === "HTML"}
              icon={<Code2 aria-hidden className="h-6 w-6" />}
              onSelect={() => {
                setMethod("HTML");
                setFieldErrors({});
                setFormError(null);
              }}
            />
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              disabled={!method}
              onClick={() => {
                if (!method) return;
                setStep(2);
                writeWizardUrl(method, 2, fields[method].draftId);
              }}
            >
              Continue
            </Button>
          </div>
        </div>
      ) : (
        <AdmissionsSectionCard
          title={method === "HTML" ? "Custom HTML Assessment" : "Native Assessment"}
          description="Programme and intake stay on the applicant file. Assign this assessment after it is published."
        >
          <form data-issm-confirm="save"
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              submitDetails();
            }}
          >
            <AdmissionsField id="assessment-name" label="Assessment name" required error={fieldErrors.title}>
              <Input
                id="assessment-name"
                value={current.title}
                onChange={(event) => updateCurrent({ title: event.target.value })}
                required
                aria-invalid={fieldErrors.title ? true : undefined}
              />
            </AdmissionsField>
            <div className="grid gap-4 sm:grid-cols-2">
              <AdmissionsField
                id="assessment-duration"
                label="Duration (minutes)"
                error={fieldErrors.durationMinutes}
              >
                <Input
                  id="assessment-duration"
                  type="number"
                  min={5}
                  max={480}
                  value={current.duration}
                  onChange={(event) => updateCurrent({ duration: event.target.value })}
                  required
                  aria-invalid={fieldErrors.durationMinutes ? true : undefined}
                />
              </AdmissionsField>
              <AdmissionsField id="assessment-pass" label="Pass mark" error={fieldErrors.passMark}>
                <Input
                  id="assessment-pass"
                  type="number"
                  min={0}
                  max={100}
                  value={current.passMark}
                  onChange={(event) => updateCurrent({ passMark: event.target.value })}
                  required
                  aria-invalid={fieldErrors.passMark ? true : undefined}
                />
              </AdmissionsField>
            </div>
            {method === "NATIVE" && assessmentSchemaReady ? (
              <div className="space-y-3">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={current.camera}
                    onChange={(event) => updateCurrent({ camera: event.target.checked })}
                  />
                  Camera required
                </label>
                {current.camera ? (
                  <AdmissionsField id="assessment-snapshot-interval" label="Monitoring still interval">
                    <select
                      id="assessment-snapshot-interval"
                      className="h-10 w-full rounded-md border border-[var(--issm-border)] bg-[var(--issm-surface)] px-3 text-sm"
                      value={current.snapshotInterval}
                      onChange={(event) =>
                        updateCurrent({
                          snapshotInterval: event.target.value as DraftFields["snapshotInterval"],
                        })
                      }
                    >
                      <option value="1">Every 1 minute</option>
                      <option value="2">Every 2 minutes</option>
                      <option value="3">Every 3 minutes (default)</option>
                      <option value="5">Every 5 minutes</option>
                    </select>
                  </AdmissionsField>
                ) : null}
              </div>
            ) : null}
            <div>
              <p className="m-0 text-sm font-medium">Assessment code</p>
              <p className="mt-1 font-mono text-sm" aria-live="polite">
                {current.code ?? "Assigned automatically when this draft is saved."}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setStep(1);
                  setFormError(null);
                  writeWizardUrl(method, 1, current.draftId);
                }}
              >
                Back
              </Button>
              <Button type="submit" disabled={pending || saveBlocked} loading={pending} loadingLabel="Saving draft…">
                Continue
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
  selected,
  icon,
  onSelect,
}: {
  title: string;
  description: string;
  selected: boolean;
  icon: ReactNode;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={`flex h-full min-h-40 flex-col items-start gap-4 rounded-lg border bg-[var(--issm-surface)] p-6 text-left shadow-[var(--issm-shadow-soft)] hover:border-[var(--issm-brand)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--issm-brand)] ${
        selected ? "border-[var(--issm-brand)] ring-2 ring-[var(--issm-brand)]" : "border-[var(--issm-line)]"
      }`}
    >
      <span className="inline-flex h-12 w-12 items-center justify-center rounded-md bg-[var(--issm-surface-muted)]">
        {icon}
      </span>
      <span>
        <span className="block text-lg font-semibold">{title}</span>
        <span className="mt-1 block text-sm text-[var(--issm-muted)]">{description}</span>
      </span>
      <span className="text-sm font-semibold text-[var(--issm-brand)]">{selected ? "Selected" : "Select"}</span>
    </button>
  );
}

function AssignedAttemptsPanel({
  rows,
  pending = false,
}: {
  rows: AssessmentCenterAttemptRow[];
  pending?: boolean;
}) {
  if (pending && rows.length === 0) {
    return <p className="text-sm text-[var(--issm-muted)]">Loading assignments…</p>;
  }
  if (rows.length === 0) {
    return (
      <AdmissionsEmptyState
        title="No assignments yet"
        description="Send an assessment from an application file. Assignments stay on the applicant record."
      />
    );
  }

  return (
    <AdmissionsSectionCard title="Assigned candidates">
      <AdmissionsDataTable
        stickyHeader
        cards={rows.map((row) => (
          <li
            key={row.id}
            className="min-w-0 rounded-xl border border-[var(--issm-line)] bg-[var(--issm-surface)] p-3.5 shadow-[var(--issm-shadow-soft)]"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="m-0 truncate text-[15px] font-bold leading-tight text-[var(--issm-ink)]">
                  {row.applicant_name}
                </p>
                <p className="m-0 mt-1 font-mono text-[10px] tracking-wide text-[var(--issm-muted)]">
                  {row.application_number}
                </p>
              </div>
              <AdmissionsStatusBadge label={attemptStatusLabel(row.status)} />
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
              <div className="min-w-0">
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                  Programme
                </dt>
                <dd className="m-0 mt-0.5 truncate font-medium text-[var(--issm-ink)]">{row.programme_name}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                  Test
                </dt>
                <dd className="m-0 mt-0.5 truncate font-medium text-[var(--issm-ink)]">{row.test_title}</dd>
              </div>
            </dl>
            <Button asChild size="sm" variant="outline" className="mt-3 h-11">
              <Link href={`/admissions/applications/${row.application_id}?tab=assessment`}>Details</Link>
            </Button>
          </li>
        ))}
      >
        <thead>
          <tr>
            <th>Name</th>
            <th>Application ID</th>
            <th>Programme</th>
            <th>Test</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td className="font-semibold">{row.applicant_name}</td>
              <td className="font-mono text-xs">{row.application_number}</td>
              <td>{row.programme_name}</td>
              <td>
                <div className="font-medium">{row.test_title}</div>
                {row.test_code ? (
                  <div className="font-mono text-[11px] text-[var(--issm-muted)]">{row.test_code}</div>
                ) : null}
              </td>
              <td>
                <AdmissionsStatusBadge label={attemptStatusLabel(row.status)} />
              </td>
              <td>
                <Button asChild size="sm" variant="outline">
                  <Link href={`/admissions/applications/${row.application_id}?tab=assessment`}>Details</Link>
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </AdmissionsDataTable>
    </AdmissionsSectionCard>
  );
}

function ResultsAttemptsPanel({
  rows,
  pending = false,
}: {
  rows: AssessmentCenterAttemptRow[];
  pending?: boolean;
}) {
  if (pending && rows.length === 0) {
    return <p className="text-sm text-[var(--issm-muted)]">Loading results…</p>;
  }
  if (rows.length === 0) {
    return (
      <AdmissionsEmptyState
        title="No results yet"
        description="Submitted attempts appear here with recorded marks. Official results also stay on the applicant file."
      />
    );
  }

  return (
    <AdmissionsSectionCard title="Results">
      <AdmissionsDataTable
        stickyHeader
        cards={rows.map((row) => (
          <li
            key={row.id}
            className="min-w-0 rounded-xl border border-[var(--issm-line)] bg-[var(--issm-surface)] p-3.5 shadow-[var(--issm-shadow-soft)]"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="m-0 truncate text-[15px] font-bold leading-tight text-[var(--issm-ink)]">
                  {row.applicant_name}
                </p>
                <p className="m-0 mt-1 font-mono text-[10px] tracking-wide text-[var(--issm-muted)]">
                  {row.application_number}
                </p>
              </div>
              <AdmissionsStatusBadge
                label={row.result === "PASS" || row.result === "FAIL" ? row.result : attemptStatusLabel(row.status)}
              />
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
              <div className="min-w-0">
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                  Test
                </dt>
                <dd className="m-0 mt-0.5 truncate font-medium text-[var(--issm-ink)]">{row.test_title}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                  Marks
                </dt>
                <dd className="m-0 mt-0.5 font-medium text-[var(--issm-ink)]">{formatAttemptMarks(row)}</dd>
              </div>
            </dl>
            <Button asChild size="sm" variant="outline" className="mt-3 h-11">
              <Link href={`/admissions/assessments/attempts/${row.id}`}>View Result</Link>
            </Button>
          </li>
        ))}
      >
        <thead>
          <tr>
            <th>Name</th>
            <th>Application ID</th>
            <th>Programme</th>
            <th>Test</th>
            <th>Marks</th>
            <th>Result</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td className="font-semibold">{row.applicant_name}</td>
              <td className="font-mono text-xs">{row.application_number}</td>
              <td>{row.programme_name}</td>
              <td>
                <div className="font-medium">{row.test_title}</div>
                {row.test_code ? (
                  <div className="font-mono text-[11px] text-[var(--issm-muted)]">{row.test_code}</div>
                ) : null}
              </td>
              <td>{formatAttemptMarks(row)}</td>
              <td>
                <AdmissionsStatusBadge
                  label={row.result === "PASS" || row.result === "FAIL" ? row.result : attemptStatusLabel(row.status)}
                />
              </td>
              <td>
                <Button asChild size="sm" variant="outline">
                  <Link href={`/admissions/assessments/attempts/${row.id}`}>View Result</Link>
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </AdmissionsDataTable>
    </AdmissionsSectionCard>
  );
}

type LibraryConfirm =
  | { kind: "activate" | "deactivate" | "archive" | "duplicate" | "delete"; test: AssessmentCenterRow }
  | null;

function LibraryTable({
  tests,
  institutionId,
  canManage,
  onMessage,
  countsPending = false,
}: {
  tests: AssessmentCenterRow[];
  institutionId: string;
  canManage: boolean;
  onMessage: (message: string | null) => void;
  countsPending?: boolean;
}) {
  const router = useRouter();
  const [aboutTest, setAboutTest] = useState<AssessmentCenterRow | null>(null);
  const [attempts, setAttempts] = useState<
    Array<{
      attemptId: string;
      applicationId: string | null;
      attemptStatus: string;
      officialResultVisible: boolean;
      officialResult: string | null;
      canReviewEvidence: boolean;
    }>
  >([]);
  const [aboutError, setAboutError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [reviewAttemptId, setReviewAttemptId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<LibraryConfirm>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState<string | null>(null);
  const [linkBusyId, setLinkBusyId] = useState<string | null>(null);

  const openAbout = (test: AssessmentCenterRow) => {
    setAboutTest(test);
    setAboutError(null);
    setCopiedLink(null);
    setAttempts([]);
    startTransition(async () => {
      const result = await listTestAttemptMonitoringSummariesAction(test.id);
      if (!result.ok || !("attempts" in result)) {
        setAboutError(result.ok ? "Attempts could not be loaded." : result.message);
        return;
      }
      setAttempts(result.attempts);
    });
  };

  const runLibraryAction = () => {
    if (!confirm) return;
    const formData = new FormData();
    formData.set("testId", confirm.test.id);
    formData.set("institutionId", institutionId);
    setConfirmError(null);
    startTransition(async () => {
      const result =
        confirm.kind === "activate"
          ? await activateMetTestAction(formData)
          : confirm.kind === "deactivate"
            ? await deactivateMetTestAction(formData)
            : confirm.kind === "archive"
              ? await archiveMetTestAction(formData)
              : confirm.kind === "duplicate"
                ? await duplicateMetTestAction(formData)
                : await deleteMetTestDraftAction(formData);
      if (!result.ok) {
        setConfirmError(result.message);
        return;
      }
      onMessage(result.message);
      setConfirm(null);
      if (confirm.kind === "duplicate" && result.id) {
        router.push(`/admissions/applications/met-tests/${result.id}`);
        return;
      }
      router.refresh();
    });
  };

  const copyCandidateLink = (attemptId: string, applicationId: string | null) => {
    const formData = new FormData();
    formData.set("attemptId", attemptId);
    if (applicationId) formData.set("applicationId", applicationId);
    setLinkBusyId(attemptId);
    setCopiedLink(null);
    setAboutError(null);
    startTransition(async () => {
      const result = await copyMetAttemptLinkAction(formData);
      setLinkBusyId(null);
      if (!result.ok) {
        setAboutError(result.message);
        return;
      }
      try {
        await navigator.clipboard.writeText(result.metUrl);
        setCopiedLink(result.metUrl);
        onMessage(`${result.message} Expires ${formatDisplayDateTime(result.tokenExpiresAt)}.`);
      } catch {
        setCopiedLink(result.metUrl);
        onMessage(result.message);
      }
    });
  };

  const statusLabel = (status: AdmissionMetTestStatus) =>
    ADMISSION_MET_TEST_STATUS_LABELS[status] ?? status;

  const onMenuAction = (test: AssessmentCenterRow, action: AssessmentLibraryMenuAction) => {
    if (action === "about") {
      openAbout(test);
      return;
    }
    setConfirm({ kind: action, test });
  };

  return (
    <>
      <AdmissionsDataTable
        stickyHeader
        cards={tests.map((test) => (
          <li
            key={test.id}
            className="min-w-0 rounded-xl border border-[var(--issm-line)] bg-[var(--issm-surface)] p-3.5 shadow-[var(--issm-shadow-soft)]"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="m-0 truncate text-[15px] font-bold leading-tight text-[var(--issm-ink)]">
                  {test.title}
                </p>
                <p className="m-0 mt-1 font-mono text-[10px] tracking-wide text-[var(--issm-muted)]">
                  {test.code}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <AdmissionsStatusBadge label={statusLabel(test.status)} />
                <AssessmentLibraryMoreMenu
                  testId={test.id}
                  title={test.title}
                  status={test.status}
                  assigned={test.assigned}
                  canManage={canManage}
                  onAction={(action) => onMenuAction(test, action)}
                />
              </div>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
              <div>
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                  Type
                </dt>
                <dd className="m-0 mt-0.5 font-medium text-[var(--issm-ink)]">
                  {test.delivery_mode === "HTML" ? "Custom HTML" : "Native"}
                </dd>
              </div>
              <div>
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                  Duration
                </dt>
                <dd className="m-0 mt-0.5 font-medium text-[var(--issm-ink)]">
                  {test.duration_minutes} min
                </dd>
              </div>
            </dl>
          </li>
        ))}
      >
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
              <td>
                {countsPending ? "—" : test.max_marks == null ? "In HTML" : test.max_marks}
              </td>
              <td>{test.pass_mark}</td>
              <td>{countsPending ? "—" : test.assigned}</td>
              <td>{countsPending ? "—" : test.completed}</td>
              <td>
                <AdmissionsStatusBadge label={statusLabel(test.status)} />
              </td>
              <td>
                <AssessmentLibraryMoreMenu
                  testId={test.id}
                  title={test.title}
                  status={test.status}
                  assigned={test.assigned}
                  canManage={canManage}
                  onAction={(action) => onMenuAction(test, action)}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </AdmissionsDataTable>

      <AdmissionsModal
        open={aboutTest != null}
        onClose={() => {
          setAboutTest(null);
          setCopiedLink(null);
        }}
        title={aboutTest ? `About · ${aboutTest.title}` : "About assessment"}
        description="Review assigned attempts, copy a secure candidate link when scheduled, and open monitoring evidence when authorized."
        size="lg"
        footer={
          <Button type="button" variant="outline" onClick={() => setAboutTest(null)}>
            Close
          </Button>
        }
      >
        {pending && !linkBusyId ? <p className="text-sm text-[var(--issm-muted)]">Loading attempts…</p> : null}
        {aboutError ? (
          <p className="text-sm text-red-700" role="alert">
            {aboutError}
          </p>
        ) : null}
        {copiedLink ? (
          <div className="mb-3 space-y-2 rounded border border-emerald-300 bg-emerald-50 p-3 text-sm">
            <p className="font-semibold text-emerald-900">Candidate link (shown once)</p>
            <input
              readOnly
              className="h-10 w-full rounded-md border px-3 font-mono text-xs"
              value={copiedLink}
              aria-label="Secure candidate link"
            />
          </div>
        ) : null}
        {!pending && attempts.length === 0 ? (
          <p className="text-sm text-[var(--issm-muted)]">No attempts yet for this assessment.</p>
        ) : (
          <ul className="space-y-3">
            {attempts.map((attempt) => (
              <li
                key={attempt.attemptId}
                className="flex flex-wrap items-center justify-between gap-3 rounded border border-[var(--issm-border)] p-3 text-sm"
              >
                <div>
                  <p className="font-semibold">{attempt.attemptStatus}</p>
                  <p className="text-xs text-[var(--issm-muted)]">
                    {attempt.officialResultVisible
                      ? `Official result ${attempt.officialResult}`
                      : "Official result not shown"}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {canManage && attempt.attemptStatus === "SCHEDULED" && aboutTest?.status === "PUBLISHED" ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={linkBusyId === attempt.attemptId || pending}
                      onClick={() => copyCandidateLink(attempt.attemptId, attempt.applicationId)}
                    >
                      {linkBusyId === attempt.attemptId ? "Preparing…" : "Copy Link"}
                    </Button>
                  ) : null}
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/admissions/assessments/attempts/${attempt.attemptId}`}>
                      Attempts
                    </Link>
                  </Button>
                  {attempt.canReviewEvidence ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setReviewAttemptId(attempt.attemptId)}
                    >
                      Review Evidence
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </AdmissionsModal>

      <AdmissionsModal
        open={confirm != null}
        onClose={() => {
          setConfirm(null);
          setConfirmError(null);
        }}
        title={
          confirm?.kind === "activate"
            ? "Activate assessment"
            : confirm?.kind === "deactivate"
              ? "Deactivate assessment"
              : confirm?.kind === "archive"
                ? "Archive assessment"
                : confirm?.kind === "duplicate"
                  ? "Duplicate assessment"
                  : "Delete draft"
        }
        description={
          confirm?.kind === "activate"
            ? "Candidates can be assigned again. Existing attempts stay as they are."
            : confirm?.kind === "deactivate"
              ? "Stops new assignments. In-progress and completed attempts are kept."
              : confirm?.kind === "archive"
                ? "Hides this assessment from the default library. History is retained."
                : confirm?.kind === "duplicate"
                  ? "Creates a new draft with a new assessment code. The original is unchanged."
                  : "Permanently deletes this unused draft. This cannot be undone."
        }
        size="sm"
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setConfirm(null);
                setConfirmError(null);
              }}
            >
              Cancel
            </Button>
            <Button type="button" disabled={pending || !confirm} onClick={runLibraryAction} loading={pending} loadingLabel="Working…">
              Confirm
            </Button>
          </div>
        }
      >
        {confirm ? (
          <p className="m-0 text-sm">
            <span className="font-semibold">{confirm.test.title}</span>
            <span className="mt-1 block font-mono text-xs text-[var(--issm-muted)]">
              {confirm.test.code} · {statusLabel(confirm.test.status)}
            </span>
          </p>
        ) : null}
        {confirmError ? (
          <p className="mt-3 text-sm text-red-700" role="alert">
            {confirmError}
          </p>
        ) : null}
      </AdmissionsModal>

      <AssessmentMonitoringModal
        attemptId={reviewAttemptId}
        open={reviewAttemptId != null}
        onClose={() => setReviewAttemptId(null)}
        mode="review"
      />
    </>
  );
}
