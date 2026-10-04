"use client";

import {
  PLACEMENT_CAMPUSES,
  PLACEMENT_SECTIONS,
  PLACEMENT_SPECIALIZATIONS,
  PLACEMENT_STUDENT_FIELDS,
  PLACEMENT_YEARS,
  emptyQualificationFilter,
  type QualificationFilter,
} from "@/lib/placement/student-dataset";

type NumberFilterKey =
  | "tenthPercentage"
  | "twelfthPercentage"
  | "ugCgpa"
  | "ugPercentage"
  | "mbaSemester1"
  | "mbaSemester2"
  | "mbaSemester3"
  | "mbaSemester4";

export function PlacementStudentFilters({
  value,
  onChange,
}: {
  value: QualificationFilter;
  onChange: (next: QualificationFilter) => void;
}) {
  return (
    <div className="grid gap-3 md:grid-cols-3">
      {PLACEMENT_STUDENT_FIELDS.map((field) => {
        if (field.key === "name" || field.key === "ugDegree" || field.key === "ugCollege") {
          const current = value[field.key];
          return (
            <label key={field.key} className="space-y-1 text-sm">
              <span>{field.label}</span>
              <input
                className="h-9 w-full rounded-md border border-[var(--issm-border)] bg-white px-3"
                value={current}
                onChange={(event) => onChange({ ...value, [field.key]: event.target.value })}
              />
            </label>
          );
        }
        if (field.kind === "campus" || field.kind === "year" || field.kind === "specialization" || field.kind === "section") {
          const options =
            field.kind === "campus"
              ? PLACEMENT_CAMPUSES
              : field.kind === "year"
                ? PLACEMENT_YEARS
                : field.kind === "specialization"
                  ? PLACEMENT_SPECIALIZATIONS
                  : PLACEMENT_SECTIONS;
          const selected =
            field.kind === "campus"
              ? value.campuses
              : field.kind === "year"
                ? value.years
                : field.kind === "specialization"
                  ? value.specializations
                  : value.sections;
          return (
            <label key={field.key} className="space-y-1 text-sm">
              <span>{field.label}</span>
              <select
                className="h-9 w-full rounded-md border border-[var(--issm-border)] bg-white px-3"
                value={field.kind === "campus" && value.campusNotSet ? "NOT_SET" : (selected[0] ?? "")}
                onChange={(event) => {
                  const chosen = event.target.value;
                  const next = chosen && chosen !== "NOT_SET" ? [chosen] : [];
                  if (field.kind === "campus") {
                    onChange({
                      ...value,
                      campuses: next as QualificationFilter["campuses"],
                      campusNotSet: chosen === "NOT_SET",
                    });
                  }
                  if (field.kind === "year") onChange({ ...value, years: next as QualificationFilter["years"] });
                  if (field.kind === "specialization") {
                    onChange({ ...value, specializations: next as QualificationFilter["specializations"] });
                  }
                  if (field.kind === "section") onChange({ ...value, sections: next as QualificationFilter["sections"] });
                }}
              >
                <option value="">{field.kind === "campus" ? "All" : "Any"}</option>
                {options.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
                {field.kind === "campus" ? <option value="NOT_SET">Not Set</option> : null}
              </select>
            </label>
          );
        }
        const key = field.key as NumberFilterKey;
        return (
          <label key={field.key} className="space-y-1 text-sm">
            <span>{field.label}</span>
            <input
              className="h-9 w-full rounded-md border border-[var(--issm-border)] bg-white px-3"
              inputMode="decimal"
              placeholder="Minimum"
              value={value[key] ?? ""}
              onChange={(event) => {
                const text = event.target.value.trim();
                onChange({ ...value, [key]: text === "" ? null : Number(text) });
              }}
            />
          </label>
        );
      })}
      <button
        type="button"
        className="h-9 self-end text-sm text-[var(--issm-muted)]"
        onClick={() => onChange(emptyQualificationFilter())}
      >
        Clear filters
      </button>
    </div>
  );
}
