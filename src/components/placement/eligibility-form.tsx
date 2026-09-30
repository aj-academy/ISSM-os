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
      <div className="mt-2 space-y-2 rounded-md border border-[var(--issm-line)] bg-[var(--issm-bg)] p-3">
        {options.length === 0 ? (
          <p className="text-sm text-[var(--issm-muted)]">
            Active programme options could not be loaded. Ask an Academic Admin to confirm active
            programmes, then refresh this page.
          </p>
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
      <p className="text-sm text-[var(--issm-muted)]">
        A student must match every restricted group (AND). Inside one group, any checked value is enough.
        CGPA and backlogs are not available here.
      </p>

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
