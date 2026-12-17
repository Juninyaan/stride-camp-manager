import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const authorization = request.headers.get("authorization");
  const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : "";
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const telegramToken = process.env.TELEGRAM_BOT_TOKEN;
  const telegramChatId = process.env.TELEGRAM_ADMIN_CHAT_ID?.trim().replace(/^['"]|['"]$/g, "");

  if (!token || !supabaseUrl || !supabaseKey) {
    return NextResponse.json({ error: "Sign in to send Telegram updates." }, { status: 401 });
  }
  if (!telegramToken || !telegramChatId) {
    return NextResponse.json({ error: "Telegram is not configured on the server." }, { status: 503 });
  }

  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: user, error: userError } = await supabase.auth.getUser(token);
  if (userError || !user.user) {
    return NextResponse.json({ error: "Your session is no longer valid." }, { status: 401 });
  }

  const { data: access, error: accessError } = await supabase.rpc("get_staff_access_status");
  if (accessError || !["approved", "super_admin"].includes(String(access))) {
    return NextResponse.json({ error: "Only approved staff can send Telegram updates." }, { status: 403 });
  }

  const telegramResponse = await fetch(`https://api.telegram.org/bot${telegramToken}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      chat_id: telegramChatId,
      text: `✅ Stride Camp Manager connected successfully.\nSent by ${user.user.email ?? "an approved staff member"}.`,
    }),
    cache: "no-store",
  });
  const telegramResult = await telegramResponse.json().catch(() => null) as { ok?: boolean; description?: string } | null;
  if (!telegramResponse.ok || !telegramResult?.ok) {
    const reason = telegramResult?.description?.trim();
    const detail = reason ? `Telegram rejected the message: ${reason}` : "Telegram could not deliver the test message.";
    return NextResponse.json({
      error: `${detail} Configured chat ID: ${telegramChatId}.`,
    }, { status: 502 });
  }

  return NextResponse.json({ ok: true });
}
