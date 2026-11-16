import "server-only";

import { resolveDataClass, sameDataClass } from "@/lib/identity/data-class";
import {
  planStudentLoginConfirmation,
  planStudentLoginLink,
  type StudentLoginLinkRow,
  type StudentLinkProposalStatus,
} from "@/lib/identity/student-login-link";
import { writeAuditLog } from "@/server/audit/write-audit";
import { requireGlobalSuperAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import type { RoleCode } from "@/types/roles";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type ProfileRow = {
  id: string;
  institution_id: string;
  user_id: string;
  register_number: string | null;
  current_campus_id: string | null;
};

type UserRow = {
  id: string;
  institution_id: string;
  email: string;
  data_class?: string | null;
};

function normalizeRegister(value: string | null | undefined) {
  return String(value ?? "").trim().toUpperCase();
}

function isUuid(value: string) {
  return UUID_PATTERN.test(value);
}

function missingStorage(error: { code?: string; message?: string } | null) {
  if (!error) return false;
  const message = `${error.code ?? ""} ${error.message ?? ""}`;
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    message.includes("student_login_link_proposals") ||
    message.includes("schema cache")
  );
}

async function loadUser(
  service: ReturnType<typeof createServiceRoleClient>,
  id: string,
): Promise<UserRow | null> {
  const withClass = await service
    .from("users")
    .select("id, institution_id, email, data_class")
    .eq("id", id)
    .maybeSingle();
  if (!withClass.error && withClass.data) return withClass.data as UserRow;
  const message = withClass.error?.message ?? "";
  if (withClass.error?.code === "42703" || withClass.error?.code === "PGRST204" || message.includes("data_class")) {
    const plain = await service.from("users").select("id, institution_id, email").eq("id", id).maybeSingle();
    if (plain.error || !plain.data) return null;
    return plain.data as UserRow;
  }
  return null;
}

export async function listStudentLoginLinks(): Promise<
  { ok: true; rows: StudentLoginLinkRow[] } | { ok: false; message: string }
> {
  await requireGlobalSuperAdmin();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("student_login_link_proposals")
    .select(
      "id, canonical_user_id, legacy_user_id, student_profile_id, status, evidence, access_grant_status, created_at",
    )
    .order("created_at", { ascending: false })
    .limit(100);
  if (missingStorage(error) || error?.code === "42703" || error?.code === "PGRST204") {
    return {
      ok: false,
      message: "Student login link storage is not available until the prepared migration is applied.",
    };
  }
  if (error) return { ok: false, message: "Unable to load student login links." };
  return { ok: true, rows: (data ?? []) as StudentLoginLinkRow[] };
}

export async function proposeStudentLoginLink(input: {
  canonicalUserId: string;
  legacyUserId: string;
}): Promise<{ ok: true; message: string } | { ok: false; message: string }> {
  const session = await requireGlobalSuperAdmin();
  const canonicalUserId = input.canonicalUserId.trim();
  const legacyUserId = input.legacyUserId.trim();
  if (!isUuid(canonicalUserId) || !isUuid(legacyUserId) || canonicalUserId === legacyUserId) {
    return { ok: false, message: "Enter two different student user ids." };
  }

  const service = createServiceRoleClient();
  const [canonicalUser, legacyUser] = await Promise.all([
    loadUser(service, canonicalUserId),
    loadUser(service, legacyUserId),
  ]);
  if (
    !canonicalUser ||
    !legacyUser ||
    canonicalUser.institution_id !== session.user.institution_id ||
    legacyUser.institution_id !== session.user.institution_id
  ) {
    return { ok: false, message: "Those student users were not found in your institution." };
  }

  const { data: profiles, error: profileError } = await service
    .from("student_profiles")
    .select("id, institution_id, user_id, register_number, current_campus_id")
    .in("user_id", [canonicalUserId, legacyUserId]);
  if (profileError) return { ok: false, message: "Student profiles could not be checked." };
  const rows = (profiles ?? []) as ProfileRow[];
  const canonicalProfile = rows.find((row) => row.user_id === canonicalUserId);
  const legacyProfile = rows.find((row) => row.user_id === legacyUserId);
  if (
    !canonicalProfile ||
    !legacyProfile ||
    canonicalProfile.institution_id !== session.user.institution_id ||
    legacyProfile.institution_id !== session.user.institution_id
  ) {
    return { ok: false, message: "Both logins need a student profile in your institution." };
  }

  const canonicalRegister = normalizeRegister(canonicalProfile.register_number);
  const legacyRegister = normalizeRegister(legacyProfile.register_number);
  const sameCampus =
    !canonicalProfile.current_campus_id ||
    !legacyProfile.current_campus_id ||
    canonicalProfile.current_campus_id === legacyProfile.current_campus_id;
  const { data: existing, error: existingError } = await service
    .from("student_login_link_proposals")
    .select("id, status")
    .eq("legacy_user_id", legacyUserId)
    .maybeSingle();
  if (missingStorage(existingError)) {
    return {
      ok: false,
      message: "Student login link storage is not available until the prepared migration is applied.",
    };
  }
  if (existingError) return { ok: false, message: "Existing proposals could not be checked." };

  const plan = planStudentLoginLink({
    sameInstitution: true,
    sameCampus,
    sameRegisterNumber: canonicalRegister.length > 0 && canonicalRegister === legacyRegister,
    sameDataClass: sameDataClass(
      resolveDataClass({ dataClass: canonicalUser.data_class, email: canonicalUser.email }),
      resolveDataClass({ dataClass: legacyUser.data_class, email: legacyUser.email }),
    ),
    existingStatus: (existing?.status as StudentLinkProposalStatus | undefined) ?? null,
  });
  if (plan.action === "reject") return { ok: false, message: plan.reason };

  const payload = {
    institution_id: session.user.institution_id,
    canonical_user_id: canonicalUserId,
    legacy_user_id: legacyUserId,
    student_profile_id: canonicalProfile.id,
    evidence: "REGISTER_NUMBER",
    status: "PROPOSED",
    access_grant_status: "NOT_GRANTED",
    confirmed_at: null,
    confirmed_by: null,
  };
  const write =
    plan.action === "reopen" && existing?.id
      ? await service.from("student_login_link_proposals").update(payload).eq("id", existing.id).eq("institution_id", session.user.institution_id)
      : await service.from("student_login_link_proposals").insert(payload).select("id").maybeSingle();
  if (write.error || (plan.action === "insert" && !write.data)) {
    return { ok: false, message: "The proposal could not be saved." };
  }

  const proposalId = plan.action === "reopen" ? existing?.id : (write.data as { id?: string } | null)?.id;
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: session.roles[0] as RoleCode | undefined,
    action: "student_login_link_proposed",
    entityType: "student_login_link_proposal",
    entityId: proposalId ?? null,
    after: {
      canonical_user_id: canonicalUserId,
      legacy_user_id: legacyUserId,
      evidence: "REGISTER_NUMBER",
      auth_user_changed: false,
    },
  });
  return { ok: true, message: "Link proposal saved for review." };
}

export async function decideStudentLoginLink(input: {
  proposalId: string;
  decision: "confirm" | "reject";
}): Promise<{ ok: true; message: string } | { ok: false; message: string }> {
  const session = await requireGlobalSuperAdmin();
  if (!isUuid(input.proposalId)) return { ok: false, message: "That proposal was not found." };
  const service = createServiceRoleClient();
  const { data: row, error } = await service
    .from("student_login_link_proposals")
    .select("id, institution_id, status")
    .eq("id", input.proposalId)
    .maybeSingle();
  if (missingStorage(error)) {
    return {
      ok: false,
      message: "Student login link storage is not available until the prepared migration is applied.",
    };
  }
  if (error || !row) return { ok: false, message: "That proposal was not found." };
  if (row.institution_id !== session.user.institution_id) {
    return { ok: false, message: "You don't have permission to perform this action." };
  }
  if (row.status !== "PROPOSED") return { ok: false, message: "Only a waiting proposal can be reviewed." };

  const confirmation = planStudentLoginConfirmation();
  const patch =
    input.decision === "confirm"
      ? {
          status: confirmation.status,
          access_grant_status: confirmation.accessGrant,
          confirmed_at: new Date().toISOString(),
          confirmed_by: session.user.id,
        }
      : {
          status: "REJECTED",
          access_grant_status: "NOT_GRANTED",
          confirmed_at: null,
          confirmed_by: session.user.id,
        };
  const { error: updateError } = await service
    .from("student_login_link_proposals")
    .update(patch)
    .eq("id", row.id)
    .eq("institution_id", session.user.institution_id)
    .eq("status", "PROPOSED");
  if (updateError) return { ok: false, message: "The proposal could not be updated." };

  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: session.roles[0] as RoleCode | undefined,
    action: input.decision === "confirm" ? "student_login_link_confirmed" : "student_login_link_rejected",
    entityType: "student_login_link_proposal",
    entityId: row.id,
    after: {
      status: patch.status,
      access_grant_status: patch.access_grant_status,
      auth_user_changed: confirmation.changesAuthUser,
      module_access_granted: confirmation.grantsModuleAccess,
    },
  });
  return {
    ok: true,
    message:
      input.decision === "confirm"
        ? "Link confirmed. Module access is still pending a separate release."
        : "Link proposal rejected.",
  };
}
