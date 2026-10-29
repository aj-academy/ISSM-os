"use client";

import { useMemo, useState, useTransition } from "react";
import type { GovernanceReport } from "@/lib/data-protection/governance-report";
import {
  RETENTION_DRAFT_DEFAULTS,
  RETENTION_RECORD_CATEGORIES,
  RETENTION_START_EVENTS,
  retentionCategoryLabel,
  type DeletionEligibilityEvaluation,
  type LegalHoldItem,
  type RetentionPolicyItem,
  type RetentionRecordCategory,
  type RetentionStartEvent,
} from "@/lib/data-protection/retention-governance";
import {
  activateRetentionPolicyAction,
  approveLegalHoldAction,
  approveLegalHoldReleaseAction,
  createLegalHoldAction,
  createRetentionPolicyDraftAction,
  deactivateRetentionPolicyAction,
  evaluateDeletionEligibilityAction,
  rejectLegalHoldAction,
  rejectLegalHoldReleaseAction,
  requestLegalHoldReleaseAction,
} from "@/server/actions/data-protection-retention";
import {
  DataProtectionEmptyState,
  DataProtectionSummaryStrip,
  DataProtectionToolbar,
  dataProtectionFieldClass,
} from "@/components/super-admin/data-protection/ui";
import { Button } from "@/components/ui/button";

type InstitutionOption = { id: string; name: string };

type Tab = "policies" | "holds" | "eligibility" | "reporting";

export function DataProtectionRetentionWorkspace({
  policies,
  holds,
  institutions,
  report = null,
  loadError,
  enabled = false,
}: {
  policies: RetentionPolicyItem[];
  holds: LegalHoldItem[];
  institutions: InstitutionOption[];
  report?: GovernanceReport | null;
  loadError?: string;
  /** Server-evaluated ISSM_RETENTION_GOVERNANCE_ENABLED. Default off. */
  enabled?: boolean;
}) {
  const [tab, setTab] = useState<Tab>("policies");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [eligibility, setEligibility] = useState<DeletionEligibilityEvaluation | null>(null);

  const summary = useMemo(
    () => [
      { label: "Policies", value: policies.length },
      { label: "Active policies", value: policies.filter((p) => p.policyStatus === "ACTIVE").length },
      { label: "Legal holds", value: holds.length },
      {
        label: "Active holds",
        value: holds.filter((h) => h.status === "ACTIVE" || h.status === "PENDING_RELEASE").length,
      },
      { label: "Pending holds", value: holds.filter((h) => h.status === "PENDING_APPROVAL").length },
      {
        label: "Pending release",
        value: holds.filter((h) => h.status === "PENDING_RELEASE").length,
      },
    ],
    [policies, holds],
  );

  function run(label: string, fn: () => Promise<{ ok: boolean; message?: string }>) {
    setMessage(null);
    startTransition(async () => {
      const result = await fn();
      setMessage(result.ok ? `${label} succeeded.` : result.message || `${label} failed.`);
    });
  }

  if (!enabled) {
    return (
      <div className="space-y-4">
        <DataProtectionEmptyState
          title="Retention governance not yet enabled"
          description="Retention policies, legal holds, and eligibility checks stay unavailable while the rollout gate is off. Phase 1–4 features are unaffected. Physical purge is not available."
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <DataProtectionSummaryStrip items={summary} ariaLabel="Retention governance summary" />

      {loadError ? (
        <p className="rounded-[12px] border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {loadError}
        </p>
      ) : null}

      <p className="m-0 text-sm text-muted-foreground">
        Phase 5C adds dual-control hold release and DB mutation latch safety. Hold release
        requires an independent approver. Physical purge is not available.
      </p>

      <div className="flex flex-wrap gap-2">
        {(
          [
            ["policies", "Retention policies"],
            ["holds", "Legal holds"],
            ["eligibility", "Eligibility check"],
            ["reporting", "Governance report"],
          ] as const
        ).map(([key, label]) => (
          <Button
            key={key}
            type="button"
            variant={tab === key ? "default" : "outline"}
            size="sm"
            onClick={() => setTab(key)}
          >
            {label}
          </Button>
        ))}
      </div>

      {message ? (
        <p className="rounded-[12px] border border-[var(--issm-line)] bg-white px-4 py-2 text-sm">
          {message}
        </p>
      ) : null}

      {tab === "policies" ? (
        <PoliciesPanel
          policies={policies}
          institutions={institutions}
          pending={pending}
          onCreate={(input) =>
            run("Create draft policy", async () => createRetentionPolicyDraftAction(input))
          }
          onActivate={(id, reason) =>
            run("Activate policy", async () => activateRetentionPolicyAction(id, reason))
          }
          onDeactivate={(id, reason) =>
            run("Deactivate policy", async () => deactivateRetentionPolicyAction(id, reason))
          }
        />
      ) : null}

      {tab === "holds" ? (
        <HoldsPanel
          holds={holds}
          institutions={institutions}
          pending={pending}
          onCreate={(input) => run("Create legal hold", async () => createLegalHoldAction(input))}
          onApprove={(id, reason) =>
            run("Approve hold", async () => approveLegalHoldAction(id, reason))
          }
          onReject={(id, reason) =>
            run("Reject hold", async () => rejectLegalHoldAction(id, reason))
          }
          onRequestRelease={(id, reason) =>
            run("Request hold release", async () => requestLegalHoldReleaseAction(id, reason))
          }
          onApproveRelease={(id, reason) =>
            run("Approve hold release", async () => approveLegalHoldReleaseAction(id, reason))
          }
          onRejectRelease={(id, reason) =>
            run("Reject hold release", async () => rejectLegalHoldReleaseAction(id, reason))
          }
        />
      ) : null}

      {tab === "eligibility" ? (
        <EligibilityPanel
          institutions={institutions}
          pending={pending}
          evaluation={eligibility}
          onEvaluate={(input) => {
            setMessage(null);
            startTransition(async () => {
              const result = await evaluateDeletionEligibilityAction(input);
              if (!result.ok) {
                setEligibility(null);
                setMessage(result.message);
                return;
              }
              setEligibility(result.result);
              setMessage(`Eligibility result: ${result.result.result}`);
            });
          }}
        />
      ) : null}

      {tab === "reporting" ? <ReportingPanel report={report} /> : null}
    </div>
  );
}

function ReportingPanel({ report }: { report: GovernanceReport | null }) {
  if (!report) {
    return (
      <DataProtectionEmptyState
        title="Governance report unavailable"
        description="Reporting requires Phase 5B SQL. Fail closed until the migration is applied. Physical purge is not available."
      />
    );
  }
  if (report.code === "UNAVAILABLE" || report.code === "NOT_AUTHORIZED") {
    return (
      <DataProtectionEmptyState
        title="Governance report unavailable"
        description={
          report.message ||
          "Reporting could not be loaded. Fail closed until database dependencies are installed."
        }
      />
    );
  }

  const coverageGaps = report.coverage.filter((row) => row.has_active_policy !== true);

  return (
    <div className="space-y-4">
      <DataProtectionSummaryStrip
        ariaLabel="Governance report summary"
        items={[
          { label: "Policies", value: report.policies.length },
          { label: "Coverage gaps", value: coverageGaps.length },
          { label: "Active holds", value: report.activeHolds.length },
          { label: "Pending holds", value: report.pendingHolds.length },
          { label: "Pending release", value: report.pendingReleaseApprovals.length },
          { label: "Hold reviews due", value: report.pendingHoldReviews.length },
          { label: "Blocked requests", value: report.blockedDeletionRequests.length },
          { label: "Policies awaiting", value: report.policiesAwaitingApproval.length },
          { label: "Expiring (30d)", value: report.expiringRetention.length },
        ]}
      />
      <p className="m-0 text-sm text-muted-foreground">
        Aggregates are institution-scoped from live database reads. Physical purge authorized: No.
      </p>

      <ReportSection
        title="Active / pending-release holds"
        empty="No active legal holds."
        rows={report.activeHolds}
        render={(row) =>
          `${String(row.hold_reference ?? row.id)} · ${String(row.status ?? "")} · ${String(row.institution_name ?? "")} · ${String(row.scope_type ?? "")}`
        }
      />
      <ReportSection
        title="Pending hold approvals"
        empty="No holds awaiting activation approval."
        rows={report.pendingHolds}
        render={(row) =>
          `${String(row.hold_reference ?? row.id)} · ${String(row.institution_name ?? "")} · ${String(row.title ?? "")}`
        }
      />
      <ReportSection
        title="Pending release approvals"
        empty="No hold releases awaiting independent approval."
        rows={report.pendingReleaseApprovals}
        render={(row) =>
          `${String(row.hold_reference ?? row.id)} · ${String(row.institution_name ?? "")} · requested ${String(row.release_requested_at ?? "—")}`
        }
      />
      <ReportSection
        title="Policies awaiting approval"
        empty="No draft policies requiring approval."
        rows={report.policiesAwaitingApproval}
        render={(row) =>
          `${String(row.institution_name ?? "")} · ${String(row.record_category ?? "")} · draft v${String(row.policy_version ?? "")}`
        }
      />
      <ReportSection
        title="Pending hold reviews (≤30 days)"
        empty="No upcoming hold reviews."
        rows={report.pendingHoldReviews}
        render={(row) =>
          `${String(row.hold_reference ?? row.id)} · review ${String(row.review_at ?? "—")} · ${String(row.institution_name ?? "")}`
        }
      />
      <ReportSection
        title="Blocked deletion requests"
        empty="No blocked pending deletion requests."
        rows={report.blockedDeletionRequests}
        render={(row) =>
          `${String(row.request_reference ?? row.id)} · ${String(row.eligibility ?? "")} · ${String(row.institution_name ?? "")}`
        }
      />
      <ReportSection
        title="Expiring retention (next 30 days)"
        empty="No verified expiring retention windows."
        rows={report.expiringRetention}
        render={(row) =>
          `Lead ${String(row.lead_id ?? "").slice(0, 8)}… · expires ${String(row.retention_expires_at ?? "—")} · ${String(row.institution_name ?? "")}`
        }
      />
      <ReportSection
        title="Policy coverage gaps"
        empty="All categories have an active policy for listed institutions."
        rows={coverageGaps}
        render={(row) =>
          `${String(row.institution_name ?? "")} · ${String(row.record_category ?? "")}`
        }
      />
    </div>
  );
}

function ReportSection({
  title,
  empty,
  rows,
  render,
}: {
  title: string;
  empty: string;
  rows: Array<Record<string, unknown>>;
  render: (row: Record<string, unknown>) => string;
}) {
  return (
    <section className="rounded-[12px] border border-[var(--issm-line)] bg-white p-4">
      <h3 className="m-0 text-sm font-semibold">{title}</h3>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="mt-2 space-y-1 text-sm">
          {rows.slice(0, 50).map((row, index) => (
            <li key={`${title}-${index}`} className="text-muted-foreground">
              {render(row)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PoliciesPanel({
  policies,
  institutions,
  pending,
  onCreate,
  onActivate,
  onDeactivate,
}: {
  policies: RetentionPolicyItem[];
  institutions: InstitutionOption[];
  pending: boolean;
  onCreate: (input: {
    institutionId: string;
    recordCategory: RetentionRecordCategory;
    retentionDurationDays: number;
    retentionStartEvent: RetentionStartEvent;
    changeReason: string;
    notes?: string;
  }) => void;
  onActivate: (id: string, reason: string) => void;
  onDeactivate: (id: string, reason: string) => void;
}) {
  const [institutionId, setInstitutionId] = useState(institutions[0]?.id ?? "");
  const [category, setCategory] = useState<RetentionRecordCategory>("ADMISSIONS_LEAD");
  const draft = RETENTION_DRAFT_DEFAULTS.find((d) => d.recordCategory === category);

  return (
    <div className="space-y-4">
      <DataProtectionToolbar>
        <label className="block min-w-[12rem] text-xs font-semibold">
          Institution
          <select
            className={dataProtectionFieldClass}
            value={institutionId}
            onChange={(e) => setInstitutionId(e.target.value)}
          >
            {institutions.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block min-w-[12rem] text-xs font-semibold">
          Category
          <select
            className={dataProtectionFieldClass}
            value={category}
            onChange={(e) => setCategory(e.target.value as RetentionRecordCategory)}
          >
            {RETENTION_RECORD_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {retentionCategoryLabel(c)}
              </option>
            ))}
          </select>
        </label>
        <Button
          type="button"
          size="sm"
          disabled={pending || !institutionId || !draft}
          onClick={() => {
            if (!draft) return;
            onCreate({
              institutionId,
              recordCategory: draft.recordCategory,
              retentionDurationDays: draft.retentionDurationDays,
              retentionStartEvent: draft.retentionStartEvent,
              notes: draft.notes,
              changeReason: "Create draft retention policy from approved default template.",
            });
          }}
        >
          Create draft from template
        </Button>
      </DataProtectionToolbar>

      {policies.length === 0 ? (
        <DataProtectionEmptyState
          title="No retention policies yet"
          description="Create draft policies from configurable defaults, then activate only after owner/legal approval."
        />
      ) : (
        <div className="min-w-0 max-w-full overflow-x-auto rounded-[12px] border border-[var(--issm-line)] bg-white max-[1024px]:[contain:inline-size]">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-[var(--issm-line)] bg-[var(--issm-bg)] text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-2">Institution</th>
                <th className="px-3 py-2">Category</th>
                <th className="px-3 py-2">Days</th>
                <th className="px-3 py-2">Start</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Version</th>
                <th className="px-3 py-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {policies.map((p) => (
                <tr key={p.id} className="border-b border-[var(--issm-line)] last:border-0">
                  <td className="px-3 py-2">{p.institutionName || p.institutionId}</td>
                  <td className="px-3 py-2">{retentionCategoryLabel(p.recordCategory)}</td>
                  <td className="px-3 py-2">{p.retentionDurationDays}</td>
                  <td className="px-3 py-2">{p.retentionStartEvent}</td>
                  <td className="px-3 py-2">{p.policyStatus}</td>
                  <td className="px-3 py-2">v{p.policyVersion}</td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-1">
                      {p.policyStatus === "DRAFT" || p.policyStatus === "INACTIVE" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={pending}
                          onClick={() =>
                            onActivate(
                              p.id,
                              "Owner-authorized activation of retention policy after legal review.",
                            )
                          }
                        >
                          Activate
                        </Button>
                      ) : null}
                      {p.policyStatus === "ACTIVE" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={pending}
                          onClick={() =>
                            onDeactivate(
                              p.id,
                              "Deactivate retention policy pending governance re-review.",
                            )
                          }
                        >
                          Deactivate
                        </Button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function HoldsPanel({
  holds,
  institutions,
  pending,
  onCreate,
  onApprove,
  onReject,
  onRequestRelease,
  onApproveRelease,
  onRejectRelease,
}: {
  holds: LegalHoldItem[];
  institutions: InstitutionOption[];
  pending: boolean;
  onCreate: (input: {
    institutionId: string;
    title: string;
    holdReason: string;
    scopeType: "INSTITUTION" | "RECORD_CATEGORY" | "RECORD_IDS";
    recordCategory?: RetentionRecordCategory | null;
    targetRecordIds?: string[];
  }) => void;
  onApprove: (id: string, reason: string) => void;
  onReject: (id: string, reason: string) => void;
  onRequestRelease: (id: string, reason: string) => void;
  onApproveRelease: (id: string, reason: string) => void;
  onRejectRelease: (id: string, reason: string) => void;
}) {
  const [institutionId, setInstitutionId] = useState(institutions[0]?.id ?? "");
  const [title, setTitle] = useState("Institution legal hold");
  const [reason, setReason] = useState("Litigation hold pending counsel review.");

  return (
    <div className="space-y-4">
      <DataProtectionToolbar>
        <label className="block min-w-[12rem] text-xs font-semibold">
          Institution
          <select
            className={dataProtectionFieldClass}
            value={institutionId}
            onChange={(e) => setInstitutionId(e.target.value)}
          >
            {institutions.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block min-w-[14rem] flex-1 text-xs font-semibold">
          Title
          <input
            className={dataProtectionFieldClass}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label className="block min-w-[16rem] flex-1 text-xs font-semibold">
          Reason
          <input
            className={dataProtectionFieldClass}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        <Button
          type="button"
          size="sm"
          disabled={pending || !institutionId}
          onClick={() =>
            onCreate({
              institutionId,
              title,
              holdReason: reason,
              scopeType: "INSTITUTION",
            })
          }
        >
          Create institution hold
        </Button>
      </DataProtectionToolbar>

      {holds.length === 0 ? (
        <DataProtectionEmptyState
          title="No legal holds"
          description="Create a hold, then approve it. Release requires a separate independent approval. Holds stay protective until RELEASED."
        />
      ) : (
        <div className="min-w-0 max-w-full overflow-x-auto rounded-[12px] border border-[var(--issm-line)] bg-white max-[1024px]:[contain:inline-size]">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-[var(--issm-line)] bg-[var(--issm-bg)] text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-2">Reference</th>
                <th className="px-3 py-2">Institution</th>
                <th className="px-3 py-2">Title</th>
                <th className="px-3 py-2">Scope</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {holds.map((h) => (
                <tr key={h.id} className="border-b border-[var(--issm-line)] last:border-0">
                  <td className="px-3 py-2 font-mono text-xs">{h.holdReference}</td>
                  <td className="px-3 py-2">{h.institutionName || h.institutionId}</td>
                  <td className="px-3 py-2">{h.title}</td>
                  <td className="px-3 py-2">
                    {h.scopeType}
                    {h.recordCategory ? ` / ${h.recordCategory}` : ""}
                  </td>
                  <td className="px-3 py-2">{h.status}</td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-1">
                      {h.status === "PENDING_APPROVAL" ? (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={pending}
                            onClick={() =>
                              onApprove(h.id, "Approved after counsel and owner authorization.")
                            }
                          >
                            Approve
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={pending}
                            onClick={() =>
                              onReject(h.id, "Rejected — hold request not authorized.")
                            }
                          >
                            Reject
                          </Button>
                        </>
                      ) : null}
                      {h.status === "ACTIVE" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={pending}
                          onClick={() =>
                            onRequestRelease(
                              h.id,
                              "Release requested after authorized counsel review.",
                            )
                          }
                        >
                          Request release
                        </Button>
                      ) : null}
                      {h.status === "PENDING_RELEASE" ? (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={pending}
                            onClick={() =>
                              onApproveRelease(
                                h.id,
                                "Independent approval of hold release after dual-control review.",
                              )
                            }
                          >
                            Approve release
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={pending}
                            onClick={() =>
                              onRejectRelease(
                                h.id,
                                "Release rejected — hold remains active pending further review.",
                              )
                            }
                          >
                            Reject release
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function EligibilityPanel({
  institutions,
  pending,
  evaluation,
  onEvaluate,
}: {
  institutions: InstitutionOption[];
  pending: boolean;
  evaluation: DeletionEligibilityEvaluation | null;
  onEvaluate: (input: {
    institutionId: string;
    recordCategory: RetentionRecordCategory;
    recordId: string;
    recordStatus?: string;
    deletionRequestStatus?: string;
  }) => void;
}) {
  const [institutionId, setInstitutionId] = useState(institutions[0]?.id ?? "");
  const [category, setCategory] = useState<RetentionRecordCategory>("ADMISSIONS_LEAD");
  const [recordId, setRecordId] = useState("");
  const [recordStatus, setRecordStatus] = useState("DELETED");
  const [deletionRequestStatus, setDeletionRequestStatus] = useState("");

  return (
    <div className="space-y-4">
      <DataProtectionToolbar>
        <label className="block min-w-[12rem] text-xs font-semibold">
          Institution
          <select
            className={dataProtectionFieldClass}
            value={institutionId}
            onChange={(e) => setInstitutionId(e.target.value)}
          >
            {institutions.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block min-w-[12rem] text-xs font-semibold">
          Category
          <select
            className={dataProtectionFieldClass}
            value={category}
            onChange={(e) => setCategory(e.target.value as RetentionRecordCategory)}
          >
            {RETENTION_RECORD_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {retentionCategoryLabel(c)}
              </option>
            ))}
          </select>
        </label>
        <label className="block min-w-[16rem] flex-1 text-xs font-semibold">
          Record ID
          <input
            className={dataProtectionFieldClass}
            value={recordId}
            onChange={(e) => setRecordId(e.target.value)}
            placeholder="uuid"
          />
        </label>
        <label className="block min-w-[8rem] text-xs font-semibold">
          Status
          <input
            className={dataProtectionFieldClass}
            value={recordStatus}
            onChange={(e) => setRecordStatus(e.target.value)}
          />
        </label>
        <label className="block min-w-[10rem] text-xs font-semibold">
          Deletion request
          <select
            className={dataProtectionFieldClass}
            value={deletionRequestStatus}
            onChange={(e) => setDeletionRequestStatus(e.target.value)}
          >
            <option value="">None</option>
            <option value="PENDING">PENDING</option>
            <option value="APPROVED">APPROVED</option>
            <option value="REJECTED">REJECTED</option>
          </select>
        </label>
        <Button
          type="button"
          size="sm"
          disabled={pending || !institutionId || !recordId}
          onClick={() =>
            onEvaluate({
              institutionId,
              recordCategory: category,
              recordId,
              recordStatus,
              deletionRequestStatus: deletionRequestStatus || undefined,
            })
          }
        >
          Evaluate (read-only)
        </Button>
      </DataProtectionToolbar>

      {!evaluation ? (
        <DataProtectionEmptyState
          title="No evaluation yet"
          description="Run a read-only eligibility check. This never deletes records or authorizes purge."
        />
      ) : (
        <div className="rounded-[12px] border border-[var(--issm-line)] bg-white p-4 text-sm">
          <p className="m-0 text-base font-semibold">Result: {evaluation.result}</p>
          <p className="mt-1 text-muted-foreground">{evaluation.reason}</p>
          <ul className="mt-3 list-disc space-y-1 pl-5">
            {evaluation.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          <dl className="mt-4 grid gap-2 sm:grid-cols-2">
            <div>
              <dt className="text-xs uppercase text-muted-foreground">Active legal holds</dt>
              <dd className="m-0 font-medium">{evaluation.activeLegalHoldCount}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase text-muted-foreground">Physical purge authorized</dt>
              <dd className="m-0 font-medium">No</dd>
            </div>
            <div>
              <dt className="text-xs uppercase text-muted-foreground">Restore capable</dt>
              <dd className="m-0 font-medium">{evaluation.restoreCapable ? "Yes" : "No"}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase text-muted-foreground">Retention expires</dt>
              <dd className="m-0 font-medium">{evaluation.retentionExpiresAt ?? "—"}</dd>
            </div>
          </dl>
        </div>
      )}

      {/* Keep start-event constants referenced for future policy forms */}
      <p className="sr-only">{RETENTION_START_EVENTS.join(",")}</p>
    </div>
  );
}
