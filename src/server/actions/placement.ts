"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  createPlacementCompany,
  setPlacementCompanyStatus,
  updatePlacementCompany,
} from "@/server/services/placement/companies";

export type PlacementCompanyActionResult =
  | { ok: true; message: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

function formObject(formData: FormData) {
  return Object.fromEntries(formData.entries());
}

async function run(label: string, work: () => Promise<unknown>): Promise<PlacementCompanyActionResult> {
  try {
    await work();
    revalidatePath("/academics/super-admin/placement/companies");
    return { ok: true, message: label };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Placement company action failed", { label });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function createPlacementCompanyAction(formData: FormData) {
  return run("Company created.", () =>
    createPlacementCompany(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function updatePlacementCompanyAction(formData: FormData) {
  return run("Company updated.", () =>
    updatePlacementCompany(String(formData.get("id")), formObject(formData)),
  );
}

export async function setPlacementCompanyStatusAction(formData: FormData) {
  return run("Company status updated.", () => setPlacementCompanyStatus(formObject(formData)));
}
