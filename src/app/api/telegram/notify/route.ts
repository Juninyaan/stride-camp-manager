import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const events = new Set(["registration_created", "medical_submitted", "medical_reviewed", "payment_updated", "membership_updated", "attendance_saved", "staff_access_reviewed", "client_access_reviewed"]);

function text(value: unknown, fallback = "") {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 160) : fallback;
}

function number(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? String(value) : "0";
}

function names(value: unknown) {
  if (!Array.isArray(value)) return "None";
  const list = value.filter((item): item is string => typeof item === "string" && Boolean(item.trim())).slice(0, 25);
  return list.length ? list.join(", ") : "None";
}

function messageFor(event: string, payload: Record<string, unknown>) {
  switch (event) {
    case "registration_created": return `New registration\nCamp: ${text(payload.campName, "Camp")}`;
    case "medical_submitted": return "New medical intake submitted\nA client submitted a medical form for staff review.";
    case "medical_reviewed": return `Medical intake reviewed\nClient: ${text(payload.clientName, "Client")}\nDecision: ${text(payload.decision, "Updated")}`;
    case "payment_updated": return `Payment updated\nClient: ${text(payload.clientName, "Client")}\nCamp: ${text(payload.campName, "Camp")}\nPeriod: ${text(payload.period, "Camp registration")}\nStatus: ${text(payload.status, "Updated")}`;
    case "membership_updated": return `Client status updated\nClient: ${text(payload.clientName, "Client")}\nCamp: ${text(payload.campName, "Camp")}\nStatus: ${text(payload.status, "Updated")}`;
    case "attendance_saved": return `Attendance saved\nSession: ${text(payload.sessionTitle, "Session")}\nPresent (${number(payload.present)}): ${names(payload.presentNames)}\nAbsent (${number(payload.absent)}): ${names(payload.absentNames)}\nExcused (${number(payload.excused)}): ${names(payload.excusedNames)}${Array.isArray(payload.unmarkedNames) && payload.unmarkedNames.length ? `\nNot marked: ${names(payload.unmarkedNames)}` : ""}`;
    case "staff_access_reviewed": return `Staff access ${text(payload.decision, "updated")}\nAccount: ${text(payload.email, "Staff account")}`;
    case "client_access_reviewed": return `Client portal access ${text(payload.decision, "updated")}\nAccount: ${text(payload.email, "Client account")}`;
    default: return null;
  }
}

export async function POST(request: Request) {
  const authorization = request.headers.get("authorization");
  const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : "";
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const telegramToken = process.env.TELEGRAM_BOT_TOKEN;
  const telegramChatId = process.env.TELEGRAM_ADMIN_CHAT_ID?.trim().replace(/^['"]|['"]$/g, "");
  if (!token || !supabaseUrl || !supabaseKey) return NextResponse.json({ error: "Sign in to send Telegram updates." }, { status: 401 });
  if (!telegramToken || !telegramChatId) return NextResponse.json({ error: "Telegram is not configured on the server." }, { status: 503 });

  let body: { event?: unknown; [key: string]: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid notification payload." }, { status: 400 }); }
  const event = typeof body.event === "string" ? body.event : "";
  if (!events.has(event)) return NextResponse.json({ error: "Unsupported notification event." }, { status: 400 });
  const message = messageFor(event, body);
  if (!message) return NextResponse.json({ error: "Could not build notification." }, { status: 400 });

  const supabase = createClient(supabaseUrl, supabaseKey, { auth: { autoRefreshToken: false, persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data: user, error: userError } = await supabase.auth.getUser(token);
  if (userError || !user.user) return NextResponse.json({ error: "Your session is no longer valid." }, { status: 401 });
  const { data: access, error: accessError } = await supabase.rpc("get_staff_access_status");
  const isStaff = !accessError && ["approved", "super_admin"].includes(String(access));
  if (event === "medical_submitted" ? !isStaff && user.user.user_metadata?.account_type !== "client" : !isStaff) return NextResponse.json({ error: "You are not allowed to send this notification." }, { status: 403 });

  const telegramResponse = await fetch(`https://api.telegram.org/bot${telegramToken}/sendMessage`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chat_id: telegramChatId, text: `Stride Camp Manager\n\n${message}` }), cache: "no-store" });
  const telegramResult = await telegramResponse.json().catch(() => null) as { ok?: boolean; description?: string } | null;
  if (!telegramResponse.ok || !telegramResult?.ok) return NextResponse.json({ error: telegramResult?.description || "Telegram could not deliver the notification." }, { status: 502 });
  return NextResponse.json({ ok: true });
}
