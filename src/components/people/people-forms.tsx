import { Button } from "@/components/ui/button";
import { TextField } from "@/components/academic/fields";
import { Field } from "@/components/academic/fields";
import { FACULTY_STATUSES, STUDENT_STATUS_LABELS, STUDENT_STATUSES } from "@/types/people";
import type { PeopleActionResult } from "@/server/actions/students";

export function StudentForm({
  defaults,
  result,
  pending,
}: {
  defaults?: Record<string, string>;
  result: PeopleActionResult | null;
  pending: boolean;
}) {
  return (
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
          className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
        >
          {STUDENT_STATUSES.map((status) => (
            <option key={status} value={status}>
              {STUDENT_STATUS_LABELS[status]}
            </option>
          ))}
        </select>
      </Field>
      <div className="sm:col-span-2 rounded-md border border-dashed border-border p-3 text-sm text-muted-foreground">
        Academic mapping will be assigned in the Academic Enrolment phase.
      </div>
      {result ? (
        <p className={`sm:col-span-2 text-sm ${result.ok ? "text-foreground" : "text-destructive"}`}>
          {result.message}
        </p>
      ) : null}
      <div className="sm:col-span-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving..." : "Save student"}
        </Button>
      </div>
    </div>
  );
}

export function FacultyForm({
  defaults,
  result,
  pending,
}: {
  defaults?: Record<string, string>;
  result: PeopleActionResult | null;
  pending: boolean;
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
          className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
        >
          {FACULTY_STATUSES.map((status) => (
            <option key={status} value={status}>
              {status === "ACTIVE" ? "Active" : "Inactive"}
            </option>
          ))}
        </select>
      </Field>
      <div className="sm:col-span-2 rounded-md border border-dashed border-border p-3 text-sm text-muted-foreground">
        Class mapping not assigned yet.
      </div>
      {result ? (
        <p className={`sm:col-span-2 text-sm ${result.ok ? "text-foreground" : "text-destructive"}`}>
          {result.message}
        </p>
      ) : null}
      <div className="sm:col-span-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving..." : "Save faculty"}
        </Button>
      </div>
    </div>
  );
}
