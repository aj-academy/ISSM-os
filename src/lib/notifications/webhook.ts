import { createHmac, timingSafeEqual } from "node:crypto";

export function verifySvixSignature(input: {
  secret: string;
  payload: string;
  svixId: string;
  svixTimestamp: string;
  svixSignature: string;
}) {
  if (!input.secret || !input.svixId || !input.svixTimestamp || !input.svixSignature) {
    return false;
  }
  const secret = input.secret.startsWith("whsec_")
    ? Buffer.from(input.secret.slice(6), "base64")
    : Buffer.from(input.secret);
  const signed = `${input.svixId}.${input.svixTimestamp}.${input.payload}`;
  const digest = createHmac("sha256", secret).update(signed).digest("base64");
  const expected = `v1,${digest}`;
  return input.svixSignature.split(" ").some((item) => safeEqual(item.trim(), expected));
}

function safeEqual(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
