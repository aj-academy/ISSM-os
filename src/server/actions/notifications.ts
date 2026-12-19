"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { markAllOwnNotificationsRead, markOwnNotificationRead } from "@/server/services/notifications/inbox";
import { retryFailedDelivery } from "@/server/services/notifications/delivery-queue";
import { updateEmailEventPolicy } from "@/server/services/notifications/policy-admin";
import type { ActiveEmailEventKey } from "@/types/notifications";

const INBOX_PATHS = [
  "/academics/student/notifications",
  "/academics/faculty/notifications",
  "/academics/coordinator/notifications",
  "/academics/admin/notifications",
  "/student/notifications",
  "/faculty/notifications",
  "/coordinator/notifications",
];

async function run(label: string, work: () => Promise<unknown>): Promise<void> {
  try {
    await work();
    for (const path of INBOX_PATHS) revalidatePath(path);
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Notification action failed", { label });
    }
    throw error;
  }
}

export async function markNotificationReadAction(formData: FormData) {
  await run("Marked as read.", () => markOwnNotificationRead(String(formData.get("id") ?? "")));
}

export async function markAllNotificationsReadAction() {
  await run("All notifications marked as read.", () => markAllOwnNotificationsRead());
}

export async function retryEmailDeliveryAction(formData: FormData) {
  await run("Retry queued.", async () => {
    await retryFailedDelivery(String(formData.get("id") ?? ""));
    revalidatePath("/academics/admin/delivery");
  });
}

export async function updateEmailPolicyAction(formData: FormData) {
  await run("Email policy saved.", async () => {
    const next: Partial<Record<ActiveEmailEventKey, boolean>> = {};
    for (const key of ["TIMETABLE_CREATED", "TIMETABLE_UPDATED", "TIMETABLE_CANCELLED", "TIMETABLE_RESCHEDULED"] as const) {
      next[key] = formData.get(key) === "on";
    }
    await updateEmailEventPolicy(next);
    revalidatePath("/academics/admin/email");
  });
}
