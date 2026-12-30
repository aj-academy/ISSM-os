import { retryImportJob } from "@/server/services/imports/confirm";
import { importJobRoute } from "@/server/services/imports/job-route";

export const dynamic = "force-dynamic";

/** Queues skipped and failed rows again. Imported rows are left alone. */
export async function POST(request: Request, context: { params: Promise<{ jobId: string }> }) {
  const body = (await request.json().catch(() => null)) as { acknowledgeEmailWarnings?: unknown } | null;
  return importJobRoute("retry", context.params, async (jobId) => ({
    progress: await retryImportJob(jobId, {
      acknowledgeEmailWarnings: body?.acknowledgeEmailWarnings === true,
    }),
  }));
}
