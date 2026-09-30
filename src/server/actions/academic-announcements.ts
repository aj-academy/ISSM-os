"use server";

import { revalidatePath } from "next/cache";
import { getAcademicAnnouncementsService } from "@/server/services/academic-announcements/service";
import {
  ADMIN_ANNOUNCEMENTS_PATH,
  COORDINATOR_ANNOUNCEMENTS_PATH,
  FACULTY_ANNOUNCEMENTS_PATH,
  STUDENT_ANNOUNCEMENTS_PATH,
} from "@/lib/academic/announcements-ui";
import type {
  AcademicAnnouncementAccessRole,
  AcademicAnnouncementCreateInput,
} from "@/types/academic-announcements";

function revalidateAnnouncements() {
  for (const path of [
    ADMIN_ANNOUNCEMENTS_PATH,
    COORDINATOR_ANNOUNCEMENTS_PATH,
    FACULTY_ANNOUNCEMENTS_PATH,
    STUDENT_ANNOUNCEMENTS_PATH,
    "/coordinator/announcements",
    "/faculty/announcements",
    "/student/announcements",
  ]) {
    revalidatePath(path);
  }
}

function roleFromForm(value: FormDataEntryValue | null): AcademicAnnouncementAccessRole {
  const raw = String(value || "ACADEMIC_ADMIN");
  if (
    raw === "ACADEMIC_ADMIN" ||
    raw === "FACULTY_COORDINATOR" ||
    raw === "FACULTY" ||
    raw === "STUDENT"
  ) {
    return raw;
  }
  return "ACADEMIC_ADMIN";
}

function inputFromForm(formData: FormData): AcademicAnnouncementCreateInput {
  return {
    title: String(formData.get("title") || ""),
    body: String(formData.get("body") || ""),
    audience: String(formData.get("audience") || "") as AcademicAnnouncementCreateInput["audience"],
    audienceScopeId: String(formData.get("audienceScopeId") || "") || null,
    expiresAt: String(formData.get("expiresAt") || "") || null,
  };
}

export async function createAcademicAnnouncementDraftAction(formData: FormData) {
  const role = roleFromForm(formData.get("role"));
  const service = getAcademicAnnouncementsService();
  const result = await service.createDraft(role, inputFromForm(formData));
  if (!result.ok) return { ok: false as const, message: result.message };
  revalidateAnnouncements();
  return { ok: true as const, id: result.data.id };
}

export async function publishAcademicAnnouncementAction(formData: FormData) {
  const role = roleFromForm(formData.get("role"));
  const id = String(formData.get("announcementId") || "");
  const service = getAcademicAnnouncementsService();
  const result = await service.publish(role, id);
  if (!result.ok) return { ok: false as const, message: result.message };
  revalidateAnnouncements();
  return { ok: true as const };
}

export async function archiveAcademicAnnouncementAction(formData: FormData) {
  const role = roleFromForm(formData.get("role"));
  const id = String(formData.get("announcementId") || "");
  const service = getAcademicAnnouncementsService();
  const result = await service.archive(role, id);
  if (!result.ok) return { ok: false as const, message: result.message };
  revalidateAnnouncements();
  return { ok: true as const };
}
