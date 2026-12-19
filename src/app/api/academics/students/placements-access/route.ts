import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import { activateStudentPlacementsAccess } from "@/server/services/student-management/placements-access";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as
      | { studentProfileId?: unknown }
      | null;
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Invalid request payload.", code: "VALIDATION_ERROR" },
        { status: 400 },
      );
    }

    const result = await activateStudentPlacementsAccess(body.studentProfileId);
    revalidatePath("/academics/admin/students");
    return NextResponse.json(result, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const safe = toSafeClientError(error);
    return NextResponse.json(
      { error: safe.message, code: safe.code },
      { status: safe.httpStatus },
    );
  }
}
