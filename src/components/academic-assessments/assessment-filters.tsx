"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  assessmentFilterChoices,
  changeAssessmentFilterScope,
  type AssessmentScopeOptions,
  type AssessmentScopeSelection,
} from "@/lib/academic/assessment-form";
import {
  assessmentListHref,
  EMPTY_ASSESSMENT_FILTERS,
  hasActiveAssessmentFilters,
  type AssessmentListFilters,
} from "@/lib/academic/assessment-ui";
import { softReplaceUrl } from "@/lib/academics/soft-desk-page-cache";
import {
  ACADEMIC_ASSESSMENT_STATUS_LABELS,
  ACADEMIC_ASSESSMENT_STATUSES,
  ACADEMIC_ASSESSMENT_TYPE_LABELS,
  ACADEMIC_ASSESSMENT_TYPES,
  type AcademicAssessmentStatus,
  type AcademicAssessmentType,
} from "@/types/academic-assessments";

const labelClass = "space-y-1 text-[12px] text-[var(--issm-muted)]";
const controlClass =
  "block h-8 rounded-md border border-[var(--issm-line)] bg-white px-2 text-[13px] text-[var(--issm-ink)]";

type ScopeField = keyof AssessmentScopeSelection;

function withQueryParams(href: string, params: Record<string, string>) {
  const entries = Object.entries(params).filter(([, value]) => value !== "");
  if (entries.length === 0) return href;
  const [path, query = ""] = href.split("?");
  const search = new URLSearchParams(query);
  for (const [key, value] of entries) search.set(key, value);
  return `${path}?${search.toString()}`;
}

const SCOPE_FILTERS: Record<
  ScopeField,
  { label: string; choices: "programmes" | "batches" | "semesters" | "sections" | "subjects"; width: string }
> = {
  programmeId: { label: "Programme", choices: "programmes", width: "min-w-[140px]" },
  batchId: { label: "Batch", choices: "batches", width: "min-w-[120px]" },
  semesterId: { label: "Semester", choices: "semesters", width: "min-w-[120px]" },
  sectionId: { label: "Section", choices: "sections", width: "min-w-[110px]" },
  subjectId: { label: "Subject", choices: "subjects", width: "min-w-[160px]" },
};

const ALL_SCOPE_FIELDS: readonly ScopeField[] = [
  "programmeId",
  "batchId",
  "semesterId",
  "sectionId",
  "subjectId",
];

export function AssessmentFilters({
  basePath,
  filters,
  options,
  scopeFields = ALL_SCOPE_FIELDS,
  showStatus = true,
  preservedParams = {},
  onSoftApply,
}: {
  basePath: string;
  filters: AssessmentListFilters;
  options: AssessmentScopeOptions;
  /** Scope selects to render, in order. Faculty get subject and section; Students only subject. */
  scopeFields?: readonly ScopeField[];
  /** Hidden where status is chosen elsewhere (e.g. Student tabs). */
  showStatus?: boolean;
  /** Query values kept on Apply and Clear, such as the active Student tab. */
  preservedParams?: Record<string, string>;
  /** Soft desk: update URL + parent data without RSC remount. */
  onSoftApply?: (next: AssessmentListFilters) => void | Promise<void>;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [local, setLocal] = useState<AssessmentListFilters>(filters);
  const choices = assessmentFilterChoices(options, local);

  function setScope(field: keyof AssessmentScopeSelection, value: string) {
    setLocal((current) => ({ ...current, ...changeAssessmentFilterScope(options, current, field, value) }));
  }

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const href = withQueryParams(assessmentListHref(basePath, local, { page: 1 }), preservedParams);
    if (onSoftApply) {
      softReplaceUrl(href);
      startTransition(() => {
        void onSoftApply({ ...local, page: 1 });
      });
      return;
    }
    startTransition(() => {
      router.push(href);
    });
  }

  function clear() {
    setLocal(EMPTY_ASSESSMENT_FILTERS);
    const href = withQueryParams(basePath, preservedParams);
    if (onSoftApply) {
      softReplaceUrl(href);
      startTransition(() => {
        void onSoftApply({ ...EMPTY_ASSESSMENT_FILTERS });
      });
      return;
    }
    startTransition(() => {
      router.push(href);
    });
  }

  return (
    <form
      role="search"
      aria-label="Filter assessments"
      onSubmit={apply}
      className="issm-stack rounded-md border border-[var(--issm-line)] bg-white p-2"
    >
      <label className={labelClass}>
        Search
        <input
          type="search"
          name="q"
          value={local.search}
          maxLength={120}
          onChange={(event) => setLocal((current) => ({ ...current, search: event.target.value }))}
          placeholder="Assessment title"
          className={`${controlClass} min-w-[180px]`}
        />
      </label>
      {showStatus ? (
        <label className={labelClass}>
          Status
          <select
            name="status"
            value={local.status}
            onChange={(event) =>
              setLocal((current) => ({
                ...current,
                status: event.target.value as AcademicAssessmentStatus | "",
              }))
            }
            className={`${controlClass} min-w-[120px]`}
          >
            <option value="">All</option>
            {ACADEMIC_ASSESSMENT_STATUSES.map((status) => (
              <option key={status} value={status}>
                {ACADEMIC_ASSESSMENT_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label className={labelClass}>
        Assessment Type
        <select
          name="type"
          value={local.assessmentType}
          onChange={(event) =>
            setLocal((current) => ({
              ...current,
              assessmentType: event.target.value as AcademicAssessmentType | "",
            }))
          }
          className={`${controlClass} min-w-[140px]`}
        >
          <option value="">All</option>
          {ACADEMIC_ASSESSMENT_TYPES.map((type) => (
            <option key={type} value={type}>
              {ACADEMIC_ASSESSMENT_TYPE_LABELS[type]}
            </option>
          ))}
        </select>
      </label>
      {scopeFields.map((field) => {
        const { label, choices: key, width } = SCOPE_FILTERS[field];
        return (
          <label key={field} className={labelClass}>
            {label}
            <select
              name={field}
              value={local[field]}
              onChange={(event) => setScope(field, event.target.value)}
              className={`${controlClass} ${width}`}
            >
              <option value="">All</option>
              {choices[key].map((row) => (
                <option key={row.id} value={row.id}>
                  {row.label}
                </option>
              ))}
            </select>
          </label>
        );
      })}
      <label className={labelClass}>
        From
        <input
          type="date"
          name="from"
          value={local.fromDate}
          onChange={(event) => setLocal((current) => ({ ...current, fromDate: event.target.value }))}
          className={controlClass}
        />
      </label>
      <label className={labelClass}>
        To
        <input
          type="date"
          name="to"
          value={local.toDate}
          onChange={(event) => setLocal((current) => ({ ...current, toDate: event.target.value }))}
          className={controlClass}
        />
      </label>
      <Button type="submit" size="sm" disabled={pending} className="h-8">
        Apply
      </Button>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="h-8"
        disabled={pending || (!hasActiveAssessmentFilters(filters) && !hasActiveAssessmentFilters(local))}
        onClick={clear}
      >
        Clear Filters
      </Button>
    </form>
  );
}
