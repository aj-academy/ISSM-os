import type { ReactNode } from "react";
import { Input } from "@/components/ui/input";
import {
  AcademicsFormField,
  academicsControlClassName,
} from "@/components/academics/desk/academics-form-field";
import { cn } from "@/lib/utils";

/**
 * Academics form fields — Admissions label/control chrome via AcademicsFormField.
 */
export function Field({
  label,
  name,
  error,
  required,
  children,
}: {
  label: string;
  name: string;
  error?: string;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <AcademicsFormField id={name} label={label} error={error} required={required}>
      {children}
    </AcademicsFormField>
  );
}

export function SelectField({
  name,
  label,
  error,
  options,
  defaultValue,
  allowEmpty = true,
  emptyLabel = "Select…",
  onChange,
  required,
}: {
  name: string;
  label: string;
  error?: string;
  options: Array<{ id: string; label: string }>;
  defaultValue?: string;
  allowEmpty?: boolean;
  emptyLabel?: string;
  onChange?: (value: string) => void;
  required?: boolean;
}) {
  return (
    <Field label={label} name={name} error={error} required={required}>
      <select
        id={name}
        name={name}
        required={required}
        defaultValue={defaultValue ?? ""}
        onChange={onChange ? (event) => onChange(event.target.value) : undefined}
        className={cn(academicsControlClassName)}
      >
        {allowEmpty ? <option value="">{emptyLabel}</option> : null}
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function TextField({
  name,
  label,
  error,
  defaultValue,
  value,
  onChange,
  type = "text",
  required,
  maxLength,
  readOnly,
  autoComplete,
}: {
  name: string;
  label: string;
  error?: string;
  defaultValue?: string;
  value?: string;
  onChange?: (value: string) => void;
  type?: string;
  required?: boolean;
  maxLength?: number;
  readOnly?: boolean;
  autoComplete?: string;
}) {
  return (
    <Field label={label} name={name} error={error} required={required}>
      <Input
        id={name}
        name={name}
        type={type}
        required={required}
        maxLength={maxLength}
        readOnly={readOnly}
        autoComplete={autoComplete}
        className={cn(
          "h-[var(--issm-adm-control-h,2.5rem)] rounded-[var(--issm-radius-control,2px)] shadow-none",
        )}
        {...(value !== undefined
          ? {
              value,
              onChange: onChange ? (event) => onChange(event.target.value) : undefined,
            }
          : { defaultValue })}
      />
    </Field>
  );
}
