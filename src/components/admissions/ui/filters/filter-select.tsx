"use client";

import { AdmissionsField, admissionsControlClassName } from "@/components/admissions/ui/field";
import { cn } from "@/lib/utils";

export type AdmissionsFilterOption = {
  value: string;
  label: string;
  disabled?: boolean;
};

export function AdmissionsFilterSelect({
  id,
  label,
  value,
  onChange,
  options,
  placeholder = "All",
  includeEmptyOption = true,
  emptyValue = "",
  required,
  help,
  error,
  className,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: AdmissionsFilterOption[];
  placeholder?: string;
  includeEmptyOption?: boolean;
  emptyValue?: string;
  required?: boolean;
  help?: string;
  error?: string;
  className?: string;
}) {
  return (
    <AdmissionsField id={id} label={label} required={required} help={help} error={error} className={className}>
      <select
        id={id}
        className={cn(admissionsControlClassName)}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {includeEmptyOption ? <option value={emptyValue}>{placeholder}</option> : null}
        {options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>
    </AdmissionsField>
  );
}
