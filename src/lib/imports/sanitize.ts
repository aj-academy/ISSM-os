const SECRET_KEY = /password|passwd|secret|token|otp|invite/i;

export function sanitizeImportRaw(row: Record<string, string>) {
  const next: Record<string, string> = {};
  for (const [key, value] of Object.entries(row)) {
    if (SECRET_KEY.test(key)) {
      continue;
    }
    next[key] = value;
  }
  return next;
}

export function hasPasswordLikeKey(row: Record<string, unknown>) {
  return Object.keys(row).some((key) => SECRET_KEY.test(key));
}
