import { NextResponse } from "next/server";
import { applyResendWebhook, verifyResendWebhook } from "@/server/services/email/webhook";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const payload = await request.text();
  if (!verifyResendWebhook(request.headers, payload)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  let parsed: { type?: string; data?: { email_id?: string; bounce?: { type?: string } } };
  try {
    parsed = JSON.parse(payload) as typeof parsed;
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  await applyResendWebhook(parsed);
  return NextResponse.json({ ok: true });
}
