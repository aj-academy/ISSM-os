/**
 * Decides whether a live email or WhatsApp send may leave ISSM.
 * An explicit TEST class always blocks.
 * A missing data_class column stays deliverable so current real mail is not stopped
 * before the prepared migration exists.
 * A missing creator is not treated as REAL. Only the system automation allowlist
 * may send in that case, and only when no TEST class is known.
 */

const REAL_AUTOMATION_TRIGGERS = new Set(["AUTOMATION", "REMINDER"]);

export type StoredClassRead = {
  /** False when the data_class column is not available yet. */
  readable: boolean;
  dataClass: string | null;
};

export type LiveDeliveryDecision = {
  deliver: boolean;
  code: "OK" | "TEST_SCOPE" | "AMBIGUOUS_SCOPE";
};

function isTest(value: string | null | undefined) {
  return String(value ?? "").trim().toUpperCase() === "TEST";
}

function isReal(value: string | null | undefined) {
  return String(value ?? "").trim().toUpperCase() === "REAL";
}

export function liveDeliveryDecision(input: {
  creator: ({ present: true } & StoredClassRead) | null;
  recipient: StoredClassRead | null;
  /** Explicit class stored on the message or owning record. Null is unknown, not REAL. */
  recordClass?: string | null;
  triggerSource?: string | null;
}): LiveDeliveryDecision {
  if (isTest(input.recordClass)) return { deliver: false, code: "TEST_SCOPE" };
  if (input.creator?.readable && isTest(input.creator.dataClass)) {
    return { deliver: false, code: "TEST_SCOPE" };
  }
  if (input.recipient?.readable && isTest(input.recipient.dataClass)) {
    return { deliver: false, code: "TEST_SCOPE" };
  }
  if (input.recipient?.readable && isReal(input.recipient.dataClass)) {
    return { deliver: true, code: "OK" };
  }
  if (input.recipient?.readable) return { deliver: false, code: "AMBIGUOUS_SCOPE" };
  if (input.creator?.readable && isReal(input.creator.dataClass)) {
    return { deliver: true, code: "OK" };
  }
  if (input.creator?.readable) return { deliver: false, code: "AMBIGUOUS_SCOPE" };
  // Column not deployed yet. Current real mail keeps its existing path.
  if (input.recipient && !input.recipient.readable) return { deliver: true, code: "OK" };
  if (input.creator && !input.creator.readable) return { deliver: true, code: "OK" };
  if (!input.creator && !REAL_AUTOMATION_TRIGGERS.has(String(input.triggerSource ?? "").toUpperCase())) {
    return { deliver: false, code: "AMBIGUOUS_SCOPE" };
  }
  return { deliver: true, code: "OK" };
}
