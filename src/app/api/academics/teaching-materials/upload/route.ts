import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { parseTeachingMaterialCategory } from "@/lib/validation/academic-teaching-materials";
import { requireRole } from "@/server/authz/require-user";
import { getAcademicTeachingMaterialsService } from "@/server/services/academic-teaching-materials/service";
import type { AcademicTeachingMaterialUploadInput } from "@/types/academic-teaching-materials";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store, private" };

const EXTENSION_MIME_MAP: Record<string, string> = {
  ".pdf": "application/pdf",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".ppt": "application/vnd.ms-powerpoint",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".txt": "text/plain",
  ".csv": "text/csv",
};

function inferTeachingMaterialMimeFromName(fileName: string): string {
  const lower = fileName.trim().toLowerCase();
  const dot = lower.lastIndexOf(".");
  if (dot < 0) return "";
  return EXTENSION_MIME_MAP[lower.slice(dot)] ?? "";
}

function parseAssignmentIds(formData: FormData): string[] {
  const multi = formData.getAll("assignmentIds");
  const values =
    multi.length > 0
      ? multi
      : [String(formData.get("assignmentIds") || formData.get("assignmentId") || "")];
  return values
    .flatMap((value) => String(value).split(","))
    .map((value) => value.trim())
    .filter(Boolean);
}

export async function POST(request: Request) {
  try {
    await requireRole(["FACULTY"]);

    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File) || file.size <= 0) {
      return NextResponse.json(
        { ok: false as const, message: "A file is required." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    // Faculty upload UI no longer collects category — default teaching-material category server-side.
    const category =
      parseTeachingMaterialCategory(String(formData.get("category") || "")) ?? "LECTURE_NOTES";

    const publishRaw = String(formData.get("publish") || "0").trim();
    const publish = publishRaw === "1" || publishRaw.toLowerCase() === "true";

    const input: AcademicTeachingMaterialUploadInput = {
      title: String(formData.get("title") || ""),
      description: String(formData.get("description") || "") || null,
      category,
      subjectId: String(formData.get("subjectId") || ""),
      programmeId: String(formData.get("programmeId") || ""),
      batchId: String(formData.get("batchId") || ""),
      semesterId: String(formData.get("semesterId") || ""),
      assignmentIds: parseAssignmentIds(formData),
      publish,
      fileName: file.name,
      mimeType:
        file.type ||
        String(formData.get("mimeType") || "") ||
        inferTeachingMaterialMimeFromName(file.name),
      byteSize: file.size,
    };

    // Single validation + upload path — reject duplicate empty submissions early above.
    const bytes = new Uint8Array(await file.arrayBuffer());
    const service = getAcademicTeachingMaterialsService();
    const result = await service.register(input, bytes);
    if (!result.ok) {
      return NextResponse.json(
        { ok: false as const, id: null, message: result.message },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    return NextResponse.json(
      {
        ok: true as const,
        id: result.data.id,
        message: publish ? "Material published to students." : "Draft saved.",
      },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Teaching materials upload API failed", {
        message: error instanceof Error ? error.message.slice(0, 200) : "unknown",
      });
    }
    const status =
      safe.code === "UNAUTHENTICATED"
        ? 401
        : safe.code === "FORBIDDEN"
          ? 403
          : safe.code === "VALIDATION_ERROR"
            ? 400
            : 500;
    return NextResponse.json(
      { ok: false as const, id: null, message: safe.message },
      { status, headers: NO_STORE_HEADERS },
    );
  }
}
