import "server-only";

import {
  collegeduniaLeadRateBucketKey,
  shikshaLeadRateBucketKey,
  websiteLeadRateBucketKey,
} from "@/lib/admissions/rate-limit-helpers";
import { createServiceRoleClient } from "@/server/db/service-role-client";

export {
  collegeduniaLeadRateBucketKey,
  shikshaLeadRateBucketKey,
  websiteLeadRateBucketKey,
};

const DEFAULT_LIMIT = 60;
const DEFAULT_WINDOW_SECONDS = 60;

/**
 * Multi-instance-safe rate limit via Postgres RPC.
 * Bucket keys should be opaque (e.g. hash of institution + coarse client hint).
 */
export async function consumeAdmissionApiRateLimit(input: {
  bucketKey: string;
  limit?: number;
  windowSeconds?: number;
}): Promise<boolean> {
  const supabase = createServiceRoleClient();
  const { data, error } = await supabase.rpc("admissions_consume_rate_limit", {
    p_bucket_key: input.bucketKey,
    p_limit: input.limit ?? DEFAULT_LIMIT,
    p_window_seconds: input.windowSeconds ?? DEFAULT_WINDOW_SECONDS,
  });
  if (error) {
    // Fail closed on rate-limit infrastructure errors to protect the API.
    return false;
  }
  return data === true;
}
