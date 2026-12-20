import { createHmac, timingSafeEqual } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

type TelegramUser = { id: number; username?: string; first_name?: string; last_name?: string };
type TelegramInitData = { user: TelegramUser; authDate: number };

export type AttendanceStatus = "present" | "absent" | "excused";
export type TelegramRosterPerson = { id: string; first_name: string; last_name: string | null; phone: string | null };
export type TelegramAttendanceSession = {
  id: string; title: string; starts_at: string; ends_at: string; location: string | null;
  camp: { id: string; name: string; created_by: string };
  roster: TelegramRosterPerson[];
  attendance: { participant_id: string; status: AttendanceStatus }[];
};
export type TelegramAttendanceSessionSummary = Pick<TelegramAttendanceSession, "id" | "title" | "starts_at" | "ends_at" | "location" | "camp">;

export function serviceClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

export function verifyTelegramInitData(raw: string, botToken: string): TelegramInitData | null {
  if (!raw || !botToken) return null;
  const params = new URLSearchParams(raw);
  const hash = params.get("hash");
  const authDate = Number(params.get("auth_date"));
  if (!hash || !Number.isInteger(authDate) || Math.abs(Math.floor(Date.now() / 1000) - authDate) > 24 * 60 * 60) return null;
  const dataCheckString = [...params.entries()].filter(([key]) => key !== "hash").sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => `${key}=${value}`).join("\n");
  const secretKey = createHmac("sha256", "WebAppData").update(botToken).digest();
  const expectedBuffer = Buffer.from(createHmac("sha256", secretKey).update(dataCheckString).digest("hex"), "hex");
  const actualBuffer = Buffer.from(hash, "hex");
  if (expectedBuffer.length !== actualBuffer.length || !timingSafeEqual(expectedBuffer, actualBuffer)) return null;
  let user: TelegramUser;
  try { user = JSON.parse(params.get("user") || "null") as TelegramUser; } catch { return null; }
  if (!user || !Number.isInteger(user.id)) return null;
  return { user, authDate };
}

export async function isTelegramGroupMember(userId: number) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_ADMIN_CHAT_ID?.trim().replace(/^['"]|['"]$/g, "");
  if (!token || !chatId) return false;
  const response = await fetch(`https://api.telegram.org/bot${token}/getChatMember?chat_id=${encodeURIComponent(chatId)}&user_id=${userId}`, { cache: "no-store" });
  const result = await response.json().catch(() => null) as { ok?: boolean; result?: { status?: string } } | null;
  return Boolean(result?.ok && result.result && ["creator", "administrator", "member"].includes(result.result.status || ""));
}

export async function loadTelegramAttendanceSession(client: SupabaseClient, sessionId: string): Promise<TelegramAttendanceSession | null> {
  const sessionResult = await client.from("sessions").select("id, camp_id, title, starts_at, ends_at, location, status").eq("id", sessionId).maybeSingle();
  if (sessionResult.error || !sessionResult.data || sessionResult.data.status === "cancelled") return null;
  const campResult = await client.from("camps").select("id, name, created_by").eq("id", sessionResult.data.camp_id).maybeSingle();
  if (campResult.error || !campResult.data) return null;
  const registrationsResult = await client.from("camp_registrations").select("participant_id").eq("camp_id", sessionResult.data.camp_id).eq("status", "registered").eq("membership_status", "active");
  if (registrationsResult.error) throw registrationsResult.error;
  const ids = (registrationsResult.data ?? []).map((row) => row.participant_id);
  const peopleResult = ids.length ? await client.from("participants").select("id, first_name, last_name, phone").in("id", ids).is("archived_at", null).order("first_name", { ascending: true }) : { data: [], error: null };
  if (peopleResult.error) throw peopleResult.error;
  const attendanceResult = await client.from("attendance").select("participant_id, status").eq("session_id", sessionId);
  if (attendanceResult.error) throw attendanceResult.error;
  return { id: sessionResult.data.id, title: sessionResult.data.title, starts_at: sessionResult.data.starts_at, ends_at: sessionResult.data.ends_at, location: sessionResult.data.location, camp: campResult.data, roster: (peopleResult.data ?? []) as TelegramRosterPerson[], attendance: (attendanceResult.data ?? []) as { participant_id: string; status: AttendanceStatus }[] };
}

export async function loadTelegramAttendanceSessionSummaries(client: SupabaseClient): Promise<TelegramAttendanceSessionSummary[]> {
  const now = new Date();
  const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: "Indian/Maldives", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const from = new Date(`${dayKey}T00:00:00+05:00`).toISOString();
  const to = new Date(new Date(`${dayKey}T00:00:00+05:00`).getTime() + 24 * 60 * 60 * 1000).toISOString();
  const sessionsResult = await client.from("sessions").select("id, camp_id, title, starts_at, ends_at, location, status").in("status", ["scheduled", "completed"]).gte("starts_at", from).lt("starts_at", to).order("starts_at", { ascending: true });
  if (sessionsResult.error) throw sessionsResult.error;
  const sessions = sessionsResult.data ?? [];
  if (!sessions.length) return [];
  const campIds = [...new Set(sessions.map((session) => session.camp_id))];
  const campsResult = await client.from("camps").select("id, name, created_by").in("id", campIds);
  if (campsResult.error) throw campsResult.error;
  const camps = new Map((campsResult.data ?? []).map((camp) => [camp.id, camp]));
  return sessions.flatMap((session) => {
    const camp = camps.get(session.camp_id);
    return camp ? [{ id: session.id, title: session.title, starts_at: session.starts_at, ends_at: session.ends_at, location: session.location, camp }] : [];
  });
}

export function fullName(person: Pick<TelegramRosterPerson, "first_name" | "last_name">) { return [person.first_name, person.last_name].filter(Boolean).join(" "); }
