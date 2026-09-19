"use client";

import { Field } from "@/components/academic/fields";
import type { PlacementActionResult } from "@/server/actions/placement";

type Option = { id: string; label: string };

function Checklist({
  name,
  label,
  options,
  selected,
  disabled,
  error,
}: {
  name: string;
  label: string;
  options: Option[];
  selected: string[];
  disabled?: boolean;
  error?: string;
}) {
  return (
    <Field name={name} label={label} error={error}>
      <p className="text-xs text-[var(--issm-muted)]">
        Leave all unchecked for no restriction. Multiple selections in this list use OR.
      </p>
      <div className="mt-2 max-h-56 space-y-2 overflow-y-auto rounded-md border border-[var(--issm-line)] bg-[var(--issm-bg)] p-3">
        {options.length === 0 ? (
          <p className="text-sm text-[var(--issm-muted)]">No active records.</p>
        ) : (
          options.map((option) => (
            <label key={option.id} className="flex items-start gap-2 text-sm text-[var(--issm-navy)]">
              <input
                type="checkbox"
                name={name}
                value={option.id}
                defaultChecked={selected.includes(option.id)}
                disabled={disabled}
                className="mt-1"
              />
              <span>{option.label}</span>
            </label>
          ))
        )}
      </div>
    </Field>
  );
}

export function EligibilityRuleForm({
  options,
  selected,
  result,
  readOnly,
}: {
  options: {
    programmes: Option[];
    batches: Option[];
    semesters: Option[];
    sections: Option[];
    specializations: Option[];
  };
  selected: {
    programmeIds: string[];
    batchIds: string[];
    semesterIds: string[];
    sectionIds: string[];
    specializationIds: string[];
  };
  result: PlacementActionResult | null;
  readOnly: boolean;
}) {
  const errors = result && !result.ok ? result.fieldErrors : undefined;

  return (
    <div className="space-y-5">
      <div className="rounded-md border border-[var(--issm-line)] bg-[var(--issm-bg)] px-3 py-3 text-sm">
        <p className="font-medium text-[var(--issm-navy)]">How these rules combine</p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-[var(--issm-muted)]">
          <li>
            <span className="font-medium text-[var(--issm-navy)]">Across groups (AND):</span> a
            student must satisfy every group you restrict — for example Programme{" "}
            <em>and</em> Batch <em>and</em> Semester.
          </li>
          <li>
            <span className="font-medium text-[var(--issm-navy)]">Inside a group (OR):</span>{" "}
            checking multiple items in the same list means any one of those values is enough.
          </li>
          <li>
            <span className="font-medium text-[var(--issm-navy)]">Empty group:</span> leave all
            unchecked to leave that dimension unrestricted.
          </li>
        </ul>
        <p className="mt-3 text-xs text-[var(--issm-muted)]">
          CGPA, backlogs, marks, and attendance criteria are not available from canonical Academic
          data and cannot be set here.
        </p>
      </div>

      <div className="space-y-3">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
          Programme structure
        </h4>
        <div className="grid gap-4 lg:grid-cols-2">
          <Checklist
            name="programmeIds"
            label="Programmes"
            options={options.programmes}
            selected={selected.programmeIds}
            disabled={readOnly}
            error={errors?.programmes ?? errors?.programmeIds}
          />
          <Checklist
            name="specializationIds"
            label="Specializations"
            options={options.specializations}
            selected={selected.specializationIds}
            disabled={readOnly}
            error={errors?.specializations ?? errors?.specializationIds}
          />
        </div>
      </div>

      <div className="space-y-3">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
          Cohort timing
        </h4>
        <div className="grid gap-4 lg:grid-cols-2">
          <Checklist
            name="batchIds"
            label="Batches"
            options={options.batches}
            selected={selected.batchIds}
            disabled={readOnly}
            error={errors?.batches ?? errors?.batchIds}
          />
          <Checklist
            name="semesterIds"
            label="Semesters"
            options={options.semesters}
            selected={selected.semesterIds}
            disabled={readOnly}
            error={errors?.semesters ?? errors?.semesterIds}
          />
        </div>
      </div>

      <div className="space-y-3">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
          Section assignment
        </h4>
        <div className="grid gap-4 lg:grid-cols-2">
          <Checklist
            name="sectionIds"
            label="Sections"
            options={options.sections}
            selected={selected.sectionIds}
            disabled={readOnly}
            error={errors?.sections ?? errors?.sectionIds}
          />
        </div>
      </div>
    </div>
  );
}
