export const EMAIL_DELIVERY_STATE_MEANING = {
  QUEUED: "Waiting locally. No provider request yet.",
  PROCESSING: "Claimed by a worker. Send in progress.",
  PROVIDER_ACCEPTED: "Provider accepted the API request. Not inbox delivery.",
  DELIVERED: "Provider webhook confirmed delivery.",
  FAILED: "Local or provider failure. May be retryable.",
  BOUNCED: "Provider reported a hard bounce. Do not retry automatically.",
  SKIPPED: "Not sent because the account was inactive or suspended at send time.",
} as const;

/**
 * SMTP transports have no delivery/bounce webhook in ISSM.
 * A successful SMTP send may only be recorded as PROVIDER_ACCEPTED.
 */
export function deliveryWebhookSupportedForProvider(kind: "resend" | "smtp" | string): boolean {
  return kind === "resend";
}

export function mapResendWebhookStatus(input: {
  type: string;
  bounceType?: string | null;
}) {
  const type = input.type.toLowerCase();
  if (type === "email.delivered" || type.endsWith(".delivered")) {
    return "DELIVERED" as const;
  }
  if (type === "email.bounced" || type.endsWith(".bounced")) {
    const bounce = (input.bounceType ?? "").toLowerCase();
    if (bounce === "soft" || bounce === "transient") {
      return null;
    }
    return "BOUNCED" as const;
  }
  if (type === "email.sent" || type.endsWith(".sent")) {
    return "PROVIDER_ACCEPTED" as const;
  }
  return null;
}

export function canApplyWebhookStatus(current: string, next: "DELIVERED" | "BOUNCED" | "PROVIDER_ACCEPTED") {
  if (current === "DELIVERED" || current === "BOUNCED" || current === "SKIPPED") {
    return false;
  }
  if (next === "PROVIDER_ACCEPTED") {
    return current === "PROCESSING" || current === "QUEUED" || current === "PROVIDER_ACCEPTED";
  }
  if (next === "DELIVERED") {
    return current === "PROVIDER_ACCEPTED" || current === "PROCESSING" || current === "QUEUED";
  }
  if (next === "BOUNCED") {
    return current === "PROVIDER_ACCEPTED" || current === "PROCESSING" || current === "QUEUED" || current === "FAILED";
  }
  return false;
}

export function providerAcceptedIsNotDelivered(status: string) {
  return status === "PROVIDER_ACCEPTED";
}
