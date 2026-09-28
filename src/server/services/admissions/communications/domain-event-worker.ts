import "server-only";

import { safeDomainEventErrorMessage } from "@/lib/admissions/domain-event-policy";
import { processDomainEvent } from "@/server/services/admissions/communications/automation-engine";
import { fireDueReminders } from "@/server/services/admissions/communications/reminders";
import { markStaleImportBatches } from "@/server/services/admissions/communications/import-recovery";
import { createAdmissionDomainEventOutbox } from "@/server/services/admissions/domain-events";

export type DomainEventWorkerSummary = {
  claimed: number;
  processed: number;
  failed: number;
  skipped: number;
  jobsCreated: number;
  remindersFired: number;
  staleImportsMarked: number;
};

/**
 * Claim domain events → enqueue communication jobs → complete/fail the event.
 * Does NOT wait for outbound delivery.
 */
export async function processDomainEventBatch(options: {
  limit?: number;
} = {}): Promise<DomainEventWorkerSummary> {
  const staleImportsMarked = await markStaleImportBatches();
  const remindersFired = await fireDueReminders({ limit: 50 });

  const outbox = createAdmissionDomainEventOutbox();
  const claimed = await outbox.claim({ limit: options.limit ?? 25 });
  let processed = 0;
  let failed = 0;
  let skipped = 0;
  let jobsCreated = 0;

  for (const event of claimed) {
    try {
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
    }
  }

  return {
    claimed: claimed.length,
    processed,
    failed,
    skipped,
    jobsCreated,
    remindersFired,
    staleImportsMarked,
  };
}
