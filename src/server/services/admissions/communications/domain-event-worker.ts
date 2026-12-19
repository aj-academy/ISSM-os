import "server-only";

import { safeDomainEventErrorMessage } from "@/lib/admissions/domain-event-policy";
import { processDomainEvent } from "@/server/services/admissions/communications/automation-engine";
import { fireDueReminders, planReminders } from "@/server/services/admissions/communications/reminders";
import { markStaleImportBatches } from "@/server/services/admissions/communications/import-recovery";
import { createAdmissionDomainEventOutbox } from "@/server/services/admissions/domain-events";
import { processImportingBatches } from "@/server/services/admissions/lead-import-chunks";
import {
  dispatchNotificationsForAdmissionDomainEvent,
  getNotificationPipelineHealth,
  notifyAdmissionsOperationalFailure,
  processFollowupNotificationSweep,
  processRecentNotificationEvents,
  type NotificationPipelineHealth,
} from "@/server/services/notifications/admissions-events";
import { processPendingLeadDeletionNotifyIntents } from "@/server/services/notifications/lead-operational-notifications";
import { processPendingPushDeliveries } from "@/server/services/notifications/push-dispatcher";
import { processLeadDeletionJobs } from "@/server/services/admissions/lead-deletion-jobs";

export type DomainEventWorkerSummary = {
  claimed: number;
  processed: number;
  failed: number;
  skipped: number;
  jobsCreated: number;
  remindersPlanned: number;
  remindersCancelled: number;
  remindersFired: number;
  importChunksProcessed: number;
  staleImportsMarked: number;
  notificationHealth?: NotificationPipelineHealth;
};

/**
 * Claim domain events → enqueue communication jobs → complete/fail the event.
 * Does NOT wait for outbound delivery.
 */
export async function processDomainEventBatch(options: {
  limit?: number;
} = {}): Promise<DomainEventWorkerSummary> {
  const importChunksProcessed = await processImportingBatches();
  const staleImportsMarked = await markStaleImportBatches();
  const reminderPlan = await planReminders();
  const remindersFired = await fireDueReminders({ limit: 50 });
  await processFollowupNotificationSweep().catch(() => ({ dueNotified: 0, overdueNotified: 0 }));
  await processRecentNotificationEvents({ limit: 25, lookbackMinutes: 60 }).catch(() => null);
  await processLeadDeletionJobs({ limit: 3 }).catch(() => ({ processed: 0 }));
  await processPendingLeadDeletionNotifyIntents({ limit: 25 }).catch(() => ({ processed: 0 }));

  const outbox = createAdmissionDomainEventOutbox();
  const claimed = await outbox.claim({ limit: options.limit ?? 25 });
  let processed = 0;
  let failed = 0;
  let skipped = 0;
  let jobsCreated = 0;

  for (const event of claimed) {
    try {
      const notifResult = await dispatchNotificationsForAdmissionDomainEvent(event);
      if (
        notifResult?.reason === "EVENT_PERSIST_FAILED" ||
        notifResult?.reason === "NOTIFICATION_PERSIST_FAILED"
      ) {
        throw new Error(`NOTIFICATION_DISPATCH_FAILED:${notifResult.reason}`);
      }
      const result = await processDomainEvent(event);
      jobsCreated += result.jobsCreated;
      if (result.matchedRules === 0) {
        await outbox.complete(event, { skipped: true });
        skipped += 1;
      } else {
        await outbox.complete(event);
        processed += 1;
      }
    } catch (error) {
      failed += 1;
      await outbox.fail(event, {
        retryable: true,
        category: "INTERNAL_ERROR",
        message: safeDomainEventErrorMessage(
          error instanceof Error ? error.message : "Domain event worker error",
        ),
      });
      await notifyAdmissionsOperationalFailure({
        institutionId: event.institution_id,
        scopeId: event.scope_id ?? null,
        eventType: "SYSTEM_WORKFLOW_FAILURE",
        sourceEntityType: "ADMISSION_DOMAIN_EVENT",
        sourceEntityId: event.id,
        title: "Admissions workflow processing failed",
        bodyText: `Background workflow event (${event.event_type}) encountered an error and was queued for retry.`,
        ctaPath: "/admissions/automation/operations",
        targetType: "AUTOMATION",
        cooldownKey: `domain-event-fail:${event.event_type}`,
      }).catch(() => null);
    }
  }

  await processPendingPushDeliveries({ limit: 25 }).catch(() => null);
  const notificationHealth = await getNotificationPipelineHealth().catch(() => undefined);

  return {
    claimed: claimed.length,
    processed,
    failed,
    skipped,
    jobsCreated,
    remindersPlanned: reminderPlan.created,
    remindersCancelled: reminderPlan.cancelled,
    remindersFired,
    importChunksProcessed,
    staleImportsMarked,
    ...(notificationHealth ? { notificationHealth } : {}),
  };
}
