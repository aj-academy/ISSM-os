import "server-only";

import {
  DR_CENTER_FLAG_ENV,
  parseDrCenterEnabledFlag,
} from "@/lib/disaster-recovery/dr-center-flag";
import { AppError } from "@/lib/errors/app-error";

export function isDrCenterEnabled(): boolean {
  return parseDrCenterEnabledFlag(process.env[DR_CENTER_FLAG_ENV]);
}

export function assertDrCenterEnabled(): void {
  if (!isDrCenterEnabled()) {
    throw new AppError(
      "FORBIDDEN",
      "Disaster Recovery Center is not enabled on this environment.",
    );
  }
}
