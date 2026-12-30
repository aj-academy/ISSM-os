import { revalidatePath } from "next/cache";
import { processImportJob } from "@/server/services/imports/confirm";
import { importJobRoute } from "@/server/services/imports/job-route";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Imports one short, bounded slice of an accepted job and reports verified progress. */
export async function POST(_request: Request, context: { params: Promise<{ jobId: string }> }) {
  return importJobRoute("process", context.params, async (jobId) => {
    const progress = await processImportJob(jobId);
    if (!progress.busy && progress.status !== "IMPORTING") {
      revalidatePath("/academics/admin/students");
      revalidatePath("/academics/admin/faculty");
    }
    return { progress };
  });
}
