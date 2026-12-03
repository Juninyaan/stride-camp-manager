"use client";

import Link from "next/link";
import { useMemo, useState, type FormEvent } from "react";
import { ArrowLeft, CalendarDays, ChevronLeft, ChevronRight, Printer, Plus, Trash2 } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { ModuleHeading } from "@/components/module-heading";
import {
  defaultSessionWeekdays,
  clearSessionStaffing,
  formatDate,
  formatLongDate,
  insertScheduleSessions,
  localDate,
  saveSessionStaffing,
  sortSessions,
  toIso,
  validateSession,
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
type CampCrewDraft = { leaderId: string; helperIds: string[] };
type CalendarSessionDraft = { id?: string; campId: string; title: string; date: string; startTime: string; endTime: string };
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
  const [campCrews, setCampCrews] = useState<Record<string, CampCrewDraft>>({});
  const [leavePeriods, setLeavePeriods] = useState<LeaveDraft[]>([]);
  const [excludedDates, setExcludedDates] = useState("");
  const [events, setEvents] = useState<EventDraft[]>([]);
  const [preview, setPreview] = useState<MonthlyScheduleResult | null>(null);
  const [sessionDraft, setSessionDraft] = useState<CalendarSessionDraft | null>(null);
  const [sessionLeaderId, setSessionLeaderId] = useState("");
  const [sessionHelperIds, setSessionHelperIds] = useState<string[]>([]);
  const [sessionError, setSessionError] = useState("");
  const [sessionBusy, setSessionBusy] = useState(false);
  const [draggedSessionId, setDraggedSessionId] = useState("");
  const [dropTargetDate, setDropTargetDate] = useState("");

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
    const planningCamps = data.camps.filter((camp) => !camp.archivedAt && camp.startDate <= endOfMonth && camp.endDate >= monthStart);
    setSelectedCampIds(planningCamps.map((camp) => camp.id));
    const activeTrainerIds = new Set(activeTrainers.map((trainer) => trainer.id));
    setCampCrews(Object.fromEntries(planningCamps.map((camp) => {
      const campSessions = sortSessions(sessions.filter((session) =>
        session.campId === camp.id && session.date.startsWith(`${month}-`),
      ));
      const currentCrew = campSessions
        .map((session) => assignments.filter((assignment) => assignment.sessionId === session.id))
        .find((crew) => crew.some((assignment) => assignment.role === "leader" && activeTrainerIds.has(assignment.trainerId)));
      const leaderId = currentCrew?.find((assignment) => assignment.role === "leader" && activeTrainerIds.has(assignment.trainerId))?.trainerId ?? "";
      return [camp.id, {
        leaderId,
        helperIds: currentCrew?.filter((assignment) => assignment.role === "helper" && activeTrainerIds.has(assignment.trainerId))
          .map((assignment) => assignment.trainerId) ?? [],
      }];
    })));
    setCampRules(planningCamps.map((camp) => ({
      campId: camp.id,
      title: /new\s*batch/i.test(camp.name) ? "New Batch" : /regular/i.test(camp.name) ? "Regular class" : "Training session",
      weekdays: camp.regularDays.length ? camp.regularDays : defaultSessionWeekdays(camp.location) ?? [],
      startTime: camp.regularStartTime || "20:00",
      endTime: camp.regularEndTime || "21:00",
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

  function updateCampCrew(campId: string, update: Partial<CampCrewDraft>) {
    setPreview(null);
    setCampCrews((current) => {
      const crew = current[campId] ?? { leaderId: "", helperIds: [] };
      return { ...current, [campId]: { ...crew, ...update } };
    });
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
      const manualAssignments = result.sessions.flatMap((session) => {
        const event = events.find((item) =>
          item.campId === session.campId && item.date === session.date && item.title.trim() === session.title &&
          item.startTime === session.startTime && item.endTime === session.endTime,
        );
        const crew = event?.allActiveTrainers
          ? { leaderId: activeTrainers[0]?.id ?? "", helperIds: activeTrainers.slice(1).map((trainer) => trainer.id) }
          : campCrews[session.campId];
        if (!crew?.leaderId) return [];
        return [
          { sessionId: session.id, trainerId: crew.leaderId, role: "leader" as const },
          ...crew.helperIds.filter((trainerId) => trainerId !== crew.leaderId)
            .map((trainerId) => ({ sessionId: session.id, trainerId, role: "helper" as const })),
        ];
      });
      for (const assignment of manualAssignments) {
        const proposedSession = result.sessions.find((session) => session.id === assignment.sessionId);
        if (!proposedSession) continue;
        const onLeave = leavePeriods.some((period) =>
          period.trainerId === assignment.trainerId &&
          period.startDate <= proposedSession.date && period.endDate >= proposedSession.date,
        );
        if (onLeave) {
          const trainer = trainerById.get(assignment.trainerId)?.name ?? "A selected trainer";
          throw new Error(`${trainer} is marked as on leave on ${formatDate(proposedSession.date)}.`);
        }
        const existingConflict = sessions.find((session) =>
          session.status !== "cancelled" && session.date === proposedSession.date &&
          session.startTime < proposedSession.endTime && session.endTime > proposedSession.startTime &&
          assignments.some((current) => current.sessionId === session.id && current.trainerId === assignment.trainerId),
        );
        if (existingConflict) {
          const trainer = trainerById.get(assignment.trainerId)?.name ?? "A selected trainer";
          throw new Error(`${trainer} is already assigned to ${existingConflict.title} on ${formatDate(proposedSession.date)}.`);
        }
        const plannedConflict = manualAssignments.find((other) => {
          if (other.sessionId === assignment.sessionId || other.trainerId !== assignment.trainerId) return false;
          const otherSession = result.sessions.find((session) => session.id === other.sessionId);
          return Boolean(otherSession && otherSession.date === proposedSession.date &&
            otherSession.startTime < proposedSession.endTime && otherSession.endTime > proposedSession.startTime);
        });
        if (plannedConflict) {
          const trainer = trainerById.get(assignment.trainerId)?.name ?? "A selected trainer";
          throw new Error(`${trainer} is assigned to overlapping sessions on ${formatDate(proposedSession.date)}. Choose a different crew.`);
        }
      }
      const understaffed = result.sessions.flatMap((session) => {
        const event = events.find((item) =>
          item.campId === session.campId && item.date === session.date && item.title.trim() === session.title &&
          item.startTime === session.startTime && item.endTime === session.endTime,
        );
        const rule = selectedRules.find((item) => item.campId === session.campId);
        const minimumTrainers = event
          ? (event.allActiveTrainers ? activeTrainers.length : event.minimumTrainers)
          : rule?.staffingChangeDate && session.date >= rule.staffingChangeDate
            ? rule.minimumTrainersAfter ?? rule.minimumTrainers
            : rule?.minimumTrainers ?? 1;
        const assignedTrainers = manualAssignments.filter((assignment) => assignment.sessionId === session.id).length;
        return assignedTrainers < minimumTrainers
          ? [{ sessionId: session.id, minimumTrainers, assignedTrainers }]
          : [];
      });
      if (!result.sessions.length) {
        throw new Error(result.skippedExisting
          ? "Every matching date already has a session at that time."
          : "No camp dates match the selected month and weekdays.");
      }
      setPreview({ ...result, assignments: manualAssignments, understaffed });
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

  function openSessionEditor(date: string, session?: CampSession) {
    const eligibleCamps = data.camps.filter((camp) => !camp.archivedAt && camp.startDate <= date && camp.endDate >= date);
    const camp = session ? campById.get(session.campId) : eligibleCamps[0];
    if (!camp) {
      setActionError("There is no camp running on this date. Add or adjust a camp before creating a session.");
      return;
    }

    const crew = session ? assignments.filter((assignment) => assignment.sessionId === session.id) : [];
    const defaultCrew = campCrews[camp.id];
    setSessionDraft({
      id: session?.id,
      campId: camp.id,
      title: session?.title ?? "Training session",
      date,
      startTime: session?.startTime ?? "20:00",
      endTime: session?.endTime ?? "21:00",
    });
    setSessionLeaderId(session
      ? crew.find((assignment) => assignment.role === "leader")?.trainerId ?? ""
      : defaultCrew?.leaderId ?? "");
    setSessionHelperIds(session
      ? crew.filter((assignment) => assignment.role === "helper").map((assignment) => assignment.trainerId)
      : defaultCrew?.helperIds ?? []);
    setSessionError("");
    setActionError("");
    setSessionBusy(false);
  }

  async function saveCalendarSession(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionDraft || sessionBusy) return;
    const draft = sessionDraft;
    const camp = campById.get(draft.campId);
    if (!camp) {
      setSessionError("Choose a valid camp for this session.");
      return;
    }
    if (!draft.title.trim()) {
      setSessionError("Enter a session label.");
      return;
    }
    const validationError = validateSession(camp, draft.date, draft.startTime, draft.endTime);
    if (validationError) {
      setSessionError(validationError);
      return;
    }

    const existing = sessions.find((session) => session.id === draft.id);
    const duplicateSlot = sessions.find((session) =>
      session.id !== draft.id && session.status !== "cancelled" &&
      session.campId === draft.campId && session.date === draft.date &&
      session.startTime < draft.endTime && session.endTime > draft.startTime,
    );
    if (duplicateSlot) {
      setSessionError("This camp already has a session that overlaps this time.");
      return;
    }

    const trainerIds = [...new Set([sessionLeaderId, ...sessionHelperIds].filter(Boolean))];
    const inactiveTrainer = trainerIds.find((trainerId) => !activeTrainers.some((trainer) => trainer.id === trainerId));
    if (inactiveTrainer) {
      setSessionError(`${trainerById.get(inactiveTrainer)?.name ?? "A selected trainer"} is inactive. Remove them or choose an active trainer.`);
      return;
    }
    if (sessionHelperIds.length > 0 && !sessionLeaderId) {
      setSessionError("Choose an active leader before adding helpers.");
      return;
    }
    const overlappingAssignment = sessions.find((session) => {
      if (session.id === draft.id || session.status === "cancelled" || session.date !== draft.date) return false;
      if (session.startTime >= draft.endTime || session.endTime <= draft.startTime) return false;
      return assignments.some((assignment) =>
        assignment.sessionId === session.id && trainerIds.includes(assignment.trainerId),
      );
    });
    if (overlappingAssignment) {
      setSessionError(`A selected trainer is already assigned to ${overlappingAssignment.title} at this time.`);
      return;
    }

    setSessionBusy(true);
    setSessionError("");
    try {
      let savedSession: CampSession;
      if (client) {
        const values = {
          camp_id: draft.campId,
          title: draft.title.trim(),
          starts_at: toIso(draft.date, draft.startTime),
          ends_at: toIso(draft.date, draft.endTime),
        };
        const response = existing
          ? await client.from("sessions").update(values).eq("id", existing.id).select("id").single()
          : await client.from("sessions").insert(values).select("id").single();
        if (response.error || !response.data) {
          setSessionError(`Could not save this session: ${response.error?.message ?? "No session was returned."}`);
          return;
        }
        savedSession = {
          id: response.data.id,
          campId: draft.campId,
          title: draft.title.trim(),
          date: draft.date,
          startTime: draft.startTime,
          endTime: draft.endTime,
          status: existing?.status ?? "scheduled",
          cancelReason: existing?.cancelReason ?? "",
        };
      } else {
        savedSession = {
          id: existing?.id ?? crypto.randomUUID(),
          campId: draft.campId,
          title: draft.title.trim(),
          date: draft.date,
          startTime: draft.startTime,
          endTime: draft.endTime,
          status: existing?.status ?? "scheduled",
          cancelReason: existing?.cancelReason ?? "",
        };
      }

      setSessionsOverride(sortSessions([
        ...sessions.filter((session) => session.id !== savedSession.id),
        savedSession,
      ]));
      setSessionDraft({ ...draft, id: savedSession.id });

      const crewAssignments: SessionTrainer[] = sessionLeaderId
        ? [
            { sessionId: savedSession.id, trainerId: sessionLeaderId, role: "leader" },
            ...sessionHelperIds.filter((trainerId) => trainerId !== sessionLeaderId)
              .map((trainerId) => ({ sessionId: savedSession.id, trainerId, role: "helper" as const })),
          ]
        : [];
      const staffingError = sessionLeaderId
        ? await saveSessionStaffing(client, [savedSession.id], crewAssignments)
        : await clearSessionStaffing(client, [savedSession.id]);
      if (staffingError) {
        setSessionError(`Session saved, but trainer assignments could not be updated: ${staffingError}`);
        return;
      }
      setStaffOverride([
        ...assignments.filter((assignment) => assignment.sessionId !== savedSession.id),
        ...crewAssignments,
      ]);
      setNotice(sessionLeaderId
        ? `Saved “${savedSession.title}” and its trainer crew.`
        : `Saved “${savedSession.title}” with no trainers assigned.`);
      setSessionDraft(null);
    } catch (problem) {
      setSessionError(problem instanceof Error ? `Could not save this session: ${problem.message}` : "Could not save this session.");
    } finally {
      setSessionBusy(false);
    }
  }

  async function unassignCalendarSession() {
    if (!sessionDraft?.id || sessionBusy) return;
    setSessionBusy(true);
    setSessionError("");
    try {
      const staffingError = await clearSessionStaffing(client, [sessionDraft.id]);
      if (staffingError) {
        setSessionError(`Could not remove trainers from this session: ${staffingError}`);
        return;
      }
      setStaffOverride(assignments.filter((assignment) => assignment.sessionId !== sessionDraft.id));
      setSessionLeaderId("");
      setSessionHelperIds([]);
      setNotice("Trainer crew removed from this session only.");
    } catch (problem) {
      setSessionError(problem instanceof Error ? `Could not remove trainers: ${problem.message}` : "Could not remove trainers.");
    } finally {
      setSessionBusy(false);
    }
  }

  async function deleteCalendarSession() {
    if (!sessionDraft?.id || sessionBusy) return;
    const target = sessions.find((session) => session.id === sessionDraft.id);
    if (!target) {
      setSessionError("This session is no longer available. Reload the calendar and try again.");
      return;
    }
    if (data.attendance.some((record) => record.sessionId === target.id)) {
      setSessionError("This session has attendance history and cannot be deleted. Cancel it instead to preserve the records.");
      return;
    }
    if (!window.confirm(`Permanently delete “${target.title}” on ${formatLongDate(target.date)}? This cannot be undone.`)) return;

    setSessionBusy(true);
    setSessionError("");
    try {
      if (client) {
        const { error } = await client.from("sessions").delete().eq("id", target.id);
        if (error) {
          setSessionError(`Could not delete session: ${error.message}`);
          return;
        }
      }
      setSessionsOverride(sessions.filter((session) => session.id !== target.id));
      setStaffOverride(assignments.filter((assignment) => assignment.sessionId !== target.id));
      setNotice(`Deleted “${target.title}”.`);
      setSessionDraft(null);
    } catch (problem) {
      setSessionError(problem instanceof Error ? `Could not delete session: ${problem.message}` : "Could not delete session.");
    } finally {
      setSessionBusy(false);
    }
  }

  async function moveCalendarSession(session: CampSession, date: string) {
    if (session.date === date) return;
    const camp = campById.get(session.campId);
    if (!camp) {
      setActionError("Could not move this session because its camp could not be found.");
      return;
    }
    const validationError = validateSession(camp, date, session.startTime, session.endTime);
    if (validationError) {
      setActionError(validationError);
      return;
    }
    const duplicateSlot = sessions.find((other) =>
      other.id !== session.id && other.status !== "cancelled" &&
      other.campId === session.campId && other.date === date &&
      other.startTime < session.endTime && other.endTime > session.startTime,
    );
    if (duplicateSlot) {
      setActionError("This camp already has a session that overlaps that time.");
      return;
    }
    const assignedTrainerIds = assignments
      .filter((assignment) => assignment.sessionId === session.id)
      .map((assignment) => assignment.trainerId);
    const trainerConflict = sessions.find((other) =>
      other.id !== session.id && other.status !== "cancelled" && other.date === date &&
      other.startTime < session.endTime && other.endTime > session.startTime &&
      assignments.some((assignment) =>
        assignment.sessionId === other.id && assignedTrainerIds.includes(assignment.trainerId),
      ),
    );
    if (trainerConflict) {
      const trainerId = assignments.find((assignment) =>
        assignment.sessionId === trainerConflict.id && assignedTrainerIds.includes(assignment.trainerId),
      )?.trainerId;
      const trainerName = trainerById.get(trainerId ?? "")?.name ?? "A trainer";
      setActionError(`${trainerName} is already assigned to ${trainerConflict.title} at the new time.`);
      return;
    }
    if (data.attendance.some((record) => record.sessionId === session.id) &&
      !window.confirm(`“${session.title}” already has attendance recorded. Move it to ${formatLongDate(date)} anyway?`)) return;

    setActionError("");
    setNotice("");
    try {
      const rescheduling = session.status === "cancelled";
      if (client) {
        const { error } = await client.from("sessions").update({
          starts_at: toIso(date, session.startTime),
          ends_at: toIso(date, session.endTime),
          ...(rescheduling ? { status: "scheduled", cancel_reason: null } : {}),
        }).eq("id", session.id);
        if (error) {
          setActionError(`Could not move session: ${error.message}`);
          return;
        }
      }
      setSessionsOverride(sortSessions(sessions.map((item) => item.id === session.id
        ? { ...item, date, ...(rescheduling ? { status: "scheduled" as const, cancelReason: "" } : {}) }
        : item)));
      setNotice(`Moved “${session.title}” to ${formatLongDate(date)}.`);
    } catch (problem) {
      setActionError(problem instanceof Error ? `Could not move session: ${problem.message}` : "Could not move this session.");
    }
  }

  return (
    <AppShell active="calendar" breadcrumb="Calendar" campCount={data.camps.length} athleteCount={data.participants.length}>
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
                <article
                  aria-label={formatLongDate(date)}
                  className={`monthly-calendar-day${date === today ? " monthly-calendar-today" : ""}${dropTargetDate === date ? " monthly-calendar-drop-target" : ""}`}
                  key={date}
                  onDragOver={(event) => {
                    if (!draggedSessionId) return;
                    event.preventDefault();
                    setDropTargetDate(date);
                  }}
                  onDragLeave={(event) => {
                    if (event.currentTarget === event.target) setDropTargetDate("");
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    const sessionId = event.dataTransfer.getData("text/plain") || draggedSessionId;
                    const movingSession = sessions.find((session) => session.id === sessionId);
                    if (movingSession) void moveCalendarSession(movingSession, date);
                    setDraggedSessionId("");
                    setDropTargetDate("");
                  }}
                >
                  <header>
                    <span>{Number(date.slice(-2))}</span>
                    <div className="monthly-day-header-actions">
                      {sessionsByDate.has(date) && <small>{sessionsByDate.get(date)?.length} session{sessionsByDate.get(date)?.length === 1 ? "" : "s"}</small>}
                      <button aria-label={`Add session on ${formatLongDate(date)}`} className="monthly-add-session" onClick={() => openSessionEditor(date)} type="button"><Plus size={12} />Add</button>
                    </div>
                  </header>
                  <div className="monthly-day-sessions">
                    {(sessionsByDate.get(date) ?? []).map((session) => {
                      const camp = campById.get(session.campId);
                      const crew = trainerNames(session.id);
                      return (
                        <button
                          aria-label={`${session.status === "completed" ? "Completed" : session.status === "cancelled" ? "Cancelled" : "Edit"} ${session.title} on ${formatLongDate(session.date)}`}
                          className={`monthly-session-card${session.status === "cancelled" ? " monthly-session-cancelled" : session.status === "completed" ? " monthly-session-completed" : ""}`}
                          draggable={session.status !== "completed"}
                          key={session.id}
                          onClick={() => openSessionEditor(session.date, session)}
                          onDragEnd={() => { setDraggedSessionId(""); setDropTargetDate(""); }}
                          onDragStart={(event) => {
                            event.dataTransfer.setData("text/plain", session.id);
                            event.dataTransfer.effectAllowed = "move";
                            setDraggedSessionId(session.id);
                          }}
                          type="button"
                        >
                          <strong>{session.title}</strong>
                          {session.status !== "scheduled" && <span>{session.status === "completed" ? "Completed" : "Cancelled"}</span>}
                          <span>{camp?.location ?? camp?.name ?? "Camp"} · {session.startTime}</span>
                          <span><b>L</b> {crew.leader}</span>
                          <span><b>H</b> {crew.helpers}</span>
                          <span className="monthly-session-hint">Edit · drag to move</span>
                        </button>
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
                      <thead><tr><th>Date</th><th>Session</th><th>Leader</th><th>Helper(s)</th><th>Actions</th></tr></thead>
                      <tbody>{items.map((session) => {
                        const crew = trainerNames(session.id);
                        return <tr key={session.id}><td>{formatDate(session.date)}</td><td>{session.title} · {session.startTime}–{session.endTime}</td><td>{crew.leader}</td><td>{crew.helpers}</td><td><button className="text-button monthly-edit-session" onClick={() => openSessionEditor(session.date, session)} type="button">Edit crew</button></td></tr>;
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
              <p className="planner-help">Choose the camps, weekly days, times, and lead trainer. That crew is copied to each new session for the camp; click any session later to edit it or remove its trainers.</p>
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
                            <label>Lead trainer<select onChange={(event) => {
                              const crew = campCrews[camp.id] ?? { leaderId: "", helperIds: [] };
                              updateCampCrew(camp.id, {
                                leaderId: event.target.value,
                                helperIds: crew.helperIds.filter((trainerId) => trainerId !== event.target.value),
                              });
                            }} value={campCrews[camp.id]?.leaderId ?? ""}>
                              <option value="">Leave unassigned</option>
                              {activeTrainers.map((trainer) => <option key={trainer.id} value={trainer.id}>{trainer.name}</option>)}
                            </select></label>
                            <fieldset className="planner-fieldset monthly-helper-fieldset"><legend>Other trainers <span>(optional)</span></legend>
                              <div className="monthly-trainer-options">
                                {activeTrainers.map((trainer) => (
                                  <label className="monthly-trainer-option" key={trainer.id}>
                                    <input
                                      checked={campCrews[camp.id]?.helperIds.includes(trainer.id) ?? false}
                                      disabled={!campCrews[camp.id]?.leaderId || campCrews[camp.id]?.leaderId === trainer.id}
                                      onChange={(event) => {
                                        const crew = campCrews[camp.id] ?? { leaderId: "", helperIds: [] };
                                        updateCampCrew(camp.id, {
                                          helperIds: event.target.checked
                                            ? [...crew.helperIds, trainer.id]
                                            : crew.helperIds.filter((trainerId) => trainerId !== trainer.id),
                                        });
                                      }}
                                      type="checkbox"
                                    />
                                    {trainer.name}
                                  </label>
                                ))}
                                {!activeTrainers.length && <span className="field-hint">Add an active trainer to assign session crews.</span>}
                              </div>
                            </fieldset>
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
                            <details className="monthly-advanced-options monthly-camp-advanced">
                              <summary>Staffing requirements</summary>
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
                            </details>
                          </div>
                        )}
                      </section>
                    );
                  })}
                  {!campRules.length && <p className="planner-help">No camps overlap this month. Create or extend a camp before planning its sessions.</p>}
                </div>
              </fieldset>

              <details className="monthly-advanced-options">
                <summary>Advanced options: dates off, trainer leave, and special events</summary>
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
              </details>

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

      {sessionDraft && (
        <div className="modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !sessionBusy) setSessionDraft(null);
        }}>
          <section aria-labelledby="monthly-session-title" aria-modal="true" className="camp-modal monthly-session-modal" role="dialog">
            <div className="modal-heading">
              <div><span className="modal-icon"><CalendarDays size={18} /></span><h2 id="monthly-session-title">{sessionDraft.id ? "Edit session" : "Add session"}</h2><p>Set the session details and choose its trainer crew.</p></div>
              <button aria-label="Close dialog" className="icon-button" disabled={sessionBusy} onClick={() => setSessionDraft(null)} type="button">×</button>
            </div>
            <form className="camp-form monthly-session-form" onSubmit={(event) => void saveCalendarSession(event)}>
              <label>Camp<select disabled={sessionBusy} onChange={(event) => setSessionDraft({ ...sessionDraft, campId: event.target.value })} required value={sessionDraft.campId}>
                {data.camps.filter((camp) =>
                  (camp.startDate <= sessionDraft.date && camp.endDate >= sessionDraft.date) || camp.id === sessionDraft.campId,
                ).map((camp) => <option key={camp.id} value={camp.id}>{camp.name} · {camp.location}</option>)}
              </select></label>
              <label>Session label<input disabled={sessionBusy} maxLength={120} onChange={(event) => setSessionDraft({ ...sessionDraft, title: event.target.value })} required value={sessionDraft.title} /></label>
              <label>Date<input disabled={sessionBusy} max={campById.get(sessionDraft.campId)?.endDate} min={campById.get(sessionDraft.campId)?.startDate} onChange={(event) => setSessionDraft({ ...sessionDraft, date: event.target.value })} required type="date" value={sessionDraft.date} /></label>
              <div className="form-row">
                <label>Start time<input disabled={sessionBusy} onChange={(event) => setSessionDraft({ ...sessionDraft, startTime: event.target.value })} required type="time" value={sessionDraft.startTime} /></label>
                <label>End time<input disabled={sessionBusy} onChange={(event) => setSessionDraft({ ...sessionDraft, endTime: event.target.value })} required type="time" value={sessionDraft.endTime} /></label>
              </div>
              <label>Lead trainer<select disabled={sessionBusy} onChange={(event) => {
                const leaderId = event.target.value;
                setSessionLeaderId(leaderId);
                setSessionHelperIds((current) => current.filter((trainerId) => trainerId !== leaderId));
              }} value={sessionLeaderId}>
                <option value="">Unassigned</option>
                {data.trainers.filter((trainer) => trainer.active || trainer.id === sessionLeaderId)
                  .map((trainer) => <option disabled={!trainer.active} key={trainer.id} value={trainer.id}>{trainer.name}{trainer.active ? "" : " (inactive)"}</option>)}
              </select></label>
              <fieldset className="planner-fieldset monthly-helper-fieldset"><legend>Other trainers <span>(optional)</span></legend>
                <div className="monthly-trainer-options">
                  {data.trainers.filter((trainer) => trainer.active || sessionHelperIds.includes(trainer.id)).map((trainer) => (
                    <label className="monthly-trainer-option" key={trainer.id}>
                      <input
                        checked={sessionHelperIds.includes(trainer.id)}
                        disabled={sessionBusy || sessionLeaderId === trainer.id ||
                          ((!sessionLeaderId || !trainer.active) && !sessionHelperIds.includes(trainer.id))}
                        onChange={(event) => setSessionHelperIds((current) => event.target.checked
                          ? [...current, trainer.id]
                          : current.filter((trainerId) => trainerId !== trainer.id))}
                        type="checkbox"
                      />
                      {trainer.name}{trainer.active ? "" : " (inactive)"}
                    </label>
                  ))}
                  {!activeTrainers.length && <span className="field-hint">No active trainers are available to assign.</span>}
                </div>
              </fieldset>
              {sessionError && <p className="camp-alert" role="alert">{sessionError}</p>}
              <p className="field-hint">Removing the crew affects this session only. It will not change other sessions in the camp series.</p>
              <div className="modal-actions">
                {sessionDraft.id && <button className="text-button monthly-unassign-button" disabled={sessionBusy} onClick={() => void unassignCalendarSession()} type="button">Unassign trainers</button>}
                {sessionDraft.id && <button className="row-delete" disabled={sessionBusy} onClick={() => void deleteCalendarSession()} type="button">Delete session</button>}
                <span className="modal-actions-spacer" />
                <button className="secondary-button" disabled={sessionBusy} onClick={() => setSessionDraft(null)} type="button">Cancel</button>
                <button className="primary-button" disabled={sessionBusy} type="submit">{sessionBusy ? "Saving…" : "Save session"}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </AppShell>
  );
}
