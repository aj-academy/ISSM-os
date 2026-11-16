"use server";

import { revalidatePath } from "next/cache";
import {
  decideStudentLoginLink,
  proposeStudentLoginLink,
} from "@/server/services/student-management/login-links";

const PATH = "/super-admin/student-login-links";

export async function proposeStudentLoginLinkAction(formData: FormData) {
  const result = await proposeStudentLoginLink({
    canonicalUserId: String(formData.get("canonicalUserId") ?? ""),
    legacyUserId: String(formData.get("legacyUserId") ?? ""),
  });
  if (result.ok) revalidatePath(PATH);
  return result;
}

export async function decideStudentLoginLinkAction(formData: FormData) {
  const decision = formData.get("decision") === "confirm" ? "confirm" : "reject";
  const result = await decideStudentLoginLink({
    proposalId: String(formData.get("proposalId") ?? ""),
    decision,
  });
  if (result.ok) revalidatePath(PATH);
  return result;
}
