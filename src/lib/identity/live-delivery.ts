/**
 * Decides whether a live email or WhatsApp send may leave ISSM.
 * TEST always blocks. Unknown scope blocks.
 * A missing creator is not REAL, including AUTOMATION and REMINDER jobs.
 * Those jobs send only when a trusted parent or another stored party is REAL.
 * A missing data_class column still allows ordinary mail that is not an
 * automation or reminder, so current real mail is not stopped before migration.
 */

export type StoredClassRead = {
  /** False when the scope column is not available yet. */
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

function isAutomation(triggerSource: string | null | undefined) {
  const trigger = String(triggerSource ?? "").trim().toUpperCase();
  return trigger === "AUTOMATION" || trigger === "REMINDER";
}

/**
 * One parent class from a lead and an application.
 * A missing id is omitted by the caller. A missing row or unverified kind
 * stays unknown. TEST on either parent wins.
 */
export function combineParentReads(
  reads: Array<StoredClassRead | null>,
): StoredClassRead | null {
  const present = reads.filter((read): read is StoredClassRead => read !== null);
  if (present.length === 0) return null;
  if (present.some((read) => read.readable && isTest(read.dataClass))) {
    return { readable: true, dataClass: "TEST" };
  }
  if (
    present.some(
      (read) =>
        read.readable &&
        read.dataClass !== null &&
        String(read.dataClass).trim() !== "" &&
        !isReal(read.dataClass),
    )
  ) {
    return { readable: true, dataClass: null };
  }
  if (present.some((read) => read.readable && isReal(read.dataClass))) {
    return { readable: true, dataClass: "REAL" };
  }
  if (present.some((read) => read.readable)) {
    return { readable: true, dataClass: null };
  }
  return { readable: false, dataClass: null };
}

export function liveDeliveryDecision(input: {
  creator: ({ present: true } & StoredClassRead) | null;
  recipient: StoredClassRead | null;
  /** Class stored on the message itself. Null is unknown, not REAL. */
  recordClass?: string | null;
  /** Class read from the trusted lead or application. Never a client field. */
  parent?: StoredClassRead | null;
  triggerSource?: string | null;
}): LiveDeliveryDecision {
  const reads = [input.creator, input.recipient, input.parent ?? null];
  const explicitRecordClass = String(input.recordClass ?? "")
    .trim()
    .toUpperCase();
  if (isTest(explicitRecordClass) || reads.some((read) => read?.readable && isTest(read.dataClass))) {
    return { deliver: false, code: "TEST_SCOPE" };
  }
  if (explicitRecordClass && !isReal(explicitRecordClass)) {
    return { deliver: false, code: "AMBIGUOUS_SCOPE" };
  }
  if (reads.some((read) => read?.readable && isReal(read.dataClass))) {
    return { deliver: true, code: "OK" };
  }
  if (reads.some((read) => read?.readable)) {
    return { deliver: false, code: "AMBIGUOUS_SCOPE" };
  }
  if (
    !isAutomation(input.triggerSource) &&
    ((input.recipient && !input.recipient.readable) || (input.creator && !input.creator.readable))
  ) {
    return { deliver: true, code: "OK" };
  }
  return { deliver: false, code: "AMBIGUOUS_SCOPE" };
}
