"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import {
  AcademicIconAction,
  type AcademicActionIcon,
} from "@/components/academic/academic-icon-action";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import { MarksWorkspaceView } from "@/components/academic-marks/marks-workspace-view";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import { Button } from "@/components/ui/button";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import {
  ADMIN_ASSESSMENTS_PATH,
  COORDINATOR_ASSESSMENTS_PATH,
  FACULTY_ASSESSMENTS_PATH,
} from "@/lib/academic/assessment-ui";
import { isLocalDemoRecordId, LOCAL_DEMO_BANNER } from "@/lib/academic/local-demo";
import { createRecordRequestGate } from "@/lib/academic/record-request";
import { isMarksDemoId } from "@/lib/academic/marks-demo-fixtures";
import {
  marksListDisplayLabel,
  marksListDisplayStatus,
  marksPublishedLabel,
  type MarksEligibleAssessmentRow,
  type MarksListDisplayStatus,
  type MarksWorkspaceRole,
} from "@/lib/academic/marks-ui";
import { marksReportsPath } from "@/lib/academic/marks-reports";
import { loadMarksWorkspaceModalAction } from "@/server/actions/academic-action-modals";
import { ACADEMIC_ASSESSMENT_TYPE_LABELS } from "@/types/academic-assessments";
import type { AcademicAssessmentType } from "@/types/academic-assessments";
import { cn } from "@/lib/utils";

const EMPTY: Record<MarksWorkspaceRole, string> = {
  ACADEMIC_ADMIN: "No completed assessments are ready for marks entry yet.",
  FACULTY_COORDINATOR: "No completed assessments are available in your academic scope.",
  FACULTY: "No completed assessments are available for your assigned subjects.",
};

type MarksFilter = "ALL" | MarksListDisplayStatus | "PUBLISHED";

const FILTERS: Array<{ key: MarksFilter; label: string }> = [
  { key: "ALL", label: "All" },
  { key: "NOT_STARTED", label: "Not started" },
  { key: "DRAFT", label: "Draft" },
  { key: "SUBMITTED", label: "Submitted" },
  { key: "LOCKED", label: "Locked" },
  { key: "PUBLISHED", label: "Published" },
];

function typeLabel(type: string) {
  return ACADEMIC_ASSESSMENT_TYPE_LABELS[type as AcademicAssessmentType] ?? type;
}

function formatDate(iso: string) {
  try {
    return formatDisplayDateTime(iso);
  } catch {
    return iso;
  }
}

function primaryActionLabel(role: MarksWorkspaceRole, status: MarksListDisplayStatus) {
  if (role === "FACULTY") {
    if (status === "NOT_STARTED") return "Enter marks";
    if (status === "DRAFT") return "Continue draft";
    if (status === "SUBMITTED") return "View submitted";
    return "Open";
  }
  if (role === "FACULTY_COORDINATOR") {
    if (status === "SUBMITTED") return "Review / lock";
    return "Open";
  }
  if (status === "LOCKED") return "Publish";
  if (status === "SUBMITTED") return "Review";
  return "Open";
}

function primaryActionIcon(role: MarksWorkspaceRole, status: MarksListDisplayStatus): AcademicActionIcon {
  if (role === "ACADEMIC_ADMIN" && status === "LOCKED") return "publish";
  if (status === "NOT_STARTED" || status === "DRAFT") return "edit";
  return "open";
}

function assessmentsHrefForRole(role: MarksWorkspaceRole) {
  if (role === "ACADEMIC_ADMIN") return ADMIN_ASSESSMENTS_PATH;
  if (role === "FACULTY_COORDINATOR") return COORDINATOR_ASSESSMENTS_PATH;
  return FACULTY_ASSESSMENTS_PATH;
}

export function MarksListView({
  role,
  items,
  configured,
  loadError,
  demoPreview = false,
}: {
  role: MarksWorkspaceRole;
  items: MarksEligibleAssessmentRow[];
  configured: boolean;
  loadError: string | null;
  demoPreview?: boolean;
}) {
  const [filter, setFilter] = useState<MarksFilter>("ALL");
  const [openId, setOpenId] = useState<string | null>(null);
  const requests = useRef(createRecordRequestGate());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<Awaited<
    ReturnType<typeof loadMarksWorkspaceModalAction>
  > | null>(null);

  function openMarks(id: string) {
    const token = requests.current.begin();
    if (isLocalDemoRecordId(id) || isMarksDemoId(id) || demoPreview) {
      setOpenId(id);
      setWorkspace(null);
      setLoading(false);
      setError("Demo rows are display-only. Marks mutations are blocked in local preview.");
      return;
    }
    setOpenId(id);
    setLoading(true);
    setError(null);
    void loadMarksWorkspaceModalAction(id).then((result) => {
      if (!requests.current.isCurrent(token)) return;
      setWorkspace(result);
      setLoading(false);
      if (!result.ok) setError(result.message);
    });
  }

  function closeMarks() {
    requests.current.begin();
    setOpenId(null);
    setWorkspace(null);
    setError(null);
    setLoading(false);
  }
  const filtered = useMemo(() => {
    if (filter === "ALL") return items;
    if (filter === "PUBLISHED") return items.filter((item) => item.resultsPublishedAt != null);
    return items.filter((item) => {
      if (item.resultsPublishedAt != null) return false;
      return marksListDisplayStatus(item.marksStatus) === filter;
    });
  }, [filter, items]);

  const columns = useMemo<IssmDataTableColumn<MarksEligibleAssessmentRow>[]>(
    () => [
      { key: "title", label: "Assessment", getValue: (item) => item.title },
      {
        key: "type",
        label: "Type",
        getValue: (item) => typeLabel(item.assessmentType),
      },
      { key: "subject", label: "Subject", getValue: (item) => item.subjectLabel },
      {
        key: "classSection",
        label: "Class / Section",
        getValue: (item) =>
          `${item.programmeLabel} · ${item.batchLabel} · ${item.semesterLabel} · Section ${item.sectionLabel}`,
      },
      { key: "date", label: "Date", getValue: (item) => formatDate(item.startsAt) },
      { key: "max", label: "Max", getValue: (item) => String(item.maximumMarks) },
      {
        key: "marksStatus",
        label: "Marks status",
        getValue: (item) => marksListDisplayLabel(marksListDisplayStatus(item.marksStatus)),
      },
      {
        key: "published",
        label: "Published",
        getValue: (item) => marksPublishedLabel(item.resultsPublishedAt),
      },
      { key: "actions", label: "Action", sortable: false, getValue: () => "" },
    ],
    [],
  );

  if (!configured) {
    return (
      <div className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-4 text-[13px] text-[var(--issm-muted)]">
        Marks is unavailable until Supabase is configured.
      </div>
    );
  }

  if (loadError) {
    return (
      <div
        role="alert"
        className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-[13px] text-destructive"
      >
        {loadError}
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="space-y-3">
        <div
          data-empty-state="none"
          className="flex flex-col items-center gap-2 rounded-md border border-dashed border-[var(--issm-line)] bg-white px-4 py-10 text-center"
        >
          <p className="text-[14px] font-semibold text-[var(--issm-ink)]">{EMPTY[role]}</p>
          <p className="text-[13px] text-[var(--issm-muted)]">
            Complete an assessment first, then open Marks to enter results.
          </p>
          <Button asChild size="compact" variant="outline">
            <Link href={assessmentsHrefForRole(role)}>Open assessments</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 text-[13px] text-[var(--issm-muted)]">
          Workflow: Draft → Submitted → Locked → Published. Filter by status to find the next action.
        </p>
        <Button asChild size="compact" variant="outline">
          <Link href={marksReportsPath(role)}>Reports</Link>
        </Button>
      </div>
      {demoPreview ? (
        <div
          role="status"
          data-demo-banner="marks-workflow"
          className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] font-medium text-amber-950"
        >
          {LOCAL_DEMO_BANNER}
        </div>
      ) : null}
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter marks by status">
        {FILTERS.map((chip) => {
          const active = filter === chip.key;
          return (
            <button
              key={chip.key}
              type="button"
              role="tab"
              aria-selected={active}
              className={cn(
                "rounded-md border px-2.5 py-1 text-[12px] font-semibold",
                active
                  ? "border-[var(--issm-brand)] bg-[var(--issm-brand-soft)] text-[var(--issm-navy)]"
                  : "border-[var(--issm-line)] bg-white text-[var(--issm-muted)] hover:border-[var(--issm-brand)]",
              )}
              onClick={() => setFilter(chip.key)}
            >
              {chip.label}
            </button>
          );
        })}
      </div>
      <IssmDataTable
        tableId="academic-marks-list"
        className="lead-desk-datatable"
        mode="client"
        columnSort={false}
        rows={filtered}
        columns={columns}
        getRowKey={(item) => item.id}
        emptyMessage="No assessments match this status. Choose All or another filter."
        tableClassName="min-w-[960px]"
        renderRow={(item) => {
          const display = marksListDisplayStatus(item.marksStatus);
          return (
            <>
              <td className="px-3 py-2 font-medium text-[var(--issm-ink)]">{item.title}</td>
              <td className="px-3 py-2">{typeLabel(item.assessmentType)}</td>
              <td className="px-3 py-2">{item.subjectLabel}</td>
              <td className="px-3 py-2">
                {item.programmeLabel} · {item.batchLabel} · {item.semesterLabel} · Section{" "}
                {item.sectionLabel}
              </td>
              <td className="px-3 py-2 whitespace-nowrap">{formatDate(item.startsAt)}</td>
              <td className="px-3 py-2">{item.maximumMarks}</td>
              <td className="px-3 py-2">
                <span data-marks-status={display}>{marksListDisplayLabel(display)}</span>
              </td>
              <td className="px-3 py-2">{marksPublishedLabel(item.resultsPublishedAt)}</td>
              <td className="academic-col-actions px-3 py-2">
                <AcademicIconAction
                  label={primaryActionLabel(role, display)}
                  icon={primaryActionIcon(role, display)}
                  data-action="OPEN_MARKS"
                  data-record-id={item.id}
                  variant={display === "NOT_STARTED" || display === "DRAFT" ? "default" : "outline"}
                  onClick={() => openMarks(item.id)}
                />
              </td>
            </>
          );
        }}
      />

      {openId ? (
        <AcademicsLargeModal
          title={
            workspace?.ok
              ? workspace.data.assessment?.title ?? "Marks"
              : "Marks"
          }
          subtitle="Enter and manage marks without leaving the list"
          onClose={closeMarks}
          loading={loading}
          error={error}
          onRetry={() => openMarks(openId)}
        >
          {workspace?.ok && workspace.data.assessment ? (
            <MarksWorkspaceView
              role={workspace.data.role}
              assessment={workspace.data.assessment}
              roster={workspace.data.roster}
              materialized={workspace.data.materialized}
              corrections={workspace.data.corrections}
              embedded
            />
          ) : null}
        </AcademicsLargeModal>
      ) : null}
    </div>
  );
}
