"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowRight, CalendarDays, CalendarPlus, Check, Clock3, Shuffle, Users, X } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { ModuleHeading } from "@/components/module-heading";
import {
  addDays,
  campDays,
  formatLongDate,
  formatTime,
  insertScheduleSessions,
  localDate,
  saveSessionStaffing,
  sortSessions,
  startOfWeek,
  type CampSession,
  type SessionTrainer,
} from "@/lib/camp-model";
import { allocateSessionTrainers } from "@/lib/trainer-scheduling";
import { useCampWorkspace } from "@/lib/use-camp-workspace";

type ScheduleFilter = "upcoming" | "completed" | "cancelled";
type SessionDraft = { campId: string; title: string; date: string; startTime: string; endTime: string };

const filters: { value: ScheduleFilter; label: string }[] = [
  { value: "upcoming", label: "Upcoming" },
  { value: "completed", label: "Past" },
  { value: "cancelled", label: "Cancelled" },
];
const weekdays = [
  { value: 1, label: "Mon" }, { value: 2, label: "Tue" }, { value: 3, label: "Wed" },
  { value: 4, label: "Thu" }, { value: 5, label: "Fri" }, { value: 6, label: "Sat" },
  { value: 0, label: "Sun" },
];

export default function SchedulePage() {
  const { data, loading, error: loadError, client } = useCampWorkspace();
  const [filter, setFilter] = useState<ScheduleFilter>("upcoming");
  const [campFilter, setCampFilter] = useState("");
  const [sessionsOverride, setSessionsOverride] = useState<CampSession[] | null>(null);
  const [staffOverride, setStaffOverride] = useState<SessionTrainer[] | null>(null);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [plannerOpen, setPlannerOpen] = useState(false);
  const [plannerError, setPlannerError] = useState("");
  const [selectedCampIds, setSelectedCampIds] = useState<string[]>([]);
  const [sessionTitle, setSessionTitle] = useState("Training session");
  const [selectedWeekdays, setSelectedWeekdays] = useState<number[]>(weekdays.map((day) => day.value));
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("10:00");
  const [editingSession, setEditingSession] = useState<CampSession | null>(null);
  const [leaderId, setLeaderId] = useState("");
  const [helperIds, setHelperIds] = useState<string[]>([]);
  const [crewError, setCrewError] = useState("");
  const [crewSaving, setCrewSaving] = useState(false);

  const today = localDate();
  const sessions = sessionsOverride ?? data.sessions;
  const assignments = staffOverride ?? data.sessionTrainers;
  const activeTrainers = data.trainers.filter((trainer) => trainer.active);
  const weekStart = startOfWeek(today);
  const weekEnd = addDays(weekStart, 6);
  const campById = new Map(data.camps.map((camp) => [camp.id, camp]));
  const trainerById = new Map(data.trainers.map((trainer) => [trainer.id, trainer]));
  const upcoming = sessions.filter((item) => item.status !== "cancelled" && item.status !== "completed" && item.date >= today);
  const todaySessions = upcoming.filter((item) => item.date === today);
  const weekSessions = upcoming.filter((item) => item.date >= weekStart && item.date <= weekEnd);
  const completed = sessions.filter((item) => item.status === "completed" || (item.status !== "cancelled" && item.date < today));
  const cancelled = sessions.filter((item) => item.status === "cancelled");
  const filteredSessions = sortSessions(sessions.filter((item) => {
    const matchesCamp = !campFilter || item.campId === campFilter;
    const matchesStatus = filter === "upcoming"
      ? item.status !== "cancelled" && item.status !== "completed" && item.date >= today
      : filter === "completed"
        ? item.status === "completed" || (item.status !== "cancelled" && item.date < today)
        : item.status === "cancelled";
    return matchesCamp && matchesStatus;
  }));
  if (filter === "completed" || filter === "cancelled") filteredSessions.reverse();

  const sessionsByDate = new Map<string, typeof filteredSessions>();
  filteredSessions.forEach((item) => sessionsByDate.set(item.date, [...(sessionsByDate.get(item.date) ?? []), item]));
  const firstCamp = data.camps.find((camp) => camp.endDate >= today);
  const planningCamps = data.camps.filter((camp) => !camp.archivedAt && camp.endDate >= today);

  function crewForSession(sessionId: string) {
    return assignments.filter((assignment) => assignment.sessionId === sessionId);
  }

  function trainerLabel(trainerId: string) {
    const trainer = trainerById.get(trainerId);
    return trainer ? `${trainer.name}${trainer.active ? "" : " (inactive)"}` : "Former trainer";
  }

  function showCrew(session: CampSession) {
    const crew = crewForSession(session.id);
    const leader = crew.find((assignment) => assignment.role === "leader");
    const helpers = crew.filter((assignment) => assignment.role === "helper");
    if (!leader) {
      return <span className="staff-crew staff-unassigned">Crew not assigned</span>;
    }
    return (
      <span className="staff-crew">
        <span><strong>Leader:</strong> {trainerLabel(leader.trainerId)}</span>
        {helpers.length > 0 && <span><strong>Helpers:</strong> {helpers.map((assignment) => trainerLabel(assignment.trainerId)).join(", ")}</span>}
      </span>
    );
  }

  async function saveAllocation(targetSessions: CampSession[], failureContext: string) {
    if (!targetSessions.length) {
      setActionError("There are no upcoming sessions to staff.");
      return false;
    }
    if (!activeTrainers.length) {
      setActionError("Add at least one active trainer before assigning session crews.");
      return false;
    }
    const allocated = allocateSessionTrainers(targetSessions, activeTrainers);
    const ids = targetSessions.map((session) => session.id);
    const saveError = await saveSessionStaffing(client, ids, allocated);
    if (saveError) {
      setActionError(`${failureContext} The sessions were saved, but trainer assignments could not be updated: ${saveError}`);
      return false;
    }
    const targetIds = new Set(ids);
    const updatedAssignments = [
      ...assignments.filter((assignment) => !targetIds.has(assignment.sessionId)),
      ...allocated,
    ];
    setStaffOverride(updatedAssignments);
    setActionError("");
    setActionError("");
    setNotice(`Balanced staffing saved for ${targetSessions.length} upcoming session${targetSessions.length === 1 ? "" : "s"}.`);
    return true;
  }

  async function assignAllUpcoming() {
    if (!window.confirm("This replaces the current trainer assignments for all upcoming sessions. Continue?")) return;
    setBusy(true);
    setActionError("");
    setNotice("");
    await saveAllocation(upcoming, "Could not rebalance the schedule.");
    setBusy(false);
  }

  function openPlanner() {
    setSelectedCampIds(planningCamps.map((camp) => camp.id));
    setPlannerError("");
    setPlannerOpen(true);
  }

  async function createBulkSessions(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = sessionTitle.trim();
    if (!title) {
      setPlannerError("Enter a session title.");
      return;
    }
    if (!selectedCampIds.length) {
      setPlannerError("Select at least one camp.");
      return;
    }
    if (!selectedWeekdays.length) {
      setPlannerError("Select at least one weekday.");
      return;
    }
    if (endTime <= startTime) {
      setPlannerError("The end time must be after the start time.");
      return;
    }

    const occupiedSlots = new Set(sessions
      .filter((session) => session.status !== "cancelled")
      .map((session) => `${session.campId}:${session.date}:${session.startTime}`));
    const rows: SessionDraft[] = [];
    let skipped = 0;
    for (const camp of planningCamps.filter((item) => selectedCampIds.includes(item.id))) {
      for (const date of campDays(camp).filter((day) => day >= today && selectedWeekdays.includes(new Date(`${day}T12:00:00`).getDay()))) {
        const key = `${camp.id}:${date}:${startTime}`;
        if (occupiedSlots.has(key)) {
          skipped += 1;
          continue;
        }
        occupiedSlots.add(key);
        rows.push({ campId: camp.id, title, date, startTime, endTime });
        if (rows.length > 1000) {
          setPlannerError("Bulk planning is limited to 1,000 sessions. Select fewer camps or weekdays.");
          return;
        }
      }
    }
    if (!rows.length) {
      setPlannerError(skipped
        ? "Every matching camp date already has a session at that start time."
        : "No future camp dates match the selected weekdays.");
      return;
    }

    setBusy(true);
    setPlannerError("");
    setActionError("");
    setNotice("");
    const result = await insertScheduleSessions(client, rows);
    if (result.error) {
      setPlannerError(`Could not create sessions: ${result.error}`);
      setBusy(false);
      return;
    }

    const updatedSessions = sortSessions([...sessions, ...result.sessions]);
    setSessionsOverride(updatedSessions);
    setPlannerOpen(false);
    setNotice(`Created ${result.sessions.length} session${result.sessions.length === 1 ? "" : "s"}${skipped ? `; skipped ${skipped} existing slot${skipped === 1 ? "" : "s"}` : ""}.`);
    const targetSessions = updatedSessions.filter((session) => session.status !== "cancelled" && session.date >= today);
    if (activeTrainers.length) await saveAllocation(targetSessions, "Bulk sessions were created.");
    else setActionError("Sessions were created, but no active trainers are available to assign. Add trainers to finish staffing.");
    setBusy(false);
  }

  function openCrewEditor(session: CampSession) {
    const currentCrew = crewForSession(session.id);
    const activeIds = new Set(activeTrainers.map((trainer) => trainer.id));
    setEditingSession(session);
    setLeaderId(currentCrew.find((assignment) => assignment.role === "leader" && activeIds.has(assignment.trainerId))?.trainerId ?? "");
    setHelperIds(currentCrew.filter((assignment) => assignment.role === "helper" && activeIds.has(assignment.trainerId)).map((assignment) => assignment.trainerId));
    setCrewError("");
  }

  function overlappingAssignments(session: CampSession) {
    const chosenIds = new Set([leaderId, ...helperIds].filter(Boolean));
    return sessions.flatMap((other) => {
      if (other.id === session.id || other.status === "cancelled" || other.date !== session.date) return [];
      if (other.startTime >= session.endTime || session.startTime >= other.endTime) return [];
      const overlapCrew = crewForSession(other.id).filter((assignment) => chosenIds.has(assignment.trainerId));
      return overlapCrew.map((assignment) => ({
        trainer: trainerLabel(assignment.trainerId),
        session: other.title,
        camp: campById.get(other.campId)?.name ?? "Camp",
      }));
    });
  }

  async function saveCrew(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingSession) return;
    if (!leaderId) {
      setCrewError("Choose one session leader.");
      return;
    }
    if (helperIds.includes(leaderId) || new Set(helperIds).size !== helperIds.length) {
      setCrewError("Choose each trainer only once.");
      return;
    }

    setCrewSaving(true);
    setCrewError("");
    const updated: SessionTrainer[] = [
      { sessionId: editingSession.id, trainerId: leaderId, role: "leader" },
      ...helperIds.map((trainerId) => ({ sessionId: editingSession.id, trainerId, role: "helper" as const })),
    ];
    const saveError = await saveSessionStaffing(client, [editingSession.id], updated);
    if (saveError) {
      setCrewError(`Could not save this crew: ${saveError}`);
      setCrewSaving(false);
      return;
    }
    const updatedAssignments = [
      ...assignments.filter((assignment) => assignment.sessionId !== editingSession.id),
      ...updated,
    ];
    setStaffOverride(updatedAssignments);
    setActionError("");
    setEditingSession(null);
    setNotice("Session crew updated.");
    setCrewSaving(false);
  }

  return (
    <AppShell active="calendar" breadcrumb="Calendar" campCount={data.camps.length} athleteCount={data.participants.length}>
      <div className="dashboard-content module-page">
        <ModuleHeading
          eyebrow="PROGRAMS"
          title="Calendar"
          description="Plan sessions across camps, balance trainer assignments, and adjust each crew when plans change."
          actions={(
            <div className="schedule-header-actions">
              <Link className="secondary-button" href="/schedule/monthly"><CalendarDays size={15} />Monthly calendar</Link>
              <button className="secondary-button" disabled={!planningCamps.length || busy} onClick={openPlanner} type="button"><CalendarPlus size={15} />Bulk plan</button>
              <button className="primary-button" disabled={!upcoming.length || !activeTrainers.length || busy} onClick={() => void assignAllUpcoming()} type="button"><Shuffle size={15} />Assign evenly</button>
            </div>
          )}
        />

        {loadError && <p className="camp-alert" role="alert">{loadError}</p>}
        {actionError && <p className="camp-alert" role="alert">{actionError}</p>}
        {notice && <p className="camp-alert camp-alert-info" role="status">{notice}</p>}
        {loading && <p className="camp-alert camp-alert-info" role="status">Loading your schedule…</p>}
        {!loading && !activeTrainers.length && (
          <p className="camp-alert camp-alert-info" role="status">
            No active trainers are available for assignment. <Link className="text-link" href="/trainers">Manage trainers <ArrowRight size={14} /></Link>
          </p>
        )}

        <section className="stats-grid module-stats" aria-label="Schedule summary">
          <article className="stat-card">
            <div className="stat-top"><span>Upcoming sessions</span><span className="stat-icon stat-icon-mint"><CalendarDays size={17} /></span></div>
            <div className="stat-value">{upcoming.length}</div>
            <p className="stat-foot">Across all camps</p>
          </article>
          <article className="stat-card">
            <div className="stat-top"><span>Today</span><span className="stat-icon stat-icon-peach"><Clock3 size={17} /></span></div>
            <div className="stat-value">{todaySessions.length}</div>
            <p className="stat-foot">{formatLongDate(today)}</p>
          </article>
          <article className="stat-card">
            <div className="stat-top"><span>This week</span><span className="stat-icon stat-icon-lavender"><Check size={17} /></span></div>
            <div className="stat-value">{weekSessions.length}</div>
            <p className="stat-foot">Scheduled sessions</p>
          </article>
        </section>

        <section className="panel module-list-panel" aria-label="Sessions">
          <div className="module-toolbar">
            <div className="chip-row" role="group" aria-label="Filter sessions">
              {filters.map((option) => (
                <button
                  aria-pressed={filter === option.value}
                  className={`chip ${filter === option.value ? "chip-active" : ""}`}
                  key={option.value}
                  onClick={() => setFilter(option.value)}
                  type="button"
                >
                  {option.label}
                  <span>{option.value === "upcoming" ? upcoming.length : option.value === "completed" ? completed.length : cancelled.length}</span>
                </button>
              ))}
            </div>
            <label className="filter-select schedule-camp-filter">
              <span>Camp</span>
              <select value={campFilter} onChange={(event) => setCampFilter(event.target.value)}>
                <option value="">All camps</option>
                {data.camps.map((camp) => <option key={camp.id} value={camp.id}>{camp.name}</option>)}
              </select>
            </label>
          </div>

          {filteredSessions.length === 0 ? (
            <div className="empty-state module-empty-state">
              {loading ? "Loading sessions…" : filter === "upcoming" && !firstCamp
                ? "Create a camp to plan new sessions."
                : filter === "upcoming"
                  ? "No upcoming sessions match these filters."
                  : `No ${filter} sessions match these filters.`}
              {!loading && (
                <Link className="text-link" href={filter === "upcoming" && !firstCamp ? "/?new=camp" : firstCamp ? `/camps?id=${firstCamp.id}#sessions` : "/camps"}>
                  {filter === "upcoming" && !firstCamp ? "Create a camp" : firstCamp ? "Open camp calendar" : "Open camps"} <ArrowRight size={15} />
                </Link>
              )}
            </div>
          ) : (
            <div className="schedule-agenda">
              {[...sessionsByDate.entries()].map(([date, items]) => (
                <section className="schedule-day-group" key={date}>
                  <h2>{formatLongDate(date)}</h2>
                  <div className="schedule-agenda-list">
                    {items.map((item) => {
                      const camp = campById.get(item.campId);
                      const start = formatTime(item.startTime);
                      const end = formatTime(item.endTime);
                      const marked = data.attendance.filter((record) => record.sessionId === item.id).length;
                      const roster = data.registrations.filter((registration) =>
                        registration.campId === item.campId && registration.status === "registered").length;
                      const state = item.status === "cancelled" ? "Cancelled" : item.status === "completed" || item.date < today ? "Completed" : item.date === today ? "Today" : "Upcoming";
                      const canEditCrew = item.status !== "cancelled" && item.status !== "completed" && item.date >= today;
                      return (
                        <article className="schedule-agenda-item" key={item.id}>
                          <time className="agenda-time" dateTime={`${item.date}T${item.startTime}`}>
                            <strong>{start.time} {start.period}</strong>
                            <span>{end.time} {end.period}</span>
                          </time>
                          <div className="agenda-session-copy">
                            <h3>{item.title}</h3>
                            <p>{camp?.name ?? "Camp"}{camp?.location ? ` · ${camp.location}` : ""}</p>
                            {showCrew(item)}
                          </div>
                          <div className="agenda-session-meta">
                            <span className={`sess-badge ${item.status === "cancelled" ? "sess-cancelled" : item.status === "completed" || item.date < today ? "sess-done" : item.date === today ? "sess-today" : "sess-upcoming"}`}>{state}</span>
                            {item.status !== "cancelled" && <span>{marked}/{roster} marked</span>}
                          </div>
                          <div className="schedule-item-actions">
                            {canEditCrew && <button className="staff-edit-button" onClick={() => openCrewEditor(item)} type="button">{crewForSession(item.id).length ? "Edit crew" : "Assign crew"}</button>}
                            <Link className="agenda-open-link" href={`/camps?id=${item.campId}#sessions`} aria-label={`Open ${camp?.name ?? "camp"} schedule`}>
                              Camp <ArrowRight size={15} />
                            </Link>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}
        </section>

        <footer className="dashboard-footer"><span>Reassigning evenly replaces crews for every upcoming session; individual edits are preserved until then.</span><span>{sessions.length} total sessions</span></footer>
      </div>

      {plannerOpen && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setPlannerOpen(false); }}>
          <section aria-labelledby="planner-title" aria-modal="true" className="camp-modal planner-modal" role="dialog">
            <div className="modal-heading">
              <div><span className="modal-icon"><CalendarPlus size={18} /></span><h2 id="planner-title">Bulk plan sessions</h2><p>Create matching session patterns across camps</p></div>
              <button className="icon-button" aria-label="Close dialog" disabled={busy} onClick={() => setPlannerOpen(false)} type="button"><X size={18} /></button>
            </div>
            <form className="camp-form" onSubmit={(event) => void createBulkSessions(event)}>
              <label>Session title<input maxLength={120} onChange={(event) => setSessionTitle(event.target.value)} required value={sessionTitle} /></label>
              <fieldset className="planner-fieldset">
                <legend>Camps</legend>
                <div className="planner-camp-list">
                  {planningCamps.map((camp) => (
                    <label className="planner-camp-option" key={camp.id}>
                      <input checked={selectedCampIds.includes(camp.id)} onChange={(event) => setSelectedCampIds((current) =>
                        event.target.checked ? [...current, camp.id] : current.filter((id) => id !== camp.id),
                      )} type="checkbox" />
                      <span>{camp.name} <small>{camp.startDate} – {camp.endDate}</small></span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset className="planner-fieldset">
                <legend>Repeat on</legend>
                <div className="planner-weekdays">
                  {weekdays.map((day) => (
                    <label className="planner-weekday" key={day.value}>
                      <input checked={selectedWeekdays.includes(day.value)} onChange={(event) => setSelectedWeekdays((current) =>
                        event.target.checked ? [...current, day.value] : current.filter((value) => value !== day.value),
                      )} type="checkbox" />
                      {day.label}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="form-row">
                <label>Start time<input onChange={(event) => setStartTime(event.target.value)} required type="time" value={startTime} /></label>
                <label>End time<input onChange={(event) => setEndTime(event.target.value)} required type="time" value={endTime} /></label>
              </div>
              <p className="planner-help">Creates sessions on matching future camp dates, skips existing start-time slots, then balances trainer crews across all upcoming sessions. Current future assignments will be replaced.</p>
              {plannerError && <p className="camp-alert" role="alert">{plannerError}</p>}
              <div className="modal-actions">
                <button className="secondary-button" disabled={busy} onClick={() => setPlannerOpen(false)} type="button">Cancel</button>
                <button className="primary-button" disabled={busy} type="submit">{busy ? "Creating…" : "Create sessions"}</button>
              </div>
            </form>
          </section>
        </div>
      )}

      {editingSession && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !crewSaving) setEditingSession(null); }}>
          <section aria-labelledby="crew-title" aria-modal="true" className="camp-modal crew-modal" role="dialog">
            <div className="modal-heading">
              <div><span className="modal-icon"><Users size={18} /></span><h2 id="crew-title">Edit session crew</h2><p>{editingSession.title} · {formatLongDate(editingSession.date)}</p></div>
              <button className="icon-button" aria-label="Close dialog" disabled={crewSaving} onClick={() => setEditingSession(null)} type="button"><X size={18} /></button>
            </div>
            <form className="camp-form" onSubmit={(event) => void saveCrew(event)}>
              <label>Leader
                <select onChange={(event) => {
                  setLeaderId(event.target.value);
                  setHelperIds((current) => current.filter((id) => id !== event.target.value));
                }} required value={leaderId}>
                  <option value="">Choose a leader</option>
                  {activeTrainers.map((trainer) => <option key={trainer.id} value={trainer.id}>{trainer.name}</option>)}
                </select>
              </label>
              <fieldset className="planner-fieldset">
                <legend>Helpers <span className="optional-label">Optional</span></legend>
                {activeTrainers.length ? (
                  <div className="staff-picker-list">
                    {activeTrainers.map((trainer) => (
                      <label className="staff-picker-option" key={trainer.id}>
                        <input
                          checked={helperIds.includes(trainer.id)}
                          disabled={trainer.id === leaderId}
                          onChange={(event) => setHelperIds((current) =>
                            event.target.checked ? [...current, trainer.id] : current.filter((id) => id !== trainer.id),
                          )}
                          type="checkbox"
                        />
                        {trainer.name}
                      </label>
                    ))}
                  </div>
                ) : <p className="planner-help">Add an active trainer before assigning this crew.</p>}
              </fieldset>
              {overlappingAssignments(editingSession).length > 0 && (
                <p className="staff-conflict-note" role="status">
                  {overlappingAssignments(editingSession).map((conflict, index) => (
                    <span key={`${conflict.trainer}-${conflict.session}-${index}`}>
                      {conflict.trainer} is also assigned to {conflict.session} ({conflict.camp}) at this time.{" "}
                    </span>
                  ))}
                </p>
              )}
              {crewError && <p className="camp-alert" role="alert">{crewError}</p>}
              <div className="modal-actions">
                <button className="secondary-button" disabled={crewSaving} onClick={() => setEditingSession(null)} type="button">Cancel</button>
                <button className="primary-button" disabled={crewSaving || !activeTrainers.length} type="submit">{crewSaving ? "Saving…" : "Save crew"}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </AppShell>
  );
}
