import "server-only";

import {
  ADMISSION_DOMAIN_EVENT_MAX_ATTEMPTS,
  ADMISSION_DOMAIN_EVENT_STALE_SECONDS,
  safeDomainEventErrorMessage,
  type AdmissionDomainEventAggregateType,
  type AdmissionDomainEventErrorCategory,
  type AdmissionDomainEventStatus,
  type AdmissionDomainEventType,
} from "@/lib/admissions/domain-event-policy";
import { createServiceRoleClient } from "@/server/db/service-role-client";

/**
 * Service-role access to the Admissions domain event outbox. Consumers
 * (communications automation) claim a batch, then complete or fail each event
 * with the claim token; a stale or foreign token never changes the row.
 */
export type AdmissionDomainEvent = {
  id: string;
  institution_id: string;
  scope_id?: string | null;
  event_type: AdmissionDomainEventType;
  aggregate_type: AdmissionDomainEventAggregateType;
  aggregate_id: string;
  event_key: string;
  payload: Record<string, unknown>;
  status: AdmissionDomainEventStatus;
  attempt_count: number;
  last_attempt_at: string | null;
  next_attempt_at: string | null;
  claim_token: string | null;
  last_error_category: AdmissionDomainEventErrorCategory | null;
  last_error_message: string | null;
  occurred_at: string;
};

type RpcClient = {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { code?: string } | null }>;
};

export function createAdmissionDomainEventOutbox(client: RpcClient = createServiceRoleClient()) {
  return {
    async claim(options: { limit?: number; eventTypes?: AdmissionDomainEventType[] } = {}) {
      const { data, error } = await client.rpc("admissions_claim_domain_events", {
        p_limit: options.limit ?? 25,
        p_event_types: options.eventTypes && options.eventTypes.length > 0 ? options.eventTypes : null,
        p_max_attempts: ADMISSION_DOMAIN_EVENT_MAX_ATTEMPTS,
        p_stale_seconds: ADMISSION_DOMAIN_EVENT_STALE_SECONDS,
      });
      if (error) throw new Error(`DOMAIN_EVENT_CLAIM_FAILED:${error.code ?? "UNKNOWN"}`);
      return (Array.isArray(data) ? data : []) as AdmissionDomainEvent[];
    },

    async complete(event: Pick<AdmissionDomainEvent, "id" | "claim_token">, options: { skipped?: boolean } = {}) {
      if (!event.claim_token) return false;
      const { data, error } = await client.rpc("admissions_complete_domain_event", {
        p_event_id: event.id,
        p_claim_token: event.claim_token,
        p_skipped: options.skipped === true,
      });
      if (error) throw new Error(`DOMAIN_EVENT_COMPLETE_FAILED:${error.code ?? "UNKNOWN"}`);
      return data === true;
    },

    async fail(
      event: Pick<AdmissionDomainEvent, "id" | "claim_token">,
      failure: { retryable: boolean; category: AdmissionDomainEventErrorCategory; message: string },
    ) {
      if (!event.claim_token) return false;
      const { data, error } = await client.rpc("admissions_fail_domain_event", {
        p_event_id: event.id,
        p_claim_token: event.claim_token,
        p_retryable: failure.retryable,
        p_error_category: failure.category,
        p_error_message: safeDomainEventErrorMessage(failure.message),
        p_max_attempts: ADMISSION_DOMAIN_EVENT_MAX_ATTEMPTS,
      });
      if (error) throw new Error(`DOMAIN_EVENT_FAIL_FAILED:${error.code ?? "UNKNOWN"}`);
      return data === true;
    },
  };
}
