"use client";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import { useActionState, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsField,
  AdmissionsPageHeader,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
  admissionsControlClassName,
} from "@/components/admissions/ui";
import {
  createFormAction,
  type AdmissionsFormActionResult,
} from "@/server/actions/admissions-application-forms";
import type { AdmissionFormListItem } from "@/server/services/admissions/application-forms";

const BASE = "/admissions/applications/forms";

export function AdmissionsApplicationFormsWorkspace({
  forms,
  institutionId,
  canManage,
  configured,
  loadError,
}: {
  forms: AdmissionFormListItem[];
  institutionId: string;
  canManage: boolean;
  configured: boolean;
  loadError?: string;
}) {
  const router = useRouter();
  const [showCreate, setShowCreate] = useState(false);

  const [createResult, createAction, createPending] = useActionState(
    async (_prev: AdmissionsFormActionResult | null, formData: FormData) => {
      const result = await createFormAction(formData);
      if (result.ok && result.id) {
        router.push(`${BASE}/${result.id}`);
      }
      return result;
    },
    null,
  );
  useActionResultToast(createResult);

  return (
    <div className="space-y-4">
      <AdmissionsPageHeader
        title="Application forms"
        description="Public form builder for APPLICATION / ENQUIRY / CUSTOM intake. MET tests are managed separately."
        actions={
          canManage ? (
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm" variant="outline">
                <Link href="/admissions/applications">Back to Applications</Link>
              </Button>
              <Button
                type="button"
                size="sm"
                variant={showCreate ? "outline" : "default"}
                onClick={() => setShowCreate((v) => !v)}
              >
                {showCreate ? "Cancel" : "Create Form"}
              </Button>
            </div>
          ) : undefined
        }
      />

      {!configured ? (
        <AdmissionsErrorState
          title="Database is not configured"
          description="Connect Supabase before managing forms."
        />
      ) : null}
      {loadError ? (
        <AdmissionsErrorState title="Unable to load forms" description={loadError} />
      ) : null}

      {showCreate && canManage ? (
        <AdmissionsSectionCard title="Create form" description="Starts as DRAFT with an editable version.">
          <form data-issm-confirm="save" action={createAction} className="grid gap-3 md:grid-cols-2">
            <input type="hidden" name="institutionId" value={institutionId} />
            <AdmissionsField id="code" label="Code" required>
              <Input id="code" name="code" required placeholder="UG-APP-2026" />
            </AdmissionsField>
            <AdmissionsField id="title" label="Title" required>
              <Input id="title" name="title" required placeholder="Undergraduate application" />
            </AdmissionsField>
            <AdmissionsField id="formType" label="Form type" required>
              <select
                id="formType"
                name="formType"
                className={admissionsControlClassName}
                defaultValue="APPLICATION"
              >
                <option value="APPLICATION">APPLICATION</option>
                <option value="ENQUIRY">ENQUIRY</option>
                <option value="CUSTOM">CUSTOM</option>
              </select>
            </AdmissionsField>
            <AdmissionsField id="description" label="Description">
              <Input id="description" name="description" placeholder="Optional" />
            </AdmissionsField>
            {createResult && !createResult.ok ? (
              <p className="md:col-span-2 text-sm text-red-700" role="alert">
                {createResult.message}
              </p>
            ) : null}
            <div className="md:col-span-2">
              <Button type="submit" size="sm" disabled={createPending}>
                {createPending ? "Creating…" : "Create draft form"}
              </Button>
            </div>
          </form>
        </AdmissionsSectionCard>
      ) : null}

      <AdmissionsSectionCard title="Forms" description={`${forms.length} form${forms.length === 1 ? "" : "s"}`}>
        {forms.length === 0 ? (
          <AdmissionsEmptyState
            title="No forms yet"
            description="Create an APPLICATION form, publish it, and share the public link."
          />
        ) : (
          <AdmissionsDataTable stickyHeader>
            <thead>
              <tr>
                <th>Title</th>
                <th>Code</th>
                <th>Type</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {forms.map((form) => (
                <tr key={form.id}>
                  <td className="font-semibold">{form.title}</td>
                  <td className="font-mono text-[11px]">{form.code}</td>
                  <td className="text-[11px]">{form.form_type}</td>
                  <td>
                    <AdmissionsStatusBadge label={form.status} />
                  </td>
                  <td>
                    <Button asChild size="sm" variant="outline">
                      <Link href={`${BASE}/${form.id}`}>Open</Link>
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </AdmissionsDataTable>
        )}
      </AdmissionsSectionCard>
    </div>
  );
}
