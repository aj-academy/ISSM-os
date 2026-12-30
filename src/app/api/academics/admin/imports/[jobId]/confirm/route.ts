import { confirmImportJob } from "@/server/services/imports/confirm";
import { importJobRoute } from "@/server/services/imports/job-route";

export const dynamic = "force-dynamic";

/** Accepts the import and returns immediately. Accounts are created by the process route. */
export async function POST(request: Request, context: { params: Promise<{ jobId: string }> }) {
  const body = (await request.json().catch(() => null)) as { acknowledgeEmailWarnings?: unknown } | null;
  return importJobRoute("confirm", context.params, async (jobId) => ({
    progress: await confirmImportJob(jobId, {
      acknowledgeEmailWarnings: body?.acknowledgeEmailWarnings === true,
    }),
  }));
}
