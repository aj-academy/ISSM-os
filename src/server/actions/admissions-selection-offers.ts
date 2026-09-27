"use server";

import { revalidatePath } from "next/cache";
import { admissionsFormPayload } from "@/lib/admissions/form-payload";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  acceptOffer,
  createOffer,
  declineOffer,
  issueOffer,
  reissueOffer,
  updateDraftOffer,
  withdrawOffer,
} from "@/server/services/admissions/offers";
import { makeSelectionDecision } from "@/server/services/admissions/selection";

export type AdmissionsSelectionOfferActionResult =
  | { ok: true; message: string; id?: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

function formObject(formData: FormData) {
  return admissionsFormPayload(formData);
}

async function run(
  label: string,
  work: () => Promise<{ id?: string } | unknown>,
  paths: string[] = [],
): Promise<AdmissionsSelectionOfferActionResult> {
  try {
    const result = await work();
    for (const path of paths) revalidatePath(path);
    const id =
      result && typeof result === "object" && "id" in result && typeof result.id === "string"
        ? result.id
        : undefined;
    return { ok: true, message: label, id };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions selection/offer action failed", { label });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

function appPath(formData: FormData) {
  const applicationId = String(formData.get("applicationId") ?? "");
  return applicationId ? [`/admissions/applications/${applicationId}`] : [];
}

function offerPaths(formData: FormData) {
  const paths = ["/admissions/offers", ...appPath(formData)];
  const offerId = String(formData.get("id") ?? formData.get("offerId") ?? "");
  if (offerId) {
    paths.push(`/admissions/offers/${offerId}`);
    paths.push(`/admissions/offers/${offerId}/letter`);
  }
  return paths;
}

export async function makeSelectionDecisionAction(formData: FormData) {
  return run(
    "Selection decision recorded.",
    () =>
      makeSelectionDecision(formObject(formData), String(formData.get("institutionId") ?? "")),
    appPath(formData),
  );
}

export async function createOfferAction(formData: FormData) {
  return run(
    "Offer draft created.",
    () => createOffer(formObject(formData), String(formData.get("institutionId") ?? "")),
    offerPaths(formData),
  );
}

export async function updateDraftOfferAction(formData: FormData) {
  return run(
    "Offer draft updated.",
    () => updateDraftOffer(formObject(formData), String(formData.get("institutionId") ?? "")),
    offerPaths(formData),
  );
}

export async function issueOfferAction(formData: FormData) {
  return run(
    "Offer issued.",
    () => issueOffer(formObject(formData), String(formData.get("institutionId") ?? "")),
    offerPaths(formData),
  );
}

export async function acceptOfferAction(formData: FormData) {
  return run(
    "Offer accepted.",
    () => acceptOffer(formObject(formData), String(formData.get("institutionId") ?? "")),
    offerPaths(formData),
  );
}

export async function declineOfferAction(formData: FormData) {
  return run(
    "Offer declined.",
    () => declineOffer(formObject(formData), String(formData.get("institutionId") ?? "")),
    offerPaths(formData),
  );
}

export async function withdrawOfferAction(formData: FormData) {
  return run(
    "Offer withdrawn.",
    () => withdrawOffer(formObject(formData), String(formData.get("institutionId") ?? "")),
    offerPaths(formData),
  );
}

export async function reissueOfferAction(formData: FormData) {
  return run(
    "Offer reissued as new draft.",
    () => reissueOffer(formObject(formData), String(formData.get("institutionId") ?? "")),
    offerPaths(formData),
  );
}
