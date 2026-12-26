/** Staff-facing delivery failure text. Keeps readable provider messages. */
export function staffDeliveryErrorText(
  category?: string | null,
  message?: string | null,
): string | null {
  const rawCategory = category?.trim() ?? "";
  const rawMessage = message?.trim() ?? "";
  if (!rawCategory && !rawMessage) return null;

  const looksTechnical =
    !rawMessage ||
    /api[_-]?key|bearer\s|stack|password|authorization|process\.env|NEXT_PUBLIC_|ECONN|ETIMEDOUT|supabase|migration/i.test(
      rawMessage,
    ) ||
    rawMessage.startsWith("{") ||
    rawMessage.startsWith("[") ||
    rawMessage.length > 180;

  const readable = looksTechnical ? null : rawMessage.slice(0, 180);
  if (readable) return readable;
  if (rawCategory && !/^[A-Z0-9_]+$/.test(rawCategory)) return rawCategory;
  return "This message could not be delivered.";
}
