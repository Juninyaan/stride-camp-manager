"use client";

import Link from "next/link";
import { useMemo, useState, type FormEvent } from "react";
import { ArrowLeft, CalendarDays, ChevronLeft, ChevronRight, Printer, Plus, Trash2 } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { ModuleHeading } from "@/components/module-heading";
import {
  defaultSessionWeekdays,
  formatDate,
  formatLongDate,
  insertScheduleSessions,
  localDate,
  saveSessionStaffing,
  sortSessions,
  type CampSession,
  type SessionTrainer,
} from "@/lib/camp-model";
import {
  generateMonthlySchedule,
  monthDates,
  monthLabel,
  type MonthlyCampRule,
  type MonthlyOneOffEvent,
  type MonthlyScheduleResult,
  type TrainerLeavePeriod,
} from "@/lib/monthly-scheduling";
import { useCampWorkspace } from "@/lib/use-camp-workspace";

type LeaveDraft = TrainerLeavePeriod & { key: string };
type EventDraft = MonthlyOneOffEvent & { key: string; allActiveTrainers: boolean };
type ScheduleView = "calendar" | "roster";

const weekdays = [
  { value: 1, label: "Mon" }, { value: 2, label: "Tue" }, { value: 3, label: "Wed" },
  { value: 4, label: "Thu" }, { value: 5, label: "Fri" }, { value: 6, label: "Sat" },
  { value: 0, label: "Sun" },
];

export default function MonthlySchedulePage() {
  const { data, loading, error: loadError, client } = useCampWorkspace();
  const today = localDate();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [campFilter, setCampFilter] = useState("");
  const [view, setView] = useState<ScheduleView>("calendar");
  const [sessionsOverride, setSessionsOverride] = useState<CampSession[] | null>(null);
  const [staffOverride, setStaffOverride] = useState<SessionTrainer[] | null>(null);
  const [plannerOpen, setPlannerOpen] = useState(false);
  const [plannerBusy, setPlannerBusy] = useState(false);
  const [plannerError, setPlannerError] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [campRules, setCampRules] = useState<MonthlyCampRule[]>([]);
  const [selectedCampIds, setSelectedCampIds] = useState<string[]>([]);
  const [leavePeriods, setLeavePeriods] = useState<LeaveDraft[]>([]);
  const [excludedDates, setExcludedDates] = useState("");
  const [events, setEvents] = useState<EventDraft[]>([]);
  const [preview, setPreview] = useState<MonthlyScheduleResult | null>(null);

  const sessions = sessionsOverride ?? data.sessions;
  const assignments = staffOverride ?? data.sessionTrainers;
  const campById = useMemo(() => new Map(data.camps.map((camp) => [camp.id, camp])), [data.camps]);
  const trainerById = useMemo(() => new Map(data.trainers.map((trainer) => [trainer.id, trainer])), [data.trainers]);
  const activeTrainers = data.trainers.filter((trainer) => trainer.active);
  const maxCrewSize = Math.max(2, data.trainers.length);
  const monthStart = `${month}-01`;
  const days = monthDates(month);
  const visibleSessions = sortSessions(sessions.filter((session) =>
    session.date.startsWith(`${month}-`) && (!campFilter || session.campId === campFilter),
  ));
  const sessionsByDate = new Map<string, CampSession[]>();
  visibleSessions.forEach((session) => sessionsByDate.set(session.date, [...(sessionsByDate.get(session.date) ?? []), session]));
  const calendarCells: (string | null)[] = [
    ...Array((new Date(`${days[0]}T12:00:00`).getDay() + 6) % 7).fill(null),
    ...days,
  ];
  const groups = new Map<string, CampSession[]>();
  visibleSessions.forEach((session) => groups.set(session.campId, [...(groups.get(session.campId) ?? []), session]));

  function crewFor(sessionId: string) {
    const crew = assignments.filter((assignment) => assignment.sessionId === sessionId);
    return {
      leader: trainerById.get(crew.find((assignment) => assignment.role === "leader")?.trainerId ?? ""),
      helpers: crew.filter((assignment) => assignment.role === "helper")
        .map((assignment) => trainerById.get(assignment.trainerId)?.name ?? "Former trainer"),
    };
  }

  function trainerNames(sessionId: string) {
    const crew = crewFor(sessionId);
    return { leader: crew.leader?.name ?? "Unassigned", helpers: crew.helpers.join(", ") || "—" };
  }

  function moveMonth(amount: number) {
    const date = new Date(`${month}-01T12:00:00`);
    date.setMonth(date.getMonth() + amount);
    setMonth(localDate(date).slice(0, 7));
  }

  function openPlanner() {
    const endOfMonth = days[days.length - 1];
    const planningCamps = data.camps.filter((camp) => camp.startDate <= endOfMonth && camp.endDate >= monthStart);
    setSelectedCampIds(planningCamps.map((camp) => camp.id));
    setCampRules(planningCamps.map((camp) => ({
      campId: camp.id,
      title: /new\s*batch/i.test(camp.name) ? "New Batch" : /regular/i.test(camp.name) ? "Regular class" : "Training session",
      weekdays: defaultSessionWeekdays(camp.location) ?? [],
      startTime: "20:00",
      endTime: "21:00",
      minimumTrainers: 2,
      targetTrainers: 2,
      minimumTrainersAfter: 1,
      targetTrainersAfter: 2,
    })));
    setLeavePeriods([]);
    setExcludedDates("");
    setEvents([]);
    setPreview(null);
    setPlannerError("");
    setPlannerOpen(true);
  }

  function updateCampRule(campId: string, update: Partial<MonthlyCampRule>) {
    setPreview(null);
    setCampRules((current) => current.map((rule) => rule.campId === campId ? { ...rule, ...update } : rule));
  }

  function updateLeavePeriod(key: string, update: Partial<LeaveDraft>) {
    setPreview(null);
    setLeavePeriods((current) => current.map((period) => period.key === key ? { ...period, ...update } : period));
  }

  function updateEvent(key: string, update: Partial<EventDraft>) {
    setPreview(null);
    setEvents((current) => current.map((event) => event.key === key ? { ...event, ...update } : event));
  }

  function buildPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPlannerError("");
    setActionError("");
    setNotice("");
    try {
      const selectedRules = campRules.filter((rule) => selectedCampIds.includes(rule.campId));
      if (!selectedRules.length && !events.length) throw new Error("Select at least one camp or add a special event.");
      const oneOffEvents = events.map((event) => ({
        campId: event.campId,
        title: event.title,
        date: event.date,
        startTime: event.startTime,
        endTime: event.endTime,
        minimumTrainers: event.allActiveTrainers ? activeTrainers.length : event.minimumTrainers,
        targetTrainers: event.allActiveTrainers ? activeTrainers.length : event.targetTrainers,
      }));
      const result = generateMonthlySchedule({
        month,
        camps: data.camps,
        existingSessions: sessions,
        existingAssignments: assignments,
        trainers: data.trainers,
        campRules: selectedRules,
        oneOffEvents,
        leavePeriods: leavePeriods.filter((period) => period.trainerId).map((period) => ({
          trainerId: period.trainerId,
          startDate: period.startDate,
          endDate: period.endDate,
        })),
        excludedDates: excludedDates.split(/[,\s]+/).filter(Boolean),
      });
      if (!result.sessions.length) {
        throw new Error(result.skippedExisting
          ? "Every matching date already has a session at that time."
          : "No camp dates match the selected month and weekdays.");
      }
      setPreview(result);
    } catch (problem) {
      setPlannerError(problem instanceof Error ? problem.message : "Could not preview this schedule.");
    }
  }

  async function savePreview() {
    if (!preview || plannerBusy) return;
    setPlannerBusy(true);
    setPlannerError("");
    setActionError("");
    const inserted = await insertScheduleSessions(client, preview.sessions.map((session) => ({
      campId: session.campId,
      title: session.title,
      date: session.date,
      startTime: session.startTime,
      endTime: session.endTime,
    })));
    if (inserted.error) {
      setPlannerError(`Could not save monthly sessions: ${inserted.error}`);
      setPlannerBusy(false);
      return;
    }

    const idMap = new Map(preview.sessions.map((session, index) => [session.id, inserted.sessions[index].id]));
    const savedAssignments = preview.assignments.flatMap((assignment) => {
      const sessionId = idMap.get(assignment.sessionId);
      return sessionId ? [{ ...assignment, sessionId }] : [];
    });
    const staffedSessionIds = [...new Set(savedAssignments
      .filter((assignment) => assignment.role === "leader")
      .map((assignment) => assignment.sessionId))];
    const assignmentsToSave = savedAssignments.filter((assignment) => staffedSessionIds.includes(assignment.sessionId));
    const staffingError = staffedSessionIds.length
      ? await saveSessionStaffing(client, staffedSessionIds, assignmentsToSave)
      : "";
    setSessionsOverride(sortSessions([...sessions, ...inserted.sessions]));
    if (!staffingError) setStaffOverride([...assignments, ...savedAssignments]);
    setPlannerOpen(false);
    setPreview(null);
    if (staffingError) {
      setActionError(`Sessions were created, but trainer assignments could not be saved: ${staffingError}`);
    } else {
      const shortfallCount = preview.understaffed.length;
      setNotice(`Created ${inserted.sessions.length} session${inserted.sessions.length === 1 ? "" : "s"}${preview.skippedExisting ? `; skipped ${preview.skippedExisting} occupied slot${preview.skippedExisting === 1 ? "" : "s"}` : ""}${shortfallCount ? `; ${shortfallCount} session${shortfallCount === 1 ? "" : "s"} need more trainers` : ""}.`);
      if (shortfallCount) setActionError("Some sessions are below their minimum crew size. Review the roster and assign the missing trainer(s).");
    }
    setPlannerBusy(false);
  }

  return (
    <AppShell active="trainer-calendar" breadcrumb="Monthly calendar" campCount={data.camps.length} athleteCount={data.participants.length}>
      <div className="dashboard-content module-page monthly-schedule-page">
        <ModuleHeading
          eyebrow="PROGRAMS"
          title="Monthly trainer calendar"
          description="Navigate month by month, bulk-create sessions across camps, and review trainer assignments."
          actions={(
            <div className="schedule-header-actions monthly-header-actions">
              <Link className="secondary-button" href="/schedule"><ArrowLeft size={15} />Schedule agenda</Link>
              <button className="secondary-button" disabled={loading || plannerBusy} onClick={openPlanner} type="button"><CalendarDays size={15} />Bulk add month sessions</button>
              <button className="primary-button" onClick={() => window.print()} type="button"><Printer size={15} />Print</button>
            </div>
          )}
        />

        {loadError && <p className="camp-alert" role="alert">{loadError}</p>}
        {actionError && <p className="camp-alert" role="alert">{actionError}</p>}
        {notice && <p className="camp-alert camp-alert-info" role="status">{notice}</p>}
        {!client && <p className="camp-alert camp-alert-info" role="status">Demo schedule: sign in to save a monthly plan to Supabase.</p>}
        {loading && <p className="camp-alert camp-alert-info" role="status">Loading your schedule…</p>}

        <section className="panel monthly-toolbar" aria-label="Monthly schedule controls">
          <div aria-label="Navigate calendar months" className="monthly-month-controls">
            <button className="icon-button" aria-label="Previous month" onClick={() => moveMonth(-1)} type="button"><ChevronLeft size={17} /></button>
            <div className="monthly-month-heading"><span>MONTH VIEW</span><h2>{monthLabel(month)}</h2></div>
            <button className="icon-button" aria-label="Next month" onClick={() => moveMonth(1)} type="button"><ChevronRight size={17} /></button>
            <label className="monthly-month-picker"><span>Go to month</span><input aria-label="Go to month" onChange={(event) => { if (event.target.value) setMonth(event.target.value); }} type="month" value={month} /></label>
            <button className="secondary-button monthly-today-button" disabled={month === today.slice(0, 7)} onClick={() => setMonth(today.slice(0, 7))} type="button">This month</button>
          </div>
          <div className="monthly-view-controls" role="group" aria-label="Schedule view">
            <button aria-pressed={view === "calendar"} className={view === "calendar" ? "chip chip-active" : "chip"} onClick={() => setView("calendar")} type="button">Calendar</button>
            <button aria-pressed={view === "roster"} className={view === "roster" ? "chip chip-active" : "chip"} onClick={() => setView("roster")} type="button">Trainer roster</button>
          </div>
          <label className="filter-select monthly-camp-filter"><span>Camp</span>
            <select onChange={(event) => setCampFilter(event.target.value)} value={campFilter}>
              <option value="">All camps</option>
              {data.camps.map((camp) => <option key={camp.id} value={camp.id}>{camp.name}</option>)}
            </select>
          </label>
        </section>

        {view === "calendar" ? (
          <section aria-label={`${monthLabel(month)} calendar`} className="panel monthly-calendar-panel">
            <div className="monthly-calendar-weekdays">
              {weekdays.map((day) => <div key={day.value}>{day.label}</div>)}
            </div>
            <div className="monthly-calendar-grid">
              {calendarCells.map((date, index) => date ? (
                <article aria-label={formatLongDate(date)} className={`monthly-calendar-day${date === today ? " monthly-calendar-today" : ""}`} key={date}>
                  <header><span>{Number(date.slice(-2))}</span>{sessionsByDate.has(date) && <small>{sessionsByDate.get(date)?.length} session{sessionsByDate.get(date)?.length === 1 ? "" : "s"}</small>}</header>
                  <div className="monthly-day-sessions">
                    {(sessionsByDate.get(date) ?? []).map((session) => {
                      const camp = campById.get(session.campId);
                      const crew = trainerNames(session.id);
                      return (
                        <article className={`monthly-session-card${session.status === "cancelled" ? " monthly-session-cancelled" : ""}`} key={session.id}>
                          <strong>{session.title}</strong>
                          <span>{camp?.location ?? camp?.name ?? "Camp"} · {session.startTime}</span>
                          <span><b>L</b> {crew.leader}</span>
                          <span><b>H</b> {crew.helpers}</span>
                        </article>
                      );
                    })}
                  </div>
                </article>
              ) : <div aria-hidden="true" className="monthly-calendar-empty" key={`empty-${index}`} />)}
            </div>
            {!visibleSessions.length && <div className="monthly-empty-hint">{loading ? "Loading schedule…" : "No sessions in this month yet. Use Bulk add month sessions to schedule every selected camp."}</div>}
          </section>
        ) : (
          <section aria-label="Trainer roster" className="monthly-roster-list">
            {visibleSessions.length ? [...groups.entries()].map(([campId, items]) => {
              const camp = campById.get(campId);
              return (
                <section className="panel monthly-roster-panel" key={campId}>
                  <header><div><h2>{camp?.location ?? "Camp"}</h2><p>{camp?.name ?? "Camp"} · {monthLabel(month)}</p></div></header>
                  <div className="table-scroll">
                    <table className="monthly-roster-table">
                      <thead><tr><th>Date</th><th>Session</th><th>Leader</th><th>Helper(s)</th></tr></thead>
                      <tbody>{items.map((session) => {
                        const crew = trainerNames(session.id);
                        return <tr key={session.id}><td>{formatDate(session.date)}</td><td>{session.title} · {session.startTime}–{session.endTime}</td><td>{crew.leader}</td><td>{crew.helpers}</td></tr>;
                      })}</tbody>
                    </table>
                  </div>
                </section>
              );
            }) : <section className="panel monthly-empty-hint">{loading ? "Loading roster…" : "No sessions in this month yet."}</section>}
          </section>
        )}

        <footer className="dashboard-footer"><span>{visibleSessions.length} scheduled session{visibleSessions.length === 1 ? "" : "s"} · L = leader · H = helper</span><span>{data.trainers.filter((trainer) => trainer.active).length} active trainers</span></footer>
      </div>

      {plannerOpen && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !plannerBusy) setPlannerOpen(false); }}>
          <section aria-labelledby="monthly-planner-title" aria-modal="true" className="camp-modal monthly-planner-modal" role="dialog">
            <div className="modal-heading">
              <div><span className="modal-icon"><CalendarDays size={18} /></span><h2 id="monthly-planner-title">Bulk add {monthLabel(month)} sessions</h2><p>Create a month of recurring sessions across your camps and assign trainers.</p></div>
              <button aria-label="Close dialog" className="icon-button" disabled={plannerBusy} onClick={() => setPlannerOpen(false)} type="button">×</button>
            </div>
            <form className="camp-form monthly-planner-form" onSubmit={buildPreview}>
              <p className="planner-help">All camps that overlap this month start selected. Each selected camp gets a session on every chosen weekday within its camp dates. Existing sessions in the same time slot are skipped, and active trainers are balanced across sessions.</p>
              <fieldset className="planner-fieldset">
                <legend>Choose camps and weekly schedules</legend>
                <div className="monthly-plan-camps">
                  <label className="monthly-select-all">
                    <input checked={campRules.length > 0 && selectedCampIds.length === campRules.length} onChange={(event) => {
                      setPreview(null);
                      setSelectedCampIds(event.target.checked ? campRules.map((rule) => rule.campId) : []);
                    }} type="checkbox" />
                    <span><strong>Select all eligible camps</strong><small>{selectedCampIds.length} of {campRules.length} camps selected for {monthLabel(month)}</small></span>
                  </label>
                  {campRules.map((rule) => {
                    const camp = campById.get(rule.campId);
                    if (!camp) return null;
                    const selected = selectedCampIds.includes(camp.id);
                    return (
                      <section className={`monthly-plan-camp${selected ? " monthly-plan-camp-selected" : ""}`} key={camp.id}>
                        <label className="monthly-plan-camp-select">
                          <input checked={selected} onChange={(event) => {
                            setPreview(null);
                            setSelectedCampIds((current) => event.target.checked
                              ? [...current, camp.id]
                              : current.filter((id) => id !== camp.id));
                          }} type="checkbox" />
                          <span><strong>{camp.name}</strong><small>{camp.location} · {camp.startDate} – {camp.endDate}</small></span>
                        </label>
                        {selected && (
                          <div className="monthly-plan-camp-fields">
                            <label>Session label<input maxLength={120} onChange={(event) => updateCampRule(camp.id, { title: event.target.value })} required value={rule.title} /></label>
                            <fieldset className="planner-fieldset"><legend>Repeat on</legend>
                              <div className="monthly-weekday-options">{weekdays.map((day) => (
                                <label key={day.value}><input checked={rule.weekdays.includes(day.value)} onChange={(event) => updateCampRule(camp.id, {
                                  weekdays: event.target.checked
                                    ? [...rule.weekdays, day.value]
                                    : rule.weekdays.filter((value) => value !== day.value),
                                })} type="checkbox" />{day.label}</label>
                              ))}</div>
                            </fieldset>
                            <div className="form-row">
                              <label>Start time<input onChange={(event) => updateCampRule(camp.id, { startTime: event.target.value })} required type="time" value={rule.startTime} /></label>
                              <label>End time<input onChange={(event) => updateCampRule(camp.id, { endTime: event.target.value })} required type="time" value={rule.endTime} /></label>
                            </div>
                            <div className="form-row">
                              <label>Minimum trainers<input max={maxCrewSize} min={1} onChange={(event) => {
                                const minimumTrainers = Number(event.target.value);
                                updateCampRule(camp.id, { minimumTrainers, targetTrainers: Math.max(minimumTrainers, rule.targetTrainers) });
                              }} type="number" value={rule.minimumTrainers} /></label>
                              <label>Preferred crew size<input max={maxCrewSize} min={rule.minimumTrainers} onChange={(event) => updateCampRule(camp.id, { targetTrainers: Number(event.target.value) })} type="number" value={rule.targetTrainers} /></label>
                            </div>
                            <label className="monthly-rule-toggle"><input checked={Boolean(rule.staffingChangeDate)} onChange={(event) => updateCampRule(camp.id, {
                              staffingChangeDate: event.target.checked ? `${month}-16` : "",
                            })} type="checkbox" />Change minimum crew from a date</label>
                            {rule.staffingChangeDate && (
                              <>
                                <label>Effective date<input onChange={(event) => updateCampRule(camp.id, { staffingChangeDate: event.target.value })} required type="date" value={rule.staffingChangeDate} /></label>
                                <div className="form-row">
                                  <label>Minimum after date<input max={maxCrewSize} min={1} onChange={(event) => {
                                    const minimumTrainersAfter = Number(event.target.value);
                                    updateCampRule(camp.id, { minimumTrainersAfter, targetTrainersAfter: Math.max(minimumTrainersAfter, rule.targetTrainersAfter ?? 2) });
                                  }} type="number" value={rule.minimumTrainersAfter ?? 1} /></label>
                                  <label>Preferred after date<input max={maxCrewSize} min={rule.minimumTrainersAfter ?? 1} onChange={(event) => updateCampRule(camp.id, { targetTrainersAfter: Number(event.target.value) })} type="number" value={rule.targetTrainersAfter ?? 2} /></label>
                                </div>
                              </>
                            )}
                          </div>
                        )}
                      </section>
                    );
                  })}
                  {!campRules.length && <p className="planner-help">No camps overlap this month. Create or extend a camp before planning its sessions.</p>}
                </div>
              </fieldset>

              <label>Dates off<input onChange={(event) => { setExcludedDates(event.target.value); setPreview(null); }} placeholder="YYYY-MM-DD, YYYY-MM-DD" value={excludedDates} /><span className="field-hint">Skip these dates for recurring classes, such as a rest day.</span></label>

              <fieldset className="planner-fieldset">
                <legend>Trainer leave</legend>
                <div className="monthly-leave-list">
                  {leavePeriods.map((period) => (
                    <div className="monthly-leave-row" key={period.key}>
                      <label>Trainer<select onChange={(event) => updateLeavePeriod(period.key, { trainerId: event.target.value })} required value={period.trainerId}>
                        <option value="">Choose trainer</option>
                        {data.trainers.map((trainer) => <option disabled={!trainer.active} key={trainer.id} value={trainer.id}>{trainer.name}{trainer.active ? "" : " (inactive)"}</option>)}
                      </select></label>
                      <label>From<input onChange={(event) => updateLeavePeriod(period.key, { startDate: event.target.value })} required type="date" value={period.startDate} /></label>
                      <label>To<input onChange={(event) => updateLeavePeriod(period.key, { endDate: event.target.value })} required type="date" value={period.endDate} /></label>
                      <button aria-label="Remove leave period" className="icon-button" onClick={() => { setPreview(null); setLeavePeriods((current) => current.filter((item) => item.key !== period.key)); }} type="button"><Trash2 size={15} /></button>
                    </div>
                  ))}
                  <button className="secondary-button monthly-add-row" disabled={!activeTrainers.length} onClick={() => {
                    setPreview(null);
                    setLeavePeriods((current) => [...current, { key: crypto.randomUUID(), trainerId: "", startDate: "", endDate: "" }]);
                  }} type="button"><Plus size={14} />Add leave period</button>
                </div>
              </fieldset>

              <fieldset className="planner-fieldset">
                <legend>Special events</legend>
                <div className="monthly-event-list">
                  {events.map((event) => (
                    <section className="monthly-event-row" key={event.key}>
                      <div className="form-row">
                        <label>Camp<select onChange={(change) => updateEvent(event.key, { campId: change.target.value })} required value={event.campId}>
                          <option value="">Choose camp</option>
                          {data.camps.map((camp) => <option key={camp.id} value={camp.id}>{camp.name} · {camp.location}</option>)}
                        </select></label>
                        <label>Date<input onChange={(change) => updateEvent(event.key, { date: change.target.value })} required type="date" value={event.date} /></label>
                      </div>
                      <div className="form-row">
                        <label>Event title<input maxLength={120} onChange={(change) => updateEvent(event.key, { title: change.target.value })} required value={event.title} /></label>
                        <label>Start time<input onChange={(change) => updateEvent(event.key, { startTime: change.target.value })} required type="time" value={event.startTime} /></label>
                        <label>End time<input onChange={(change) => updateEvent(event.key, { endTime: change.target.value })} required type="time" value={event.endTime} /></label>
                      </div>
                      <label className="monthly-rule-toggle"><input checked={event.allActiveTrainers} disabled={!activeTrainers.length} onChange={(change) => updateEvent(event.key, { allActiveTrainers: change.target.checked })} type="checkbox" />Assign all active trainers</label>
                      {!event.allActiveTrainers && (
                        <div className="form-row">
                          <label>Minimum trainers<input min={1} max={maxCrewSize} onChange={(change) => {
                            const minimumTrainers = Number(change.target.value);
                            updateEvent(event.key, { minimumTrainers, targetTrainers: Math.max(minimumTrainers, event.targetTrainers) });
                          }} type="number" value={event.minimumTrainers} /></label>
                          <label>Preferred crew size<input min={event.minimumTrainers} max={maxCrewSize} onChange={(change) => updateEvent(event.key, { targetTrainers: Number(change.target.value) })} type="number" value={event.targetTrainers} /></label>
                        </div>
                      )}
                      <button aria-label={`Remove ${event.title || "special event"}`} className="text-button monthly-remove-event" onClick={() => { setPreview(null); setEvents((current) => current.filter((item) => item.key !== event.key)); }} type="button">Remove event</button>
                    </section>
                  ))}
                  <button className="secondary-button monthly-add-row" onClick={() => {
                    const camp = data.camps.find((item) => selectedCampIds.includes(item.id)) ?? data.camps[0];
                    if (!camp) {
                      setPlannerError("Create a camp before adding a special event.");
                      return;
                    }
                    setPlannerError("");
                    setPreview(null);
                    setEvents((current) => [...current, {
                      key: crypto.randomUUID(),
                      campId: camp.id,
                      title: "",
                      date: monthStart,
                      startTime: "20:00",
                      endTime: "21:00",
                      minimumTrainers: Math.min(2, Math.max(1, activeTrainers.length)),
                      targetTrainers: Math.min(2, Math.max(1, activeTrainers.length)),
                      allActiveTrainers: false,
                    }]);
                  }} type="button"><Plus size={14} />Add special event</button>
                </div>
              </fieldset>

              {plannerError && <p className="camp-alert" role="alert">{plannerError}</p>}
              {preview && (
                <section className="monthly-preview" aria-live="polite">
                  <strong>Preview: {preview.sessions.length} sessions · {preview.assignments.length} trainer assignments</strong>
                  {preview.skippedExisting > 0 && <span>{preview.skippedExisting} occupied time slot(s) will be skipped.</span>}
                  {preview.understaffed.length > 0 && <span className="monthly-preview-warning">{preview.understaffed.length} session(s) will be below minimum crew size. Review the roster after saving.</span>}
                  <div className="monthly-preview-list">
                    {preview.sessions.slice(0, 4).map((session) => {
                      const camp = campById.get(session.campId);
                      const crew = preview.assignments.filter((item) => item.sessionId === session.id);
                      const leader = crew.find((item) => item.role === "leader");
                      const helpers = crew.filter((item) => item.role === "helper");
                      return <span key={session.id}>{formatDate(session.date)} · {camp?.name}: {session.title} · L {trainerById.get(leader?.trainerId ?? "")?.name ?? "unassigned"}{helpers.length ? ` · H ${helpers.map((item) => trainerById.get(item.trainerId)?.name ?? "trainer").join(", ")}` : ""}</span>;
                    })}
                    {preview.sessions.length > 4 && <span>and {preview.sessions.length - 4} more…</span>}
                  </div>
                </section>
              )}
              <div className="modal-actions">
                <button className="secondary-button" disabled={plannerBusy} onClick={() => setPlannerOpen(false)} type="button">Cancel</button>
                {preview
                  ? <button className="primary-button" disabled={plannerBusy} onClick={() => void savePreview()} type="button">{plannerBusy ? "Saving…" : "Save monthly plan"}</button>
                  : <button className="primary-button" disabled={plannerBusy} type="submit">Preview schedule</button>}
              </div>
            </form>
          </section>
        </div>
      )}
    </AppShell>
  );
}
