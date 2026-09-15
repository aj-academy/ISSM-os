const SENSITIVE_KEY =
  /^(password|token|access_token|refresh_token|authorization|cookie|service_role|api_key|supabase_service_role_key|supabase_secret_key|resend_api_key|cron_secret)$/i;

const SENSITIVE_SUBSTRING = /password|token|authorization|cookie|service_role|secret_key|api_key/i;

function redactValue(key: string, value: unknown): unknown {
  if (SENSITIVE_KEY.test(key) || SENSITIVE_SUBSTRING.test(key)) {
    return "[REDACTED]";
  }

  if (Array.isArray(value)) {
    return value.map((item, index) => redactValue(String(index), item));
  }

  if (value && typeof value === "object") {
    return redact(value as Record<string, unknown>);
  }

  return value;
}

export function redact(value: unknown): unknown {
  if (value == null) {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => redact(item));
  }

  if (typeof value !== "object") {
    return value;
  }

  const output: Record<string, unknown> = {};
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    output[key] = redactValue(key, nested);
  }
  return output;
}

type LogLevel = "info" | "warn" | "error";

function write(level: LogLevel, message: string, meta?: Record<string, unknown>) {
  const line = {
    level,
    message,
    ts: new Date().toISOString(),
    application: "ISSM College OS",
    ...(meta ? { meta: redact(meta) } : {}),
  };

  if (level === "error") {
    console.error(JSON.stringify(line));
    return;
  }

  if (level === "warn") {
    console.warn(JSON.stringify(line));
    return;
  }

  console.info(JSON.stringify(line));
}

export const logger = {
  info(message: string, meta?: Record<string, unknown>) {
    write("info", message, meta);
  },
  warn(message: string, meta?: Record<string, unknown>) {
    write("warn", message, meta);
  },
  error(message: string, meta?: Record<string, unknown>) {
    write("error", message, meta);
  },
};
