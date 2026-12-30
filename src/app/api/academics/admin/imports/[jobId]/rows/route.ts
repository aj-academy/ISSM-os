import { importJobRoute } from "@/server/services/imports/job-route";
import { listImportJobRows } from "@/server/services/imports/job-rows";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ jobId: string }> }) {
  const query = Object.fromEntries(new URL(request.url).searchParams);
  return importJobRoute("rows", context.params, (jobId) => listImportJobRows(jobId, query));
}
