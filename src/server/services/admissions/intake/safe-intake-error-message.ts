import "server-only";

/** Redacts credentials / query strings and bounds length for safe persistence. */
export function safeIntakeErrorMessage(message: string) {
  return message
    .replace(/https?:\/\/\S+/gi, "[url]")
    .replace(/(access_token|token|secret|password|api[_-]?key|key)\s*[=:]\s*\S+/gi, "$1=[redacted]")
    .replace(/\b(sb_secret_|sbp_|EAA)[A-Za-z0-9_-]+/g, "[redacted]")
    .slice(0, 240);
}
