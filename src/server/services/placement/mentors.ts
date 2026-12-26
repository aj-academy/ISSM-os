import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import {
  PLACEMENT_INITIAL_MENTOR_NAMES,
  type PlacementMentorStatus,
} from "@/lib/placement/student-dataset";
import { requirePlacementOperator } from "@/server/authz/modules";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

export type PlacementMentor = {
  id: string;
  mentorName: string;
  status: PlacementMentorStatus;
};

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function compactName(value: string) {
  return value.trim().replace(/\s+/g, " ");
}

function mapMentor(row: {
  id: string;
  mentor_name: string;
  status: string;
}): PlacementMentor {
  return {
    id: String(row.id),
    mentorName: String(row.mentor_name ?? ""),
    status: row.status === "INACTIVE" ? "INACTIVE" : "ACTIVE",
  };
}

function mentorWriteError(error: { code?: string; message?: string }, fallback: string) {
  const text = `${error.code ?? ""} ${error.message ?? ""}`.toLowerCase();
  if (text.includes("23505") || text.includes("duplicate") || text.includes("unique")) {
    return "An active mentor with this name already exists.";
  }
  if (text.includes("placement_mentors_name_not_blank") || text.includes("check")) {
    return "Mentor name is required.";
  }
  if (text.includes("row-level security") || text.includes("42501")) {
    return "You don't have permission to manage mentors.";
  }
  return fallback;
}

async function operatorClient() {
  requireConfigured();
  const session = await requirePlacementOperator();
  const supabase = await createAuthenticatedServerClient();
  return { session, supabase };
}

export async function listPlacementMentors(options?: { activeOnly?: boolean }) {
  const { session, supabase } = await operatorClient();
  let request = supabase
    .from("placement_mentors")
    .select("id, mentor_name, status")
    .eq("institution_id", session.user.institution_id)
    .order("mentor_name", { ascending: true });
  if (options?.activeOnly) {
    request = request.eq("status", "ACTIVE");
  }
  const { data, error } = await request;
  if (error) {
    logger.error("Placement mentor list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Mentors could not be loaded.");
  }
  return (data ?? []).map(mapMentor);
}

export async function createPlacementMentor(mentorName: string) {
  const name = compactName(mentorName);
  if (!name) {
    throw new AppError("VALIDATION_ERROR", "Mentor name is required.");
  }
  const { session, supabase } = await operatorClient();
  const { data, error } = await supabase
    .from("placement_mentors")
    .insert({
      institution_id: session.user.institution_id,
      mentor_name: name,
      status: "ACTIVE",
      created_by: session.user.id,
      updated_by: session.user.id,
    })
    .select("id, mentor_name, status")
    .single();
  if (error || !data) {
    logger.error("Placement mentor create failed", { code: error?.code });
    throw new AppError(
      "VALIDATION_ERROR",
      mentorWriteError(error ?? {}, "Mentor could not be created."),
    );
  }
  return mapMentor(data);
}

export async function renamePlacementMentor(mentorId: string, mentorName: string) {
  const id = mentorId.trim();
  const name = compactName(mentorName);
  if (!id) throw new AppError("VALIDATION_ERROR", "Select a mentor.");
  if (!name) throw new AppError("VALIDATION_ERROR", "Mentor name is required.");
  const { session, supabase } = await operatorClient();
  const { data, error } = await supabase
    .from("placement_mentors")
    .update({
      mentor_name: name,
      updated_by: session.user.id,
    })
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .select("id, mentor_name, status")
    .maybeSingle();
  if (error) {
    logger.error("Placement mentor rename failed", { code: error.code });
    throw new AppError("VALIDATION_ERROR", mentorWriteError(error, "Mentor could not be updated."));
  }
  if (!data) {
    throw new AppError("VALIDATION_ERROR", "Mentor was not found.");
  }
  return mapMentor(data);
}

export async function setPlacementMentorStatus(mentorId: string, status: PlacementMentorStatus) {
  const id = mentorId.trim();
  if (!id) throw new AppError("VALIDATION_ERROR", "Select a mentor.");
  if (status !== "ACTIVE" && status !== "INACTIVE") {
    throw new AppError("VALIDATION_ERROR", "Mentor status is invalid.");
  }
  const { session, supabase } = await operatorClient();
  const { data, error } = await supabase
    .from("placement_mentors")
    .update({
      status,
      updated_by: session.user.id,
    })
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .select("id, mentor_name, status")
    .maybeSingle();
  if (error) {
    logger.error("Placement mentor status failed", { code: error.code });
    throw new AppError(
      "VALIDATION_ERROR",
      mentorWriteError(error, status === "ACTIVE" ? "Mentor could not be reactivated." : "Mentor could not be deactivated."),
    );
  }
  if (!data) {
    throw new AppError("VALIDATION_ERROR", "Mentor was not found.");
  }
  return mapMentor(data);
}

/**
 * Explicit one-time seed for the caller's authenticated institution only.
 * Never invents institution UUIDs. Runs only when the institution has zero mentors
 * (any status), so deactivated or renamed initial mentors are never recreated.
 */
export async function ensureInitialPlacementMentors() {
  const { session, supabase } = await operatorClient();
  const institutionId = session.user.institution_id;
  if (!institutionId) {
    return {
      created: 0,
      existing: 0,
      skipped: true as const,
      reason: "missing_institution" as const,
      institutionId: null as string | null,
    };
  }
  const { data: current, error: listError } = await supabase
    .from("placement_mentors")
    .select("id, mentor_name, status")
    .eq("institution_id", institutionId);
  if (listError) {
    logger.error("Placement mentor seed list failed", { code: listError.code });
    throw new AppError("INTERNAL_ERROR", "Mentors could not be initialized.");
  }
  const rows = current ?? [];
  if (rows.length > 0) {
    return {
      created: 0,
      existing: rows.length,
      skipped: true as const,
      reason: "already_initialized" as const,
      institutionId,
    };
  }

  let created = 0;
  const knownNames = new Set<string>();
  for (const mentorName of PLACEMENT_INITIAL_MENTOR_NAMES) {
    const key = mentorName.toLowerCase();
    if (knownNames.has(key)) continue;
    const { error } = await supabase.from("placement_mentors").insert({
      institution_id: institutionId,
      mentor_name: mentorName,
      status: "ACTIVE",
      created_by: session.user.id,
      updated_by: session.user.id,
    });
    if (error) {
      // Concurrent one-time init: unique active-name index makes this safe.
      if (`${error.code ?? ""} ${error.message ?? ""}`.toLowerCase().includes("23505")) {
        knownNames.add(key);
        continue;
      }
      logger.error("Placement mentor seed insert failed", { code: error.code });
      throw new AppError("VALIDATION_ERROR", mentorWriteError(error, "Mentors could not be initialized."));
    }
    knownNames.add(key);
    created += 1;
  }
  return {
    created,
    existing: 0,
    skipped: false as const,
    reason: "seeded" as const,
    institutionId,
  };
}

export async function resolveActiveMentorIdByName(mentorName: string) {
  const name = compactName(mentorName);
  if (!name) return null;
  const mentors = await listPlacementMentors({ activeOnly: true });
  const match = mentors.find((mentor) => mentor.mentorName.toLowerCase() === name.toLowerCase());
  return match?.id ?? null;
}

export async function getPlacementMentorById(mentorId: string) {
  const id = mentorId.trim();
  if (!id) return null;
  const { session, supabase } = await operatorClient();
  const { data, error } = await supabase
    .from("placement_mentors")
    .select("id, mentor_name, status")
    .eq("institution_id", session.user.institution_id)
    .eq("id", id)
    .maybeSingle();
  if (error) {
    logger.error("Placement mentor lookup failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Mentor could not be loaded.");
  }
  return data ? mapMentor(data) : null;
}
