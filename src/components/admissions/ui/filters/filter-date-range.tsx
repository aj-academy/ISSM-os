"use client";

import { AdmissionsField, admissionsControlClassName } from "@/components/admissions/ui/field";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export type AdmissionsFilterDateRangeValue = {
  preset: string;
  from: string;
  to: string;
};

export function AdmissionsFilterDateRange({
  id,
  label,
  value,
  onChange,
  presets,
  presetLabels,
  showCustomFields = true,
  help,
  error,
  className,
}: {
  id: string;
  label: string;
  value: AdmissionsFilterDateRangeValue;
  onChange: (next: AdmissionsFilterDateRangeValue) => void;
  presets: readonly string[];
  presetLabels: Record<string, string>;
  showCustomFields?: boolean;
  help?: string;
  error?: string;
  className?: string;
}) {
  const custom = value.preset === "CUSTOM";
  const rangeError =
    error ||
    (custom && value.from && value.to && value.from > value.to
      ? "End date must be on or after the start date."
      : undefined);

  return (
    <div className={cn("space-y-2", className)}>
      <AdmissionsField id={id} label={label} help={help} error={rangeError}>
        <select
          id={id}
          className={admissionsControlClassName}
          value={value.preset}
          onChange={(event) =>
            onChange({
              ...value,
              preset: event.target.value,
              from: event.target.value === "CUSTOM" ? value.from : "",
              to: event.target.value === "CUSTOM" ? value.to : "",
            })
          }
        >
          {presets.map((preset) => (
            <option key={preset} value={preset}>
              {presetLabels[preset] ?? preset}
            </option>
          ))}
        </select>
      </AdmissionsField>
      {showCustomFields && custom ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <AdmissionsField id={`${id}-from`} label="Start date">
            <Input
              id={`${id}-from`}
              type="date"
              value={value.from}
              onChange={(event) => onChange({ ...value, from: event.target.value })}
              className={admissionsControlClassName}
            />
          </AdmissionsField>
          <AdmissionsField id={`${id}-to`} label="End date">
            <Input
              id={`${id}-to`}
              type="date"
              value={value.to}
              onChange={(event) => onChange({ ...value, to: event.target.value })}
              className={admissionsControlClassName}
            />
          </AdmissionsField>
        </div>
      ) : null}
    </div>
  );
}
