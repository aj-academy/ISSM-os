import type { ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export function Field({
  label,
  name,
  error,
  children,
}: {
  label: string;
  name: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={name}>{label}</Label>
      {children}
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
    </div>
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
}: {
  name: string;
  label: string;
  error?: string;
  options: Array<{ id: string; label: string }>;
  defaultValue?: string;
  allowEmpty?: boolean;
  emptyLabel?: string;
  onChange?: (value: string) => void;
}) {
  return (
    <Field label={label} name={name} error={error}>
      <select
        id={name}
        name={name}
        defaultValue={defaultValue ?? ""}
        onChange={onChange ? (event) => onChange(event.target.value) : undefined}
        className={cn(
          "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        )}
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
    <Field label={label} name={name} error={error}>
      <Input
        id={name}
        name={name}
        type={type}
        required={required}
        maxLength={maxLength}
        readOnly={readOnly}
        autoComplete={autoComplete}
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
