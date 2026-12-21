"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, Filter } from "lucide-react";
import { CampWorkspace } from "@/components/camp-workspace";
import { useSupabase } from "@/lib/supabase-context";
import { formatTime, localDate, sortSessions, toIso, type CampSession, type SessionStatus } from "@/lib/camp-model";
import { monthDates } from "@/lib/monthly-scheduling";

export default function CampSessionsPage() {
  const { client, session } = useSupabase();
  const [expandedDay, setExpandedDay] = useState("");
  const [completedSessionIds, setCompletedSessionIds] = useState<string[]>([]);
  const [dayActionBusy, setDayActionBusy] = useState(false);
  const [dayActionNotice, setDayActionNotice] = useState("");
  const [sessionOverrides, setSessionOverrides] = useState<Record<string, Partial<CampSession>>>({});
  const [createdSessions, setCreatedSessions] = useState<CampSession[]>([]);
  const [deletedSessionIds, setDeletedSessionIds] = useState<string[]>([]);
  const [dayModal, setDayModal] = useState("");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editorDraft, setEditorDraft] = useState({ campId: "", title: "", date: "", startTime: "20:00", endTime: "21:00", status: "scheduled" as SessionStatus });
  const [rescheduleSessionId, setRescheduleSessionId] = useState<string | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState("");
  const [modalError, setModalError] = useState("");
  useEffect(() => {
    // The calendar selection is local UI state; keep the day management modal in sync with it.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDayModal(expandedDay);
    setRescheduleSessionId(null);
    setEditorOpen(false);
  }, [expandedDay]);

  return <CampWorkspace allowAllCamps section="sessions" title="Sessions & calendar" description="Start with the monthly schedule. Select a session to open its details and attendance action.">
    {({ data, camp }) => {
      const query = typeof window === "undefined" ? new URLSearchParams() : new URLSearchParams(window.location.search);
      const allCampsSelected = !query.get("camp") || query.get("camp") === "all";
      const requestedMonth = query.get("month") ?? camp.startDate.slice(0, 7);
      const status = query.get("status") ?? "all";
      const selectedDay = expandedDay || query.get("day") || "";
      const allSessions = sortSessions([...data.sessions.filter((item) => (allCampsSelected || item.campId === camp.id) && !deletedSessionIds.includes(item.id)).map((item) => ({ ...item, ...sessionOverrides[item.id], ...(completedSessionIds.includes(item.id) ? { status: "completed" as const } : {}) })), ...createdSessions.filter((item) => allCampsSelected || item.campId === camp.id)]);
      const sessions = allSessions.filter((item) => status === "all" || item.status === status);
      const days = monthDates(requestedMonth);
      const firstDayOffset = (new Date(`${days[0]}T12:00:00`).getDay() + 6) % 7;
      const cells = [...Array(firstDayOffset).fill(null), ...days];
      const monthLabel = new Date(`${requestedMonth}-01T12:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" });
      const shiftMonth = (amount: number) => { const next = new Date(`${requestedMonth}-01T12:00:00`); next.setMonth(next.getMonth() + amount); return localDate(next).slice(0, 7); };
      const buildUrl = (overrides: Record<string, string>) => { const next = new URLSearchParams(query); Object.entries(overrides).forEach(([key, value]) => value ? next.set(key, value) : next.delete(key)); return `/camps/sessions?camp=${allCampsSelected ? "all" : camp.id}&${next.toString()}`; };
      const campName = (campId: string) => data.camps.find((item) => item.id === campId)?.name ?? "Camp";
      const campColor = (campId: string) => (["mint", "peach", "lavender"] as const)[Math.max(0, data.camps.findIndex((item) => item.id === campId)) % 3];
      const modalSessions = allSessions.filter((item) => item.date === dayModal);
      const openEditor = (item?: CampSession) => { setModalError(""); setEditorOpen(true); setEditingSessionId(item?.id ?? null); setEditorDraft(item ? { campId: item.campId, title: item.title, date: item.date, startTime: item.startTime, endTime: item.endTime, status: item.status } : { campId: allCampsSelected ? (data.camps.find((current) => !current.archivedAt)?.id ?? camp.id) : camp.id, title: "", date: dayModal, startTime: "20:00", endTime: "21:00", status: "scheduled" }); };
      async function saveEditor() {
        if (!editorDraft.title.trim() || !editorDraft.date || !editorDraft.startTime || !editorDraft.endTime) { setModalError("Complete the session title, date, and times."); return; }
        setDayActionBusy(true); setModalError("");
        const existing = editingSessionId ? allSessions.find((item) => item.id === editingSessionId) : undefined;
        const values = { camp_id: editorDraft.campId, title: editorDraft.title.trim(), starts_at: toIso(editorDraft.date, editorDraft.startTime), ends_at: toIso(editorDraft.date, editorDraft.endTime), status: editorDraft.status };
        if (client && session) {
          const result = existing ? await client.from("sessions").update(values).eq("id", existing.id) : await client.from("sessions").insert(values).select("id").single();
          if (result.error) { setModalError(result.error.message); setDayActionBusy(false); return; }
          if (!existing && result.data) {
            setCreatedSessions((current) => [...current, { id: result.data.id, campId: editorDraft.campId, title: editorDraft.title.trim(), date: editorDraft.date, startTime: editorDraft.startTime, endTime: editorDraft.endTime, status: editorDraft.status, cancelReason: "" }]);
          }
        }
        if (existing) setSessionOverrides((current) => ({ ...current, [existing.id]: { campId: editorDraft.campId, title: editorDraft.title.trim(), date: editorDraft.date, startTime: editorDraft.startTime, endTime: editorDraft.endTime, status: editorDraft.status } }));
        if (!existing && !(client && session)) setCreatedSessions((current) => [...current, { id: crypto.randomUUID(), campId: editorDraft.campId, title: editorDraft.title.trim(), date: editorDraft.date, startTime: editorDraft.startTime, endTime: editorDraft.endTime, status: editorDraft.status, cancelReason: "" }]);
        setEditingSessionId(null); setEditorOpen(false); setDayActionBusy(false); setDayActionNotice(existing ? "Session updated." : "Session added.");
      }
      async function deleteSession(item: CampSession) {
        if (!window.confirm(`Delete “${item.title}”? This cannot be undone.`)) return;
        setDayActionBusy(true); setModalError("");
        if (client && session) { const result = await client.from("sessions").delete().eq("id", item.id); if (result.error) { setModalError(result.error.message); setDayActionBusy(false); return; } }
        setDeletedSessionIds((current) => [...current, item.id]); setDayActionBusy(false); setDayActionNotice("Session deleted.");
      }
      async function changeStatus(item: CampSession, nextStatus: SessionStatus) {
        if (nextStatus === "rescheduled") { setRescheduleSessionId(item.id); setRescheduleDate(item.date); return; }
        setDayActionBusy(true); setModalError("");
        if (client && session) { const result = await client.from("sessions").update({ status: nextStatus }).eq("id", item.id); if (result.error) { setModalError(result.error.message); setDayActionBusy(false); return; } }
        setSessionOverrides((current) => ({ ...current, [item.id]: { ...current[item.id], status: nextStatus } })); setDayActionBusy(false); setDayActionNotice(`Session marked ${nextStatus}.`);
      }
      async function moveSession(item: CampSession) {
        if (!rescheduleDate) { setModalError("Choose the new date before moving the session."); return; }
        setDayActionBusy(true); setModalError("");
        if (client && session) { const result = await client.from("sessions").update({ status: "rescheduled", starts_at: toIso(rescheduleDate, item.startTime), ends_at: toIso(rescheduleDate, item.endTime), cancel_reason: null }).eq("id", item.id); if (result.error) { setModalError(result.error.message); setDayActionBusy(false); return; } }
        setSessionOverrides((current) => ({ ...current, [item.id]: { ...current[item.id], date: rescheduleDate, status: "rescheduled" } })); setRescheduleSessionId(null); setDayActionBusy(false); setDayActionNotice("Session rescheduled.");
      }
      async function markDayCompleted(day: string) {
        const daySessions = allSessions.filter((item) => item.date === day && item.status !== "cancelled" && item.status !== "completed");
        if (!daySessions.length || dayActionBusy) return;
        setDayActionBusy(true);
        setDayActionNotice("");
        if (client && session) {
          const result = await client.from("sessions").update({ status: "completed" }).in("id", daySessions.map((item) => item.id));
          if (result.error) {
            setDayActionNotice(`Could not complete the day: ${result.error.message}`);
            setDayActionBusy(false);
            return;
          }
        }
        setCompletedSessionIds((current) => [...new Set([...current, ...daySessions.map((item) => item.id)])]);
        setDayActionNotice(`${daySessions.length} session${daySessions.length === 1 ? "" : "s"} marked completed.`);
        setDayActionBusy(false);
      }
      return <>
        <section className="stats-grid module-stats" aria-label="Session summary"><article className="stat-card"><div className="stat-top"><span>This month</span><span className="stat-icon stat-icon-mint"><CalendarDays size={17} /></span></div><div className="stat-value">{allSessions.filter((item) => item.date.startsWith(requestedMonth)).length}</div><p className="stat-foot">Sessions in {monthLabel}</p></article><article className="stat-card"><div className="stat-top"><span>Upcoming</span><span className="stat-icon stat-icon-peach"><Clock3 size={17} /></span></div><div className="stat-value">{allSessions.filter((item) => item.status === "scheduled").length}</div><p className="stat-foot">Scheduled for this camp</p></article><article className="stat-card"><div className="stat-top"><span>Completed</span><span className="stat-icon stat-icon-lavender"><Filter size={17} /></span></div><div className="stat-value">{allSessions.filter((item) => item.status === "completed").length}</div><p className="stat-foot">Attendance can be updated</p></article></section>
        <section className="panel camp-calendar-panel"><div className="panel-heading"><div><p className="eyebrow">SESSION CALENDAR</p><h2>{allCampsSelected ? "All camps" : camp.name}</h2><p>Each day shows a quick summary. Select a day to reveal its individual sessions.</p></div><CalendarDays size={18} /></div><div className="camp-calendar-filters"><label>View<select value={status} onChange={(event) => { window.location.href = buildUrl({ status: event.target.value }); }}><option value="all">All sessions</option><option value="scheduled">Scheduled</option><option value="completed">Completed</option><option value="rescheduled">Rescheduled</option><option value="cancelled">Cancelled</option></select></label><button className={`filter-chip ${!selectedDay ? "filter-chip-active" : ""}`} onClick={() => { setExpandedDay(""); setDayActionNotice(""); }} type="button">Whole month</button>{selectedDay && <button className="filter-chip filter-chip-active" onClick={() => { setExpandedDay(""); setDayActionNotice(""); }} type="button">Day {selectedDay.slice(-2)} ×</button>}</div>{selectedDay && <div className="camp-calendar-day-actions"><strong>Day {selectedDay.slice(-2)} details</strong><button className="primary-button small-button" disabled={dayActionBusy || !sessions.some((item) => item.date === selectedDay && item.status !== "cancelled" && item.status !== "completed")} onClick={() => void markDayCompleted(selectedDay)} type="button">{dayActionBusy ? "Saving…" : "Mark day completed"}</button>{dayActionNotice && <span className="camp-calendar-action-note">{dayActionNotice}</span>}</div>}<div className="camp-calendar-toolbar"><Link className="icon-button" href={buildUrl({ month: shiftMonth(-1), day: "" })} aria-label="Previous month"><ChevronLeft size={17} /></Link><strong>{monthLabel}</strong><Link className="icon-button" href={buildUrl({ month: shiftMonth(1), day: "" })} aria-label="Next month"><ChevronRight size={17} /></Link></div><div className="camp-calendar-grid">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => <span className="camp-calendar-weekday" key={day}>{day}</span>)}{cells.map((day, index) => { const allDaySessions = day ? sessions.filter((session) => session.date === day) : []; const daySessions = selectedDay === day ? allDaySessions : []; const scheduled = allDaySessions.filter((session) => session.status === "scheduled").length; const completed = allDaySessions.filter((session) => session.status === "completed").length; const rescheduled = allDaySessions.filter((session) => session.status === "rescheduled").length; const cancelled = allDaySessions.filter((session) => session.status === "cancelled").length; return <div className={`camp-calendar-day ${day ? "" : "camp-calendar-day-empty"} ${selectedDay === day ? "camp-calendar-day-selected" : ""}`} key={`${day ?? "empty"}-${index}`}>{day && <><button className="camp-calendar-day-number" onClick={() => { setExpandedDay(selectedDay === day ? "" : day); setDayActionNotice(""); }} type="button">{Number(day.slice(-2))}</button>{selectedDay === day ? daySessions.map((session) => { const marked = data.attendance.some((record) => record.sessionId === session.id); return <Link className={`camp-calendar-session session-${session.status} ${marked ? "session-marked" : "session-unmarked"} camp-color-${campColor(session.campId)}`} href={`/camps/sessions/${session.id}?camp=${session.campId}`} key={session.id}><strong>{session.title}</strong><small>{campName(session.campId)} · {formatTime(session.startTime).time} {formatTime(session.startTime).period}</small><em>{session.status === "scheduled" && !marked ? "Unmarked" : session.status}</em></Link>; }) : <div className="camp-calendar-summary">{allDaySessions.length === 0 ? <span className="calendar-summary-empty">No sessions</span> : <>{scheduled > 0 && <span className="calendar-summary-scheduled">{scheduled} scheduled</span>}{completed > 0 && <span className="calendar-summary-completed">{completed} completed</span>}{rescheduled > 0 && <span className="calendar-summary-rescheduled">{rescheduled} rescheduled</span>}{cancelled > 0 && <span className="calendar-summary-cancelled">{cancelled} cancelled</span>}</>}</div>}</>}</div>; })}</div>{sessions.length === 0 && <div className="empty-state">No sessions match these filters.</div>}</section>
        {dayModal && <section className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="day-session-modal-title"><div className="camp-modal camp-day-modal"><div className="modal-heading"><div><p className="eyebrow">DAY SCHEDULE</p><h2 id="day-session-modal-title">{new Date(`${dayModal}T12:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</h2><p>{modalSessions.length ? `${modalSessions.length} session${modalSessions.length === 1 ? "" : "s"} on this day.` : "No sessions scheduled yet."}</p></div><button className="icon-button" type="button" onClick={() => { setDayModal(""); setExpandedDay(""); setEditorOpen(false); setRescheduleSessionId(null); }} aria-label="Close day schedule">×</button></div><div className="modal-actions"><button className="primary-button" type="button" onClick={() => openEditor()}>Add session</button>{dayActionNotice && <span className="camp-calendar-action-note">{dayActionNotice}</span>}</div><div className="session-management-list">{modalSessions.map((item) => <article className="session-management-row" key={item.id}><div className="session-management-main"><strong>{item.title}</strong><span>{campName(item.campId)} · {formatTime(item.startTime).time} {formatTime(item.startTime).period}</span></div><div className="session-management-controls"><label className="sr-only" htmlFor={`status-${item.id}`}>Status for {item.title}</label><select id={`status-${item.id}`} value={item.status} disabled={dayActionBusy} onChange={(event) => void changeStatus(item, event.target.value as SessionStatus)}><option value="scheduled">Scheduled</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option><option value="rescheduled">Reschedule</option></select><button className="secondary-button small-button" type="button" disabled={dayActionBusy} onClick={() => openEditor(item)}>Edit</button><button className="danger-button small-button" type="button" disabled={dayActionBusy} onClick={() => void deleteSession(item)}>Delete</button></div>{rescheduleSessionId === item.id && <div className="session-reschedule-controls"><label>Move to<input type="date" value={rescheduleDate} onChange={(event) => setRescheduleDate(event.target.value)} /></label><button className="primary-button small-button" type="button" disabled={dayActionBusy} onClick={() => void moveSession(item)}>Move session</button></div>}</article>)}</div>{editorOpen && <div className="camp-form session-editor"><div className="modal-heading"><div><p className="eyebrow">{editingSessionId ? "EDIT SESSION" : "NEW SESSION"}</p><h3>{editingSessionId ? "Edit session details" : "Add a session"}</h3></div></div><label>Camp<select value={editorDraft.campId} onChange={(event) => setEditorDraft((current) => ({ ...current, campId: event.target.value }))}>{data.camps.filter((item) => !item.archivedAt).map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label><label>Session title<input value={editorDraft.title} onChange={(event) => setEditorDraft((current) => ({ ...current, title: event.target.value }))} placeholder="Regular class" /></label><div className="form-grid"><label>Date<input type="date" value={editorDraft.date} onChange={(event) => setEditorDraft((current) => ({ ...current, date: event.target.value }))} /></label><label>Status<select value={editorDraft.status} onChange={(event) => setEditorDraft((current) => ({ ...current, status: event.target.value as SessionStatus }))}><option value="scheduled">Scheduled</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option><option value="rescheduled">Rescheduled</option></select></label><label>Start time<input type="time" value={editorDraft.startTime} onChange={(event) => setEditorDraft((current) => ({ ...current, startTime: event.target.value }))} /></label><label>End time<input type="time" value={editorDraft.endTime} onChange={(event) => setEditorDraft((current) => ({ ...current, endTime: event.target.value }))} /></label></div>{modalError && <p className="form-error">{modalError}</p>}<div className="modal-actions"><button className="secondary-button" type="button" onClick={() => setEditorOpen(false)}>Cancel</button><button className="primary-button" type="button" disabled={dayActionBusy} onClick={() => void saveEditor()}>{dayActionBusy ? "Saving…" : "Save session"}</button></div></div>}{modalError && !editorOpen && <p className="form-error">{modalError}</p>}</div></section>}
      </>;
    }}
  </CampWorkspace>;
}
