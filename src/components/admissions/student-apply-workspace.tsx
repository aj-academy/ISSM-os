"use client";

import { useState, useTransition } from "react";
import { useFormElementDirty } from "@/components/drafts/use-form-element-dirty";
import { Button } from "@/components/ui/button";
import {
  saveStudentApplyDraftAction,
  startStudentApplyAction,
  submitStudentApplyAction,
  type StudentApplyActionResult,
} from "@/server/actions/admissions-student-apply";
import { admissionsControlClassName } from "@/components/admissions/ui";

type Props = {
  token: string;
  invitationEmail: string | null;
  offeringId: string | null;
  initialSession: {
    applicationId: string;
    applicationNumber: string;
    status: string;
    readOnly: boolean;
  } | null;
};

export function StudentApplyWorkspace({
  token,
  invitationEmail,
  offeringId,
  initialSession,
}: Props) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<StudentApplyActionResult | null>(null);
  const [session, setSession] = useState(initialSession);
  const submitted = session?.status === "SUBMITTED" || Boolean(session?.readOnly);
  const dirtyForm = useFormElementDirty(!submitted);

  function run(action: (fd: FormData) => Promise<StudentApplyActionResult>, form: HTMLFormElement) {
    const fd = new FormData(form);
    fd.set("token", token);
    if (session?.applicationId) fd.set("applicationId", session.applicationId);
    if (offeringId) fd.set("offeringId", offeringId);
    startTransition(async () => {
      const next = await action(fd);
      setResult(next);
      if (next.ok) dirtyForm.clearDirty();
      if (next.ok && next.applicationId && next.applicationNumber) {
        setSession({
          applicationId: next.applicationId,
          applicationNumber: next.applicationNumber,
          status: next.status ?? "DRAFT",
          readOnly: next.status === "SUBMITTED",
        });
      }
    });
  }

  if (submitted && session) {
    return (
      <div className="rounded-lg border p-6">
        <h2 className="text-lg font-medium">Application submitted successfully</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Reference: <span className="font-medium text-foreground">{session.applicationNumber}</span>
        </p>
        <p className="mt-1 text-sm text-muted-foreground">Current status: Submitted</p>
      </div>
    );
  }

  return (
    <form
      className="space-y-5 rounded-lg border p-6"
      {...dirtyForm.formProps}
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        if (!session) run(startStudentApplyAction, form);
        else run(saveStudentApplyDraftAction, form);
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="space-y-1 text-sm">
          <span>First name</span>
          <input name="firstName" required className={admissionsControlClassName} />
        </label>
        <label className="space-y-1 text-sm">
          <span>Last name</span>
          <input name="lastName" required className={admissionsControlClassName} />
        </label>
        <label className="space-y-1 text-sm sm:col-span-2">
          <span>Email</span>
          <input
            name="email"
            type="email"
            required={Boolean(invitationEmail)}
            defaultValue={invitationEmail ?? ""}
            className={admissionsControlClassName}
          />
        </label>
        <label className="space-y-1 text-sm">
          <span>Mobile</span>
          <input name="mobile" required className={admissionsControlClassName} />
        </label>
        <label className="space-y-1 text-sm">
          <span>Date of birth</span>
          <input name="dateOfBirth" type="date" className={admissionsControlClassName} />
        </label>
      </div>

      {result && !result.ok ? (
        <p className="text-sm text-destructive" role="alert">
          {result.message}
        </p>
      ) : null}
      {result?.ok ? (
        <p className="text-sm text-muted-foreground" role="status">
          {result.message}
          {result.applicationNumber ? ` · ${result.applicationNumber}` : ""}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="h-11 min-[1025px]:h-10" disabled={pending}>
          {pending ? "Saving…" : session ? "Save draft" : "Start application"}
        </Button>
        {session ? (
          <Button
            type="button"
            variant="secondary"
            className="h-11 min-[1025px]:h-10"
            disabled={pending}
            onClick={(event) => {
              const form = (event.currentTarget as HTMLButtonElement).form;
              if (!form) return;
              run(submitStudentApplyAction, form);
            }}
          >
            Submit application
          </Button>
        ) : null}
      </div>
    </form>
  );
}
