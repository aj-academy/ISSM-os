/**
 * Custom HTML assessments run inside a sandboxed document.
 * The pasted source is untrusted: it must not receive cookies, tokens, or
 * official marks. Client-calculated scores stay unverified.
 */

export const HTML_ASSESSMENT_MAX_CHARS = 400_000;
export const HTML_SUBMISSION_MAX_CHARS = 200_000;

export const HTML_ASSESSMENT_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "media-src blob:",
  "font-src data:",
  "connect-src 'none'",
  "form-action 'none'",
  "frame-src 'none'",
  "base-uri 'none'",
  "object-src 'none'",
].join("; ");

export const HTML_ASSESSMENT_GUIDE = [
  "Paste a complete HTML examination. The page controls its own questions, styling, and countdown.",
  "When the candidate finishes, call ISSMExam.submit({ answers, score, maxMarks, durationSeconds, completedAt }).",
  "Do not load external scripts, iframes, or network calls. The sandbox blocks them.",
  "Do not show marks inside the pasted page. Applicants are not allowed to see scores.",
  "A score sent by the page is untrusted. Admissions staff must review it before it can count.",
  "Camera cannot be required. The page runs in an opaque sandbox with no access to cookies, tokens, or the parent application, so a camera stream cannot be shared with it safely. Use a native assessment when a camera is required.",
  "The server still closes the attempt at the deadline even if the page's timer is changed.",
].join(" ");

export type HtmlExamSubmission = {
  answers: unknown;
  score: number | null;
  maxMarks: number | null;
  durationSeconds: number | null;
  completedAt: string | null;
};

export function htmlAssessmentPublishErrors(
  source: string | null | undefined,
  options?: { cameraRequired?: boolean },
) {
  const html = source ?? "";
  const errors: string[] = [];
  if (options?.cameraRequired) {
    errors.push(
      "Camera cannot be required on a custom HTML assessment. The sandboxed page cannot receive a camera stream without access to the parent application. Use a native assessment when a camera is required.",
    );
  }
  if (!html.trim()) errors.push("Paste the assessment HTML before publishing.");
  if (html.length > HTML_ASSESSMENT_MAX_CHARS) {
    errors.push("HTML is too large to publish.");
  }
  if (!/ISSMExam\s*\.\s*submit\s*\(/.test(html)) {
    errors.push("The HTML must call ISSMExam.submit(...) when the test is completed.");
  }
  if (/<\s*script\b[^>]*\bsrc\s*=/i.test(html)) {
    errors.push("External script URLs are not allowed. Keep JavaScript inline.");
  }
  if (/<\s*(iframe|frame|object|embed|base)\b/i.test(html)) {
    errors.push("Frames, objects, and base URLs are not allowed.");
  }
  return errors;
}

function optionalNumber(value: unknown): number | null | "invalid" {
  if (value == null || value === "") return null;
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 1_000_000) {
    return "invalid";
  }
  return Math.round(number * 100) / 100;
}

export function parseHtmlExamSubmission(
  input: unknown,
): { ok: true; value: HtmlExamSubmission } | { ok: false; message: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, message: "Submission payload must be an object." };
  }
  let encoded = "";
  try {
    encoded = JSON.stringify(input);
  } catch {
    return { ok: false, message: "Submission payload could not be read." };
  }
  if (encoded.length > HTML_SUBMISSION_MAX_CHARS) {
    return { ok: false, message: "Submission payload is too large." };
  }
  const raw = input as Record<string, unknown>;
  const score = optionalNumber(raw.score);
  const maxMarks = optionalNumber(raw.maxMarks);
  const durationSeconds = optionalNumber(raw.durationSeconds);
  if (score === "invalid" || maxMarks === "invalid" || durationSeconds === "invalid") {
    return { ok: false, message: "Submitted numbers must be finite and non-negative." };
  }
  const completedAt = typeof raw.completedAt === "string" ? raw.completedAt.trim().slice(0, 40) : null;
  return {
    ok: true,
    value: {
      answers: raw.answers ?? null,
      score,
      maxMarks,
      durationSeconds: durationSeconds == null ? null : Math.round(durationSeconds),
      completedAt: completedAt || null,
    },
  };
}

/** Client-reported HTML marks are never an official pass. */
export function officialHtmlResult(): null {
  return null;
}

export function buildHtmlAssessmentDocument(source: string) {
  const bridge = `<script>(function(){var posted=false;window.ISSMExam={version:1,submit:function(payload){if(posted)return;posted=true;var body=payload&&typeof payload==="object"?payload:{};parent.postMessage({source:"issm-exam",version:1,type:"submit",payload:{answers:body.answers==null?null:body.answers,score:body.score==null?null:body.score,maxMarks:body.maxMarks==null?null:body.maxMarks,durationSeconds:body.durationSeconds==null?null:body.durationSeconds,completedAt:body.completedAt==null?null:body.completedAt}},"*");}};})();</script>`;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${HTML_ASSESSMENT_CSP}"></head><body>${bridge}${source}</body></html>`;
}

export function isHtmlExamMessage(data: unknown): data is { source: "issm-exam"; version: 1; type: "submit"; payload: unknown } {
  if (!data || typeof data !== "object") return false;
  const message = data as Record<string, unknown>;
  return message.source === "issm-exam" && message.version === 1 && message.type === "submit";
}
