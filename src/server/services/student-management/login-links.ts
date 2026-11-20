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
      "id, canonical_user_id, legacy_user_id, student_profile_id, status, evidence, access_grant_status, grant_created, created_at",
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

type ProposalDecisionRow = {
  id: string;
  institution_id: string;
  canonical_user_id: string;
  legacy_user_id: string;
  status: string;
  access_grant_status: string;
  grant_created?: boolean | null;
};

async function matchingStudentPair(
  service: ReturnType<typeof createServiceRoleClient>,
  institutionId: string,
  canonicalUserId: string,
  legacyUserId: string,
) {
  const [canonicalUser, legacyUser] = await Promise.all([
    loadUser(service, canonicalUserId),
    loadUser(service, legacyUserId),
  ]);
  if (
    !canonicalUser ||
    !legacyUser ||
    canonicalUser.institution_id !== institutionId ||
    legacyUser.institution_id !== institutionId
  ) {
    return { ok: false as const, message: "Those student users were not found in your institution." };
  }
  const { data: profiles, error } = await service
    .from("student_profiles")
    .select("id, institution_id, user_id, register_number, current_campus_id")
    .in("user_id", [canonicalUserId, legacyUserId]);
  if (error) return { ok: false as const, message: "Student profiles could not be checked." };
  const rows = (profiles ?? []) as ProfileRow[];
  const canonicalProfile = rows.find((row) => row.user_id === canonicalUserId);
  const legacyProfile = rows.find((row) => row.user_id === legacyUserId);
  if (
    !canonicalProfile ||
    !legacyProfile ||
    canonicalProfile.institution_id !== institutionId ||
    legacyProfile.institution_id !== institutionId
  ) {
    return { ok: false as const, message: "Both logins need a student profile in your institution." };
  }
  const canonicalRegister = normalizeRegister(canonicalProfile.register_number);
  const legacyRegister = normalizeRegister(legacyProfile.register_number);
  const plan = planStudentLoginLink({
    sameInstitution: true,
    sameCampus:
      !canonicalProfile.current_campus_id ||
      !legacyProfile.current_campus_id ||
      canonicalProfile.current_campus_id === legacyProfile.current_campus_id,
    sameRegisterNumber: canonicalRegister.length > 0 && canonicalRegister === legacyRegister,
    sameDataClass: sameDataClass(
      resolveDataClass({ dataClass: canonicalUser.data_class, email: canonicalUser.email }),
      resolveDataClass({ dataClass: legacyUser.data_class, email: legacyUser.email }),
    ),
  });
  if (plan.action === "reject") return { ok: false as const, message: plan.reason };
  return { ok: true as const, legacyProfileId: legacyProfile.id };
}

async function deactivateCreatedPlacementsAccess(
  service: ReturnType<typeof createServiceRoleClient>,
  institutionId: string,
  userId: string,
) {
  return service
    .from("user_module_access")
    .update({ status: "INACTIVE" })
    .eq("institution_id", institutionId)
    .eq("user_id", userId)
    .eq("module", "PLACEMENTS");
}

async function grantPlacementsStudent(
  service: ReturnType<typeof createServiceRoleClient>,
  input: { institutionId: string; userId: string; actorUserId: string },
) {
  const existing = await service
    .from("user_module_access")
    .select("status")
    .eq("institution_id", input.institutionId)
    .eq("user_id", input.userId)
    .eq("module", "PLACEMENTS")
    .maybeSingle();
  if (existing.error) return { ok: false as const, message: "Placement access could not be checked." };
  const created = (existing.data as { status?: string } | null)?.status !== "ACTIVE";
  const access = await service.from("user_module_access").upsert(
    {
      institution_id: input.institutionId,
      user_id: input.userId,
      module: "PLACEMENTS",
      status: "ACTIVE",
      granted_by: input.actorUserId,
    },
    { onConflict: "user_id,module" },
  );
  if (access.error) return { ok: false as const, message: "Placement access could not be granted." };

  const [moduleRow, roleRow] = await Promise.all([
    service.from("modules").select("id").eq("code", "PLACEMENTS").maybeSingle(),
    service.from("roles").select("id").eq("code", "STUDENT").maybeSingle(),
  ]);
  const moduleId = (moduleRow.data as { id?: string } | null)?.id;
  const roleId = (roleRow.data as { id?: string } | null)?.id;
  if (moduleRow.error || roleRow.error || !moduleId || !roleId) {
    if (created) await deactivateCreatedPlacementsAccess(service, input.institutionId, input.userId);
    return { ok: false as const, message: "Placement student access is not configured." };
  }
  const role = await service.from("user_module_roles").upsert(
    {
      institution_id: input.institutionId,
      user_id: input.userId,
      module_id: moduleId,
      role_id: roleId,
      status: "ACTIVE",
      assigned_by: input.actorUserId,
    },
    { onConflict: "user_id,module_id,role_id" },
  );
  if (role.error) {
    if (created) await deactivateCreatedPlacementsAccess(service, input.institutionId, input.userId);
    return { ok: false as const, message: "Placement student access could not be granted." };
  }
  const globalRole = await service.from("user_roles").upsert(
    {
      user_id: input.userId,
      role_id: roleId,
      status: "ACTIVE",
      assigned_by: input.actorUserId,
    },
    { onConflict: "user_id,role_id" },
  );
  if (globalRole.error) {
    if (created) await deactivateCreatedPlacementsAccess(service, input.institutionId, input.userId);
    return { ok: false as const, message: "Placement student access could not be granted." };
  }
  return { ok: true as const, created };
}

export async function decideStudentLoginLink(input: {
  proposalId: string;
  decision: "confirm" | "reject" | "withdraw";
}): Promise<{ ok: true; message: string } | { ok: false; message: string }> {
  const session = await requireGlobalSuperAdmin();
  if (!isUuid(input.proposalId)) return { ok: false, message: "That proposal was not found." };
  const service = createServiceRoleClient();
  const { data, error } = await service
    .from("student_login_link_proposals")
    .select("id, institution_id, canonical_user_id, legacy_user_id, status, access_grant_status, grant_created")
    .eq("id", input.proposalId)
    .maybeSingle();
  if (missingStorage(error) || error?.code === "42703" || error?.code === "PGRST204") {
    return {
      ok: false,
      message: "Student login link storage is not available until the prepared migration is applied.",
    };
  }
  if (error || !data) return { ok: false, message: "That proposal was not found." };
  const row = data as ProposalDecisionRow;
  if (row.institution_id !== session.user.institution_id) {
    return { ok: false, message: "You don't have permission to perform this action." };
  }

  if (input.decision === "withdraw") {
    if (row.status !== "CONFIRMED" || row.access_grant_status !== "RELEASED") {
      return { ok: false, message: "Only a released link can be withdrawn." };
    }
    const { error: updateError } = await service
      .from("student_login_link_proposals")
      .update({ access_grant_status: "REVOKED" })
      .eq("id", row.id)
      .eq("institution_id", session.user.institution_id)
      .eq("access_grant_status", "RELEASED");
    if (updateError) return { ok: false, message: "The link could not be withdrawn." };
    if (row.grant_created) {
      const removed = await deactivateCreatedPlacementsAccess(service, row.institution_id, row.canonical_user_id);
      if (removed.error) {
        return { ok: false, message: "The link was withdrawn, but Placements access could not be removed." };
      }
    }
    await writeAuditLog({
      institutionId: session.user.institution_id,
      actorUserId: session.user.id,
      actorRole: session.roles[0] as RoleCode | undefined,
      action: "student_login_link_withdrawn",
      entityType: "student_login_link_proposal",
      entityId: row.id,
      after: { access_grant_status: "REVOKED", auth_user_changed: false, grant_removed: Boolean(row.grant_created) },
    });
    return {
      ok: true,
      message: row.grant_created
        ? "Placements grant removed. The original login is unchanged."
        : "Link withdrawn. Existing Placements access was left in place.",
    };
  }

  if (row.status !== "PROPOSED") return { ok: false, message: "Only a waiting proposal can be reviewed." };
  const confirmation = planStudentLoginConfirmation();
  if (input.decision === "reject") {
    const { error: updateError } = await service
      .from("student_login_link_proposals")
      .update({
        status: "REJECTED",
        access_grant_status: "NOT_GRANTED",
        confirmed_at: null,
        confirmed_by: session.user.id,
      })
      .eq("id", row.id)
      .eq("institution_id", session.user.institution_id)
      .eq("status", "PROPOSED");
    if (updateError) return { ok: false, message: "The proposal could not be updated." };
    await writeAuditLog({
      institutionId: session.user.institution_id,
      actorUserId: session.user.id,
      actorRole: session.roles[0] as RoleCode | undefined,
      action: "student_login_link_rejected",
      entityType: "student_login_link_proposal",
      entityId: row.id,
      after: { status: "REJECTED", auth_user_changed: false, module_access_granted: false },
    });
    return { ok: true, message: "Link proposal rejected." };
  }

  const pair = await matchingStudentPair(service, session.user.institution_id, row.canonical_user_id, row.legacy_user_id);
  if (!pair.ok) return pair;
  const identity = await service
    .from("placement_student_identities")
    .select("id")
    .eq("institution_id", session.user.institution_id)
    .eq("student_profile_id", pair.legacyProfileId)
    .maybeSingle();
  if (identity.error && identity.error.code !== "42P01" && identity.error.code !== "PGRST205") {
    return { ok: false, message: "Placement history could not be checked. The proposal is still waiting." };
  }
  const placementIdentityId = (identity.data as { id?: string } | null)?.id ?? null;
  const grant = await grantPlacementsStudent(service, {
    institutionId: session.user.institution_id,
    userId: row.canonical_user_id,
    actorUserId: session.user.id,
  });
  if (!grant.ok) return grant;
  const { error: updateError } = await service
    .from("student_login_link_proposals")
    .update({
      status: confirmation.status,
      access_grant_status: confirmation.accessGrant,
      grant_created: grant.created,
      placement_identity_id: placementIdentityId,
      confirmed_at: new Date().toISOString(),
      confirmed_by: session.user.id,
    })
    .eq("id", row.id)
    .eq("institution_id", session.user.institution_id)
    .eq("status", "PROPOSED");
  if (updateError) {
    if (grant.created) await deactivateCreatedPlacementsAccess(service, session.user.institution_id, row.canonical_user_id);
    return { ok: false, message: "The proposal could not be updated." };
  }
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: session.roles[0] as RoleCode | undefined,
    action: "student_login_link_confirmed",
    entityType: "student_login_link_proposal",
    entityId: row.id,
    after: {
      status: confirmation.status,
      access_grant_status: confirmation.accessGrant,
      auth_user_changed: false,
      legacy_user_deleted: false,
      module_access_granted: true,
      grant_created: grant.created,
      placement_identity_linked: Boolean(placementIdentityId),
    },
  });
  return {
    ok: true,
    message: placementIdentityId
      ? "Link confirmed. The academic login can open Placements. No account was merged or removed."
      : "Link confirmed. Placements access was granted. Placement history stays unchanged until the original profile has a journey identity.",
  };
}
