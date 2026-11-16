/**
 * Pure Email Center query helpers.
 *
 * Production Ops history uses `select("*")` on admission_communication_jobs.
 * Do NOT embed admission_communication_templates in the jobs select: PostgREST
 * relationship embeds plus optional columns (e.g. custom_subject) have caused
 * PGRST200/PGRST204 failures that surface as INTERNAL_ERROR in Email Center.
 *
 * Templates are loaded in a second institution-scoped query and joined in memory.
 * There is no admission_communication_job_recipients table — recipient fields
 * live on the job row.
 */

export const EMAIL_CENTER_JOBS_SELECT = "*" as const;

export const EMAIL_CENTER_TEMPLATES_SELECT = "id, code, name, subject" as const;

export type EmailCenterTemplateRow = {
  id: string;
  code: string | null;
  name: string | null;
  subject: string | null;
};

export type EmailCenterJobBase = {
  id: string;
  template_id?: string | null;
  custom_subject?: string | null;
  variable_overrides?: Record<string, string> | null;
  [key: string]: unknown;
};

export function buildTemplateMap(
  templates: EmailCenterTemplateRow[],
): Map<string, EmailCenterTemplateRow> {
  const map = new Map<string, EmailCenterTemplateRow>();
  for (const row of templates) {
    if (row?.id) map.set(row.id, row);
  }
  return map;
}

/** Attach template fields for subject/type classification without inventing data. */
export function attachTemplateToJob<T extends EmailCenterJobBase>(
  job: T,
  templates: Map<string, EmailCenterTemplateRow>,
): T & {
  template_code: string | null;
  template_subject: string | null;
  template_name: string | null;
} {
  const templateId = typeof job.template_id === "string" ? job.template_id : null;
  const template = templateId ? templates.get(templateId) ?? null : null;
  return {
    ...job,
    template_code: template?.code ?? null,
    template_subject: template?.subject ?? null,
    template_name: template?.name ?? null,
  };
}

export function uniqueTemplateIds(jobs: Array<{ template_id?: string | null }>): string[] {
  const ids = new Set<string>();
  for (const job of jobs) {
    if (typeof job.template_id === "string" && job.template_id.trim()) {
      ids.add(job.template_id);
    }
  }
  return [...ids];
}

/** Detect fragile query patterns that must not return for Production Email Center. */
export function isFragileEmailCenterJobSelect(select: string): boolean {
  const normalized = select.replace(/\s+/g, " ").trim().toLowerCase();
  if (normalized.includes("admission_communication_templates")) return true;
  // Explicit optional-column lists recreate PGRST204 when schema lags.
  if (normalized.includes("custom_subject") && normalized !== "*") return true;
  return false;
}
