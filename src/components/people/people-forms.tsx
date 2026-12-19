"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, TextField } from "@/components/academic/fields";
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
  // Controlled state preserves entered values across failed React 19 form submissions.
  const [registerNumber, setRegisterNumber] = useState(defaults?.registerNumber ?? "");
  const [fullName, setFullName] = useState(defaults?.fullName ?? "");
  const [officialEmail, setOfficialEmail] = useState(defaults?.officialEmail ?? "");
  const [mobile, setMobile] = useState(defaults?.mobile ?? "");
  const [statusValue, setStatusValue] = useState(defaults?.status ?? "ACTIVE");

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
          value={registerNumber}
          onChange={setRegisterNumber}
          required
          maxLength={40}
          readOnly={pending}
          error={result && !result.ok ? result.fieldErrors?.registerNumber : undefined}
        />
        <TextField
          name="fullName"
          label="Student name"
          value={fullName}
          onChange={setFullName}
          required
          maxLength={160}
          readOnly={pending}
          error={result && !result.ok ? result.fieldErrors?.fullName : undefined}
        />
        <TextField
          name="officialEmail"
          label="Official email"
          type="email"
          value={officialEmail}
          onChange={setOfficialEmail}
          required
          readOnly={pending}
          autoComplete="email"
          error={result && !result.ok ? result.fieldErrors?.officialEmail : undefined}
        />
        <TextField
          name="mobile"
          label="Mobile (optional)"
          value={mobile}
          onChange={setMobile}
          maxLength={20}
          readOnly={pending}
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
            value={statusValue}
            onChange={(event) => setStatusValue(event.target.value)}
            disabled={pending}
            className="flex h-[34px] w-full rounded-md border border-input bg-background px-3 text-[13px] disabled:opacity-60"
          >
            {STUDENT_STATUSES.map((status) => (
              <option key={status} value={status}>
                {STUDENT_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="rounded-md border border-[var(--issm-line)] bg-[#f8fafc] px-3 py-2">
        <p className="text-[12px] text-[var(--issm-muted)]">
          After creating the student profile, you can immediately assign their programme, batch,
          semester, section, and upload documents from Edit Student or Set Academic Placement.
        </p>
      </div>
      {result ? (
        <p
          role={result.ok ? "status" : "alert"}
          className={`text-sm ${result.ok ? "text-foreground" : "text-destructive"}`}
        >
          {result.message}
        </p>
      ) : null}
      {!hideSubmit ? (
        <div>
          <Button type="submit" size="compact" disabled={pending} loading={pending} loadingLabel="Saving...">
            Save student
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
          <Button type="submit" size="compact" disabled={pending} loading={pending} loadingLabel="Saving...">
            Save faculty
          </Button>
        </div>
      ) : null}
    </div>
  );
}
