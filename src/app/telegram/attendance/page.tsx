"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, LoaderCircle, UsersRound } from "lucide-react";
import type { AttendanceStatus, TelegramAttendanceSession, TelegramAttendanceSessionSummary } from "@/lib/telegram-attendance";
import { TelegramActionPlan } from "@/components/telegram-action-plan";

declare global { interface Window { Telegram?: { WebApp?: { initData: string; initDataUnsafe?: { start_param?: string }; ready: () => void; expand: () => void } } } }

const options: { value: AttendanceStatus; label: string }[] = [
  { value: "present", label: "Present" }, { value: "absent", label: "Absent" }, { value: "excused", label: "Excused" },
];
const dateTime = (value: string) => new Date(value).toLocaleString(undefined, { weekday: "short", day: "2-digit", month: "short", hour: "numeric", minute: "2-digit" });
const fullName = (person: { first_name: string; last_name: string | null }) => [person.first_name, person.last_name].filter(Boolean).join(" ");
const telegramInitData = () => {
  const sdkData = window.Telegram?.WebApp?.initData || "";
  if (sdkData) return sdkData;
  const hash = window.location.hash.startsWith("#") ? window.location.hash.slice(1) : window.location.hash;
  return new URLSearchParams(hash).get("tgWebAppData") || "";
};

export default function TelegramAttendancePage() {
  const [miniView, setMiniView] = useState<"attendance" | "actions">(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("view") === "actions" ? "actions" : "attendance");
  const [data, setData] = useState<TelegramAttendanceSession | null>(null);
  const [availableSessions, setAvailableSessions] = useState<TelegramAttendanceSessionSummary[]>([]);
  const [marks, setMarks] = useState<Record<string, AttendanceStatus>>({});
  const [loading, setLoading] = useState(true); const [saving, setSaving] = useState(false); const [error, setError] = useState(""); const [notice, setNotice] = useState(""); const [sessionId, setSessionId] = useState("");

  useEffect(() => { const params = new URLSearchParams(window.location.search); const startParam = params.get("startapp") || window.Telegram?.WebApp?.initDataUnsafe?.start_param || ""; setMiniView(params.get("view") === "actions" || startParam === "actions" ? "actions" : "attendance"); setSessionId(params.get("session") || (startParam === "actions" ? "" : startParam)); }, []);
  useEffect(() => { if (miniView === "actions") setLoading(false); }, [miniView]);
  useEffect(() => {
    if (!loading) return;
    const timeout = window.setTimeout(() => {
      setLoading(false);
      setError("The attendance service took too long to respond. Please close and reopen the Mini App.");
    }, 15000);
    return () => window.clearTimeout(timeout);
  }, [loading]);

  async function load() {
    if (!sessionId) { setError("This attendance link is missing its session."); setLoading(false); return; }
    let initData = telegramInitData();
    for (let attempt = 0; !initData && attempt < 20; attempt += 1) {
      await new Promise((resolve) => window.setTimeout(resolve, 250));
      initData = telegramInitData();
    }
    if (!initData) { setError("Telegram did not provide Mini App identity data. Close this window and reopen the link from Telegram."); setLoading(false); return; }
    window.Telegram?.WebApp?.ready(); window.Telegram?.WebApp?.expand();
    const controller = new AbortController();
    const requestTimeout = window.setTimeout(() => controller.abort(), 10000);
    const response = await fetch(`/api/telegram/attendance?session=${encodeURIComponent(sessionId)}`, { headers: { "x-telegram-init-data": initData }, cache: "no-store", signal: controller.signal }).catch(() => null);
    window.clearTimeout(requestTimeout);
    if (!response) { setError("Could not connect to the attendance service. Please close and reopen the Mini App."); setLoading(false); return; }
    const result = await response.json().catch(() => null) as { session?: TelegramAttendanceSession; error?: string } | null;
    if (!response.ok || !result?.session) { setError(result?.error || "Could not load this session."); setLoading(false); return; }
    setData(result.session); setMarks(Object.fromEntries(result.session.attendance.map((item) => [item.participant_id, item.status]))); setLoading(false);
  }
  async function loadAvailableSessions() {
    let initData = telegramInitData();
    for (let attempt = 0; !initData && attempt < 20; attempt += 1) {
      await new Promise((resolve) => window.setTimeout(resolve, 250));
      initData = telegramInitData();
    }
    if (!initData) { setError("Telegram did not provide Mini App identity data. Close this window and reopen the link from Telegram."); setLoading(false); return; }
    window.Telegram?.WebApp?.ready(); window.Telegram?.WebApp?.expand();
    const response = await fetch("/api/telegram/attendance", { headers: { "x-telegram-init-data": initData }, cache: "no-store" });
    const result = await response.json().catch(() => null) as { sessions?: TelegramAttendanceSessionSummary[]; error?: string } | null;
    if (!response.ok) { setError(result?.error || "Could not load available sessions."); setLoading(false); return; }
    setAvailableSessions(result?.sessions || []); setLoading(false);
  }
  useEffect(() => { if (miniView === "actions") return; if (sessionId) void load(); else void loadAvailableSessions(); }, [miniView, sessionId]);

  const counts = useMemo(() => Object.values(marks).reduce((result, status) => ({ ...result, [status]: result[status] + 1 }), { present: 0, absent: 0, excused: 0 }), [marks]);
  function markAll(status: AttendanceStatus) { if (data) setMarks(Object.fromEntries(data.roster.map((person) => [person.id, status]))); }
  async function submit() {
    if (!data) return;
    if (Object.keys(marks).length !== data.roster.length) { setError("Mark every client before submitting."); return; }
    setSaving(true); setError(""); setNotice("");
    const response = await fetch("/api/telegram/attendance", { method: "POST", headers: { "content-type": "application/json", "x-telegram-init-data": telegramInitData() }, body: JSON.stringify({ sessionId: data.id, marks: Object.entries(marks).map(([participantId, status]) => ({ participantId, status })) }) });
    const result = await response.json().catch(() => null) as { error?: string; marked?: number } | null; setSaving(false);
    if (!response.ok) { setError(result?.error || "Could not save attendance."); return; }
    setNotice(`Attendance submitted for ${result?.marked || data.roster.length} clients.`);
  }

  if (miniView === "actions") return <main className="telegram-attendance-page"><div className="telegram-attendance-card"><div className="telegram-brand"><span className="brand-mark">S</span><span>stride<span>camp</span></span></div><TelegramActionPlan getInitData={telegramInitData} onBack={() => setMiniView("attendance")} /></div></main>;
  return <main className="telegram-attendance-page"><div className="telegram-attendance-card">
    <div className="telegram-brand"><span className="brand-mark">S</span><span>stride<span>camp</span></span><button className="telegram-mini-action-link" onClick={() => setMiniView("actions")} type="button">Action plan</button></div>
    {loading ? <div className="telegram-state"><LoaderCircle className="telegram-spin" size={22} />Loading session…</div> : error && !data ? <div className="telegram-state telegram-error">{error}</div> : data ? <>
      <div className="telegram-session-heading"><p className="eyebrow">ATTENDANCE CHECK-IN</p><h1>{data.camp.name}</h1><h2>{data.title}</h2><p>{dateTime(data.starts_at)}{data.location ? ` · ${data.location}` : ""}</p></div>
      <div className="telegram-summary"><span><UsersRound size={16} />{data.roster.length} clients</span><span><Check size={16} />{counts.present} present</span></div>
      <div className="telegram-bulk-actions"><button type="button" onClick={() => markAll("present")}>Mark all present</button><button type="button" onClick={() => markAll("absent")}>Mark all absent</button></div>
      <div className="telegram-roster">{data.roster.map((person) => <div className="telegram-roster-row" key={person.id}><div><strong>{fullName(person)}</strong>{person.phone ? <small>{person.phone}</small> : null}</div><div className="telegram-status-options">{options.map((option) => <button key={option.value} type="button" aria-pressed={marks[person.id] === option.value} className={marks[person.id] === option.value ? `is-${option.value}` : ""} onClick={() => setMarks((current) => ({ ...current, [person.id]: option.value }))}>{option.label}</button>)}</div></div>)}</div>
      {error && <p className="telegram-inline-error">{error}</p>}{notice && <p className="telegram-inline-success">{notice}</p>}<button className="telegram-submit" disabled={saving} onClick={() => void submit()} type="button">{saving ? "Submitting…" : "Submit attendance"}</button>
    </> : <div className="telegram-session-picker"><p className="eyebrow">TODAY'S SESSIONS</p><h1>Choose a session</h1><p>All sessions allocated for today are shown here. Select one to mark attendance.</p>{availableSessions.length ? availableSessions.map((session) => <button className="telegram-session-option" key={session.id} onClick={() => { setError(""); setLoading(true); setSessionId(session.id); }} type="button"><strong>{session.camp.name}</strong><span>{session.title}</span><small>{new Date(session.starts_at).getTime() <= Date.now() ? "Started / in progress" : `Starts ${dateTime(session.starts_at)}`}{session.location ? ` Â· ${session.location}` : ""}</small></button>) : <p className="telegram-state">No sessions are allocated for today.</p>}</div>}
  </div></main>;
}
