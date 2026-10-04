"use server";

import { headers } from "next/headers";
import { toSafeClientError } from "@/lib/errors/app-error";
import { submitPublicForm } from "@/server/services/admissions/application-forms";

export type PublicFormActionResult =
  | {
      ok: true;
      message: string;
      submissionId?: string;
      applicationId?: string | null;
      applicationNumber?: string | null;
    }
  | { ok: false; message: string };

export async function submitPublicAdmissionFormAction(
  formData: FormData,
): Promise<PublicFormActionResult> {
  try {
    const slug = String(formData.get("slug") ?? "").trim();
    const answers: Record<string, unknown> = {};
    for (const [key, value] of formData.entries()) {
      if (!key.startsWith("answer__")) continue;
      const questionKey = key.slice("answer__".length);
      const existing = answers[questionKey];
      if (existing === undefined) {
        answers[questionKey] = value;
      } else if (Array.isArray(existing)) {
        existing.push(value);
      } else {
        answers[questionKey] = [existing, value];
      }
    }

    const requestHeaders = await headers();
    const clientIp =
      requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      requestHeaders.get("x-real-ip") ||
      null;

    const result = await submitPublicForm({ slug, answers, clientIp });
    return {
      ok: true,
      message: "Submitted.",
      submissionId: result.submissionId,
      applicationId: result.applicationId,
      applicationNumber: result.applicationNumber,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message };
  }
}
