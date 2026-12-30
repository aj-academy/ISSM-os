import "server-only";

import { NextResponse } from "next/server";
import { z } from "zod";
import { AppError, toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";

const NO_STORE = { "Cache-Control": "no-store, private" };

/** Shared JSON envelope for `/api/academics/admin/imports/[jobId]/*`. Services authorize the actor. */
export async function importJobRoute<T extends object>(
  name: string,
  params: Promise<{ jobId: string }>,
  work: (jobId: string) => Promise<T>,
) {
  try {
    const jobId = z.string().uuid().safeParse((await params).jobId);
    if (!jobId.success) throw new AppError("NOT_FOUND", "Import was not found.");
    return NextResponse.json({ ok: true as const, ...(await work(jobId.data)) }, { headers: NO_STORE });
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") logger.error(`academics.admin.imports.${name} failed`);
    return NextResponse.json(
      { ok: false as const, message: safe.message, code: safe.code },
      { status: safe.httpStatus, headers: NO_STORE },
    );
  }
}
