import { NextResponse } from "next/server";
import { serviceClient } from "@/lib/telegram-attendance";

export const dynamic = "force-dynamic";
function displayDate(value: string) { return new Date(value).toLocaleString("en-MV", { timeZone: "Indian/Maldives", weekday: "short", day: "2-digit", month: "short", hour: "numeric", minute: "2-digit" }); }
function miniAppUrl() {
  const username = process.env.TELEGRAM_BOT_USERNAME?.replace(/^@/, "").trim();
  const shortName = process.env.TELEGRAM_MINI_APP_SHORT_NAME?.trim();
  if (!username) return "";

  // A named Mini App uses /<short-name>. If no short name is configured,
  // use the bot's Main Mini App, which Telegram opens with startapp data.
  return shortName ? `https://t.me/${username}/${shortName}` : `https://t.me/${username}?startapp`;
}
export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET; const authorization = request.headers.get("authorization");
  if (!cronSecret || authorization !== `Bearer ${cronSecret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const token = process.env.TELEGRAM_BOT_TOKEN; const chatId = process.env.TELEGRAM_ADMIN_CHAT_ID?.trim().replace(/^['"]|['"]$/g, ""); const client = serviceClient();
  if (!token || !chatId || !client) return NextResponse.json({ error: "Telegram reminder service is not configured." }, { status: 503 });
  const now = new Date(); const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: "Indian/Maldives", year: "numeric", month: "2-digit", day: "2-digit" }).format(now); const from = new Date(`${dayKey}T00:00:00+05:00`).toISOString(); const to = new Date(new Date(`${dayKey}T00:00:00+05:00`).getTime() + 24 * 60 * 60 * 1000).toISOString();
  const sessionsResult = await client.from("sessions").select("id, camp_id, title, starts_at, ends_at, status, location").eq("status", "scheduled").gte("starts_at", from).lt("starts_at", to).order("starts_at", { ascending: true });
  if (sessionsResult.error) return NextResponse.json({ error: sessionsResult.error.message }, { status: 500 });
  let sent = 0;
  for (const session of sessionsResult.data ?? []) {
    const claim = await client.from("telegram_session_reminders").insert({ session_id: session.id, reminder_type: "daily_session" }).select("id").maybeSingle();
    if (claim.error || !claim.data) continue;
    const campResult = await client.from("camps").select("name").eq("id", session.camp_id).maybeSingle(); const campName = campResult.data?.name || "Camp";
    const message = ["⏱ Attendance reminder", `Camp: ${campName}`, `Session: ${session.title}`, `Starts: ${displayDate(session.starts_at)}`, session.location ? `Location: ${session.location}` : "", "Please mark each client as present, absent, or excused."].filter(Boolean).join("\n");
    const dailyMessage = message.replace("Attendance reminder", "Today's scheduled session");
    const payload: Record<string, unknown> = { chat_id: chatId, text: dailyMessage }; const url = miniAppUrl(); if (url) payload.reply_markup = { inline_keyboard: [[{ text: "Open today's attendance", url }]] };
    const telegramResponse = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload), cache: "no-store" });
    const telegramResult = await telegramResponse.json().catch(() => null) as { ok?: boolean; result?: { message_id?: number } } | null;
    if (!telegramResponse.ok || !telegramResult?.ok) { await client.from("telegram_session_reminders").delete().eq("id", claim.data.id); continue; }
    await client.from("telegram_session_reminders").update({ telegram_message_id: String(telegramResult.result?.message_id || "") }).eq("id", claim.data.id); sent += 1;
  }
  return NextResponse.json({ ok: true, found: sessionsResult.data?.length || 0, sent });
}
