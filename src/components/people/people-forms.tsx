import { Button } from "@/components/ui/button";
import { TextField } from "@/components/academic/fields";
import { Field } from "@/components/academic/fields";
import { FACULTY_STATUSES, STUDENT_STATUS_LABELS, STUDENT_STATUSES } from "@/types/people";
import type { PeopleActionResult } from "@/server/actions/students";

export function StudentForm({
  defaults,
  result,
  pending,
  hideSubmit = false,
}: {
  defaults?: Record<string, string>;
  result: PeopleActionResult | null;
  pending: boolean;
  hideSubmit?: boolean;
}) {
  return (
    <div className="space-y-4">
      <div>
        <p className="text-[13px] font-medium text-[var(--issm-ink)]">1. Basic information</p>
        <p className="text-[12px] text-[var(--issm-muted)]">Identity details for the student record.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          name="registerNumber"
          label="Register / roll number"
          defaultValue={defaults?.registerNumber}
          error={result && !result.ok ? result.fieldErrors?.registerNumber : undefined}
        />
        <TextField
          name="fullName"
          label="Student name"
          defaultValue={defaults?.fullName}
          error={result && !result.ok ? result.fieldErrors?.fullName : undefined}
        />
        <TextField
          name="officialEmail"
          label="Official email"
          type="email"
          defaultValue={defaults?.officialEmail}
          error={result && !result.ok ? result.fieldErrors?.officialEmail : undefined}
        />
        <TextField
          name="mobile"
          label="Mobile (optional)"
          defaultValue={defaults?.mobile}
          error={result && !result.ok ? result.fieldErrors?.mobile : undefined}
        />
        <Field
          name="status"
          label="Status"
          error={result && !result.ok ? result.fieldErrors?.status : undefined}
        >
          <select
            id="status"
            name="status"
            defaultValue={defaults?.status ?? "ACTIVE"}
            className="flex h-[34px] w-full rounded-md border border-input bg-background px-3 text-[13px]"
          >
            {STUDENT_STATUSES.map((status) => (
              <option key={status} value={status}>
                {STUDENT_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="rounded-md border border-[var(--issm-line)] px-3 py-2">
        <p className="text-[13px] font-medium text-[var(--issm-ink)]">2. Academic information</p>
        <p className="text-[12px] text-[var(--issm-muted)]">
          After creating the student, assign programme, batch, semester and section from Academic
          details.
        </p>
      </div>
      <div className="rounded-md border border-[var(--issm-line)] px-3 py-2">
        <p className="text-[13px] font-medium text-[var(--issm-ink)]">3. Documents</p>
        <p className="text-[12px] text-[var(--issm-muted)]">
          After save, use Upload Documents to attach files through the existing academic document
          system.
        </p>
      </div>
      {result ? (
        <p className={`text-sm ${result.ok ? "text-foreground" : "text-destructive"}`}>
          {result.message}
        </p>
      ) : null}
      {!hideSubmit ? (
        <div>
          <Button type="submit" size="compact" disabled={pending}>
            {pending ? "Saving..." : "Save student"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function FacultyForm({
  defaults,
  result,
  pending,
  hideSubmit = false,
}: {
  defaults?: Record<string, string>;
  result: PeopleActionResult | null;
  pending: boolean;
  hideSubmit?: boolean;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <TextField
        name="employeeId"
        label="Employee ID"
        defaultValue={defaults?.employeeId}
        error={result && !result.ok ? result.fieldErrors?.employeeId : undefined}
      />
      <TextField
        name="fullName"
        label="Faculty name"
        defaultValue={defaults?.fullName}
        error={result && !result.ok ? result.fieldErrors?.fullName : undefined}
      />
      <TextField
        name="officialEmail"
        label="Official email"
        type="email"
        defaultValue={defaults?.officialEmail}
        error={result && !result.ok ? result.fieldErrors?.officialEmail : undefined}
      />
      <TextField
        name="phone"
        label="Phone (optional)"
        defaultValue={defaults?.phone}
        error={result && !result.ok ? result.fieldErrors?.phone : undefined}
      />
      <TextField
        name="department"
        label="Department (optional)"
        defaultValue={defaults?.department}
        error={result && !result.ok ? result.fieldErrors?.department : undefined}
      />
      <TextField
        name="designation"
        label="Designation (optional)"
        defaultValue={defaults?.designation}
        error={result && !result.ok ? result.fieldErrors?.designation : undefined}
      />
      <Field
        name="status"
        label="Status"
        error={result && !result.ok ? result.fieldErrors?.status : undefined}
      >
        <select
          id="status"
          name="status"
          defaultValue={defaults?.status ?? "ACTIVE"}
          className="flex h-[34px] w-full rounded-md border border-input bg-background px-3 text-[13px]"
        >
          {FACULTY_STATUSES.map((status) => (
            <option key={status} value={status}>
              {status === "ACTIVE" ? "Active" : "Inactive"}
            </option>
          ))}
        </select>
      </Field>
      {result ? (
        <p className={`sm:col-span-2 text-sm ${result.ok ? "text-foreground" : "text-destructive"}`}>
          {result.message}
        </p>
      ) : null}
      {!hideSubmit ? (
        <div className="sm:col-span-2">
          <Button type="submit" size="compact" disabled={pending}>
            {pending ? "Saving..." : "Save faculty"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
