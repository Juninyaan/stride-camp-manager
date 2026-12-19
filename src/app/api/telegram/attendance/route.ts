import { NextResponse } from "next/server";
import { fullName, isTelegramGroupMember, loadTelegramAttendanceSession, loadTelegramAttendanceSessionSummaries, serviceClient, verifyTelegramInitData, type AttendanceStatus } from "@/lib/telegram-attendance";

export const dynamic = "force-dynamic";
type MarksBody = { sessionId?: unknown; marks?: unknown };

async function authorize(request: Request) {
  const verified = verifyTelegramInitData(request.headers.get("x-telegram-init-data") || "", process.env.TELEGRAM_BOT_TOKEN || "");
  if (!verified) return { error: "Open this attendance link from Telegram again." } as const;
  if (!(await isTelegramGroupMember(verified.user.id))) return { error: "Only trainers in the Stride trainer group can mark attendance." } as const;
  const client = serviceClient();
  if (!client) return { error: "The attendance service is not configured." } as const;
  return { client, telegramUser: verified.user } as const;
}

function validStatus(value: unknown): value is AttendanceStatus { return value === "present" || value === "absent" || value === "excused"; }

export async function GET(request: Request) {
  const auth = await authorize(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: 403 });
  const sessionId = new URL(request.url).searchParams.get("session");
  try {
    if (!sessionId) return NextResponse.json({ sessions: await loadTelegramAttendanceSessionSummaries(auth.client) });
    const session = await loadTelegramAttendanceSession(auth.client, sessionId);
    return session ? NextResponse.json({ session }) : NextResponse.json({ error: "This session is unavailable or cancelled." }, { status: 404 });
  }
  catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Could not load attendance." }, { status: 500 }); }
}

export async function POST(request: Request) {
  const auth = await authorize(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: 403 });
  let body: MarksBody;
  try { body = await request.json() as MarksBody; } catch { return NextResponse.json({ error: "Invalid attendance payload." }, { status: 400 }); }
  const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
  const marks = Array.isArray(body.marks) ? body.marks : [];
  if (!sessionId || marks.some((mark) => !mark || typeof mark !== "object" || typeof (mark as { participantId?: unknown }).participantId !== "string" || !validStatus((mark as { status?: unknown }).status))) return NextResponse.json({ error: "Choose a valid status for each client." }, { status: 400 });
  try {
    const session = await loadTelegramAttendanceSession(auth.client, sessionId);
    if (!session) return NextResponse.json({ error: "This session is unavailable or cancelled." }, { status: 404 });
    const now = Date.now(); const startsAt = new Date(session.starts_at).getTime(); const endsAt = new Date(session.ends_at).getTime();
    if (now < startsAt - 60 * 60 * 1000 || now > endsAt + 24 * 60 * 60 * 1000) return NextResponse.json({ error: "Attendance opens 60 minutes before the session and closes 24 hours after it ends." }, { status: 409 });
    const rosterIds = new Set(session.roster.map((person) => person.id)); const uniqueMarks = new Map<string, AttendanceStatus>();
    for (const mark of marks as { participantId: string; status: AttendanceStatus }[]) if (rosterIds.has(mark.participantId)) uniqueMarks.set(mark.participantId, mark.status);
    const rows = [...uniqueMarks.entries()].map(([participant_id, status]) => ({ session_id: sessionId, participant_id, status, marked_by: session.camp.created_by, marked_via: "telegram_mini_app", telegram_user_id: auth.telegramUser.id, telegram_username: auth.telegramUser.username || null, marked_at: new Date().toISOString() }));
    if (rows.length !== session.roster.length) return NextResponse.json({ error: "Mark every client as present, absent, or excused before submitting." }, { status: 400 });
    const result = await auth.client.from("attendance").upsert(rows, { onConflict: "session_id,participant_id" });
    if (result.error) return NextResponse.json({ error: result.error.message }, { status: 500 });
    const sessionResult = await auth.client.from("sessions").update({ status: "completed" }).eq("id", sessionId);
    if (sessionResult.error) return NextResponse.json({ error: `Attendance saved, but the session status could not be updated: ${sessionResult.error.message}` }, { status: 500 });
    const names = (status: AttendanceStatus) => rows.filter((row) => row.status === status).map((row) => fullName(session.roster.find((person) => person.id === row.participant_id) || { first_name: "Client", last_name: null })).join(", ") || "None";
    const token = process.env.TELEGRAM_BOT_TOKEN;
    const chatId = process.env.TELEGRAM_ADMIN_CHAT_ID?.trim().replace(/^['"]|['"]$/g, "");
    if (token && chatId) {
      const message = ["✅ Attendance submitted", `Camp: ${session.camp.name}`, `Session: ${session.title}`, `Date: ${new Date(session.starts_at).toLocaleString("en-MV", { timeZone: "Indian/Maldives", weekday: "short", day: "2-digit", month: "short", hour: "numeric", minute: "2-digit" })}`, `Present (${rows.filter((row) => row.status === "present").length}): ${names("present")}`, `Absent (${rows.filter((row) => row.status === "absent").length}): ${names("absent")}`, `Excused (${rows.filter((row) => row.status === "excused").length}): ${names("excused")}`, `Marked by: ${auth.telegramUser.first_name || "Trainer"}${auth.telegramUser.username ? ` (@${auth.telegramUser.username})` : ""}`].join("\n");
      await fetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chat_id: chatId, text: message }), cache: "no-store" }).catch(() => null);
    }
    return NextResponse.json({ ok: true, marked: rows.length });
  } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Could not save attendance." }, { status: 500 }); }
}
