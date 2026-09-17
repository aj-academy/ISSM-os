import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isServiceRoleConfigured } from "@/lib/env/server";
import { AppError } from "@/lib/errors/app-error";
import { DEFAULT_EMAIL_EVENT_POLICY, normalizeEmailEventPolicy } from "@/lib/notifications/policy";
import { writeAuditLog } from "@/server/audit/write-audit";
import { requireAcademicAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import type { ActiveEmailEventKey } from "@/types/notifications";

export async function getEmailEventPolicy() {
  if (!isPublicSupabaseConfigured()) {
    return DEFAULT_EMAIL_EVENT_POLICY;
  }
  await requireAcademicAdmin();
  const supabase = await createAuthenticatedServerClient();
  const { data } = await supabase.from("app_settings").select("value").eq("key", "email.events").maybeSingle();
  return normalizeEmailEventPolicy(data?.value);
}

export async function updateEmailEventPolicy(input: Partial<Record<ActiveEmailEventKey, boolean>>) {
  const session = await requireAcademicAdmin();
  if (!isServiceRoleConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Privileged database access is not configured.");
  }
  const next = normalizeEmailEventPolicy({
    ...(await getEmailEventPolicy()),
    ...input,
  });
  const supabase = createServiceRoleClient();
  const { error } = await supabase.from("app_settings").upsert(
    {
      institution_id: session.user.institution_id,
      key: "email.events",
      value: next,
      updated_by: session.user.id,
    },
    { onConflict: "institution_id,key" },
  );
  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: "SUPER_ADMIN",
    action: "EMAIL_POLICY_CHANGED",
    entityType: "APP_SETTING",
    entityId: null,
    after: next,
  });
  return next;
}
