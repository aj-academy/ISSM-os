"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import { PLACEMENTS_TEAM } from "@/lib/placement/paths";
import {
  assignPlacementCoordinator,
  revokePlacementCoordinator,
} from "@/server/services/placement/team";

export type PlacementTeamActionResult =
  | { ok: true; message: string }
  | { ok: false; message: string };

function revalidateTeam() {
  revalidatePath(PLACEMENTS_TEAM);
  revalidatePath("/placements/dashboard");
}

export async function assignPlacementCoordinatorAction(input: {
  userId?: string;
  fullName?: string;
  email?: string;
  phone?: string | null;
}): Promise<PlacementTeamActionResult> {
  try {
    const assigned = await assignPlacementCoordinator(input);
    revalidateTeam();
    return {
      ok: true,
      message: input.userId
        ? `${assigned.fullName} is now a Placement Coordinator.`
        : `Invitation sent to ${assigned.email}. They can set a password and sign in to Placements.`,
    };
  } catch (error) {
    return { ok: false, message: toSafeClientError(error).message };
  }
}

export async function revokePlacementCoordinatorAction(
  userId: string,
): Promise<PlacementTeamActionResult> {
  try {
    await revokePlacementCoordinator(userId);
    revalidateTeam();
    return { ok: true, message: "Placement Coordinator removed." };
  } catch (error) {
    return { ok: false, message: toSafeClientError(error).message };
  }
}
