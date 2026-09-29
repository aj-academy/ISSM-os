/**
 * Communications automation policy helpers.
 * Re-exports domain-event policy symbols used by the automation layer and
 * exposes template rendering with a strict variable allowlist.
 */

export {
  ADMISSION_COMMUNICATION_CHANNELS,
  ADMISSION_COMMUNICATION_JOB_STATUSES,
  ADMISSION_COMMUNICATION_MAX_ATTEMPTS,
  ADMISSION_COMMUNICATION_RECIPIENT_TYPES,
  ADMISSION_COMMUNICATION_STALE_SECONDS,
  ADMISSION_DOMAIN_EVENT_TYPES,
  ADMISSION_IMPORT_STALE_MINUTES,
  ADMISSION_TEMPLATE_VARIABLE_ALLOWLIST,
  communicationJobIdempotencyKey,
  communicationRetryDelaySeconds,
  isPermanentCommunicationFailure,
  isRetryableCommunicationFailure,
  renderTemplate,
  safeCommunicationErrorMessage,
  type AdmissionCommunicationChannel,
  type AdmissionCommunicationJobStatus,
  type AdmissionCommunicationRecipientType,
  type AdmissionDomainEventType,
  type AdmissionTemplateVariable,
} from "@/lib/admissions/domain-event-policy";
