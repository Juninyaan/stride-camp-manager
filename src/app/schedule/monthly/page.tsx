"use client";

import { Suspense, useMemo, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { CalendarDays, Check, ChevronLeft, ChevronRight, Dumbbell, Printer, Plus, Trash2, Users, X } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AppShell } from "@/components/app-shell";
import { ModuleHeading } from "@/components/module-heading";
import { SessionImport } from "@/components/session-import";
import {
  defaultSessionWeekdays,
  clearSessionStaffing,
  formatDate,
  formatLongDate,
  avatarFor,
  fullName,
  initialsOf,
  isAssignedToCampOnDate,
  insertScheduleSessions,
  localDate,
  saveAttendanceFor,
  saveSessionStaffing,
  sortSessions,
  toIso,
  validateSession,
  type AttendanceRecord,
  type AttendanceStatus,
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
import { summarizeSessionAttendance } from "@/lib/report-analytics";
import { useCampWorkspace } from "@/lib/use-camp-workspace";
import { useSupabase } from "@/lib/supabase-context";
import { notifyTelegram } from "@/lib/telegram-notifications";

type LeaveDraft = TrainerLeavePeriod & { key: string };
type EventDraft = MonthlyOneOffEvent & { key: string; allActiveTrainers: boolean };
type CampCrewDraft = { leaderId: string; helperIds: string[] };
type CalendarSessionDraft = { id?: string; campId: string; title: string; date: string; startTime: string; endTime: string };
type SavedWorkout = { id: string; name: string; exercises: unknown[]; assignedSessionId?: string };

const weekdays = [
  { value: 1, label: "Mon" }, { value: 2, label: "Tue" }, { value: 3, label: "Wed" },
  { value: 4, label: "Thu" }, { value: 5, label: "Fri" }, { value: 6, label: "Sat" },
  { value: 0, label: "Sun" },
];
const attendanceOptions: { value: AttendanceStatus; label: string }[] = [
  { value: "present", label: "Present" },
  { value: "absent", label: "Absent" },
  { value: "excused", label: "Excused" },
];
const attendanceStatusLabels: Record<AttendanceStatus, string> = {
  present: "Present",
  absent: "Absent",
  excused: "Excused",
};
const WORKOUT_STORAGE_KEY = "stride-workouts-v1";
const WORKOUT_ASSIGNMENTS_KEY = "stride-workout-session-assignments-v1";

function MonthlyScheduleContent() {
  const { data, loading, error: loadError, client } = useCampWorkspace();
  const { session } = useSupabase();
  const searchParams = useSearchParams();
  const today = localDate();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [campFilter, setCampFilter] = useState(searchParams.get("camp") ?? "");
  const [sessionsOverride, setSessionsOverride] = useState<CampSession[] | null>(null);
  const [staffOverride, setStaffOverride] = useState<SessionTrainer[] | null>(null);
  const [attendanceOverride, setAttendanceOverride] = useState<AttendanceRecord[] | null>(null);
  const [attendanceSessionId, setAttendanceSessionId] = useState("");
  const [attendanceDraft, setAttendanceDraft] = useState<Record<string, AttendanceStatus>>({});
  const [attendanceVisitorIds, setAttendanceVisitorIds] = useState<string[]>([]);
  const [attendanceBusy, setAttendanceBusy] = useState(false);
  const [attendanceError, setAttendanceError] = useState("");
  const [scheduleView, setScheduleView] = useState<"calendar" | "attendance">("attendance");
  const [attendanceLayout, setAttendanceLayout] = useState<"session" | "client">("session");
  const [clientAttendanceSearch, setClientAttendanceSearch] = useState("");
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
  const [savedWorkouts, setSavedWorkouts] = useState<SavedWorkout[]>(() => { try { if (typeof window === "undefined") return []; const raw = window.localStorage.getItem(WORKOUT_STORAGE_KEY); return raw ? JSON.parse(raw) as SavedWorkout[] : []; } catch { return []; } });
  const [workoutAssignments, setWorkoutAssignments] = useState<Record<string, string>>(() => { try { if (typeof window === "undefined") return {}; const raw = window.localStorage.getItem(WORKOUT_ASSIGNMENTS_KEY); return raw ? JSON.parse(raw) as Record<string, string> : {}; } catch { return {}; } });
  const [sessionWorkoutId, setSessionWorkoutId] = useState("");
  const [draggedSessionId, setDraggedSessionId] = useState("");
  const [dropTargetDate, setDropTargetDate] = useState("");
  const [expandedDate, setExpandedDate] = useState("");

  const sessions = sessionsOverride ?? data.sessions;
  const assignments = staffOverride ?? data.sessionTrainers;
  const attendance = attendanceOverride ?? data.attendance;
  const campById = useMemo(() => new Map(data.camps.map((camp) => [camp.id, camp])), [data.camps]);
  const participantById = useMemo(() => new Map(data.participants.map((participant) => [participant.id, participant])), [data.participants]);
  const trainerById = useMemo(() => new Map(data.trainers.map((trainer) => [trainer.id, trainer])), [data.trainers]);
  const activeTrainers = data.trainers.filter((trainer) => trainer.active);
  const maxCrewSize = Math.max(2, data.trainers.length);
  const monthStart = `${month}-01`;
  const days = monthDates(month);
  const visibleSessions = sortSessions(sessions.filter((session) =>
    session.date.startsWith(`${month}-`) && (!campFilter || session.campId === campFilter),
  ));
  const importCamp = campFilter ? campById.get(campFilter) : undefined;
  const sessionsByDate = new Map<string, CampSession[]>();
  visibleSessions.forEach((session) => sessionsByDate.set(session.date, [...(sessionsByDate.get(session.date) ?? []), session]));
  const calendarCells: (string | null)[] = [
    ...Array((new Date(`${days[0]}T12:00:00`).getDay() + 6) % 7).fill(null),
    ...days,
  ];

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

  function attendanceRosterFor(target: CampSession) {
    const recorded = new Set(attendance.filter((record) => record.sessionId === target.id).map((record) => record.participantId));
    return data.participants
      .filter((participant) => recorded.has(participant.id) ||
        (!participant.archivedAt && isAssignedToCampOnDate(
          participant.id, target.campId, target.date, data.registrations, data.transfers,
        )))
      .sort((a, b) => a.lastName.localeCompare(b.lastName));
  }

  function openAttendance(target: CampSession) {
    if (target.status === "cancelled") return;
    const records = attendance.filter((record) => record.sessionId === target.id);
    const draft: Record<string, AttendanceStatus> = {};
    records.forEach((record) => { draft[record.participantId] = record.status; });
    const assignedIds = new Set(attendanceRosterFor(target).map((participant) => participant.id));
    setAttendanceDraft(draft);
    setAttendanceVisitorIds(records.map((record) => record.participantId).filter((id) => !assignedIds.has(id)));
    setAttendanceError("");
    setAttendanceSessionId(target.id);
  }

  function setAttendanceStatus(participantId: string, status: AttendanceStatus) {
    setAttendanceDraft((current) => {
      const next = { ...current };
      if (next[participantId] === status) delete next[participantId];
      else next[participantId] = status;
      return next;
    });
  }

  async function saveCalendarAttendance() {
    const target = sessions.find((session) => session.id === attendanceSessionId);
    if (!target || attendanceBusy) return;
    if (target.status === "cancelled") {
      setAttendanceError("Attendance cannot be saved for a cancelled session.");
      return;
    }

    const entries = Object.entries(attendanceDraft) as [string, AttendanceStatus][];
    const markedIds = new Set(entries.map(([participantId]) => participantId));
    const clearedIds = attendance
      .filter((record) => record.sessionId === target.id && !markedIds.has(record.participantId))
      .map((record) => record.participantId);

    setAttendanceBusy(true);
    setAttendanceError("");
    try {
      const failure = await saveAttendanceFor(client, target.id, entries, clearedIds);
      if (failure) {
        setAttendanceError(`Could not save attendance: ${failure}`);
        return;
      }

      setAttendanceOverride([
        ...attendance.filter((record) => record.sessionId !== target.id),
        ...entries.map(([participantId, status]) => ({ sessionId: target.id, participantId, status })),
      ]);
      if (client) {
        const { error } = await client.from("sessions").update({ status: "completed" }).eq("id", target.id);
        if (error) {
          setAttendanceError(`Attendance was saved, but the session could not be marked completed: ${error.message}`);
          return;
        }
      }

      setSessionsOverride(sortSessions(sessions.map((session) =>
        session.id === target.id ? { ...session, status: "completed" } : session,
      )));
      setNotice(`Saved attendance for “${target.title}”.`);
      void notifyTelegram(session, "attendance_saved", {
        sessionTitle: target.title,
        sessionDate: target.date,
        present: entries.filter(([, status]) => status === "present").length,
        absent: entries.filter(([, status]) => status === "absent").length,
        excused: entries.filter(([, status]) => status === "excused").length,
        presentNames: entries.filter(([, status]) => status === "present").map(([id]) => { const person = attendanceRoster.find((item) => item.id === id); return person ? fullName(person) : "Client"; }),
        absentNames: entries.filter(([, status]) => status === "absent").map(([id]) => { const person = attendanceRoster.find((item) => item.id === id); return person ? fullName(person) : "Client"; }),
        excusedNames: entries.filter(([, status]) => status === "excused").map(([id]) => { const person = attendanceRoster.find((item) => item.id === id); return person ? fullName(person) : "Client"; }),
        unmarkedNames: attendanceRoster.filter((person) => !attendanceDraft[person.id]).map((person) => fullName(person)),
      });
      setScheduleView("attendance");
      setAttendanceSessionId("");
    } catch (problem) {
      setAttendanceError(`Could not save attendance: ${problem instanceof Error ? problem.message : "Unknown error"}`);
    } finally {
      setAttendanceBusy(false);
    }
  }

  function closeAttendance() {
    if (attendanceBusy) return;
    setAttendanceSessionId("");
    setAttendanceError("");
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
    const camp = session ? campById.get(session.campId) : eligibleCamps.find((item) => item.id === campFilter) ?? eligibleCamps[0];
    if (!camp) {
      setActionError("There is no camp running on this date. Add or adjust a camp before creating a session.");
      return;
    }

    const crew = session ? assignments.filter((assignment) => assignment.sessionId === session.id) : [];
    const defaultCrew = campCrews[camp.id];
    setSessionWorkoutId(session ? workoutAssignments[session.id] ?? savedWorkouts.find((workout) => workout.assignedSessionId === session.id)?.id ?? "" : "");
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

  function saveWorkoutAssignment(sessionId: string, workoutId: string) {
    const next = { ...workoutAssignments };
    if (workoutId) next[sessionId] = workoutId;
    else delete next[sessionId];
    setWorkoutAssignments(next);
    window.localStorage.setItem(WORKOUT_ASSIGNMENTS_KEY, JSON.stringify(next));
    setSavedWorkouts((current) => current.map((workout) => ({
      ...workout,
      assignedSessionId: workout.id === workoutId ? sessionId : workout.assignedSessionId === sessionId ? "" : workout.assignedSessionId,
    })));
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
      saveWorkoutAssignment(savedSession.id, sessionWorkoutId);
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
    if (attendance.some((record) => record.sessionId === target.id)) {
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
      saveWorkoutAssignment(target.id, "");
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
    if (attendance.some((record) => record.sessionId === session.id) &&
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

  const attendanceSession = sessions.find((session) => session.id === attendanceSessionId);
  const attendanceRoster = attendanceSession
    ? [...new Map([
      ...attendanceRosterFor(attendanceSession),
      ...data.participants.filter((participant) => attendanceVisitorIds.includes(participant.id)),
    ].map((participant) => [participant.id, participant])).values()]
    : [];
  const attendanceDraftCount = (status: AttendanceStatus) =>
    Object.values(attendanceDraft).filter((value) => value === status).length;
  const sessionAttendanceSummaries = visibleSessions.map((session) => {
    const roster = attendanceRosterFor(session);
    const isDue = session.status !== "cancelled" && (session.date <= today || session.status === "completed");
    const expectedParticipantIds = session.status === "cancelled"
      ? attendance.filter((record) => record.sessionId === session.id).map((record) => record.participantId)
      : roster.map((participant) => participant.id);
    return {
      session,
      roster,
      isDue,
      ...summarizeSessionAttendance(session.id, attendance, expectedParticipantIds),
    };
  });
  const dueAttendanceSummaries = sessionAttendanceSummaries.filter((summary) => summary.isDue);
  const markedAttendanceCount = dueAttendanceSummaries.reduce((total, summary) => total + summary.marked, 0);
  const presentAttendanceCount = dueAttendanceSummaries.reduce((total, summary) => total + summary.present, 0);
  const attendanceRate = markedAttendanceCount
    ? Math.round((presentAttendanceCount / markedAttendanceCount) * 100)
    : null;
  const recordedDueSessionCount = dueAttendanceSummaries.filter((summary) => summary.marked > 0).length;
  const unmarkedParticipantCount = dueAttendanceSummaries.reduce(
    (total, summary) => total + summary.unmarkedParticipantIds.length,
    0,
  );
  const sortedAttendanceSummaries = [...sessionAttendanceSummaries].sort((a, b) =>
    a.session.date.localeCompare(b.session.date) ||
    a.session.startTime.localeCompare(b.session.startTime),
  );
  const campAttendanceSessions = sessionAttendanceSummaries
    .filter(({ session }) => session.campId === campFilter && session.status !== "cancelled")
    .sort((a, b) => a.session.date.localeCompare(b.session.date) || a.session.startTime.localeCompare(b.session.startTime));
  const campAttendanceClientIds = new Set(campAttendanceSessions.flatMap(({ roster }) => roster.map((person) => person.id)));
  const normalizedClientAttendanceSearch = clientAttendanceSearch.trim().toLocaleLowerCase();
  const attendanceClientRows = [...campAttendanceClientIds]
    .map((participantId) => {
      const participant = participantById.get(participantId);
      if (!participant) return null;
      const cells = campAttendanceSessions.map((summary) => {
        const status = summary.statusByParticipant.get(participantId);
        const expected = summary.roster.some((person) => person.id === participantId);
        const cellStatus: AttendanceStatus | "unmarked" | null = status ?? (summary.isDue && expected ? "unmarked" : null);
        return {
          expected,
          status: cellStatus,
        };
      });
      const present = cells.filter((cell) => cell.status === "present").length;
      const absent = cells.filter((cell) => cell.status === "absent").length;
      const excused = cells.filter((cell) => cell.status === "excused").length;
      const unmarked = cells.filter((cell) => cell.status === "unmarked").length;
      const marked = present + absent + excused;
      return {
        participant,
        cells,
        present,
        absent,
        excused,
        unmarked,
        marked,
        rate: marked ? Math.round((present / marked) * 100) : null,
      };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null)
    .filter((row) => fullName(row.participant).toLocaleLowerCase().includes(normalizedClientAttendanceSearch))
    .sort((a, b) => a.participant.lastName.localeCompare(b.participant.lastName) ||
      a.participant.firstName.localeCompare(b.participant.firstName));
  const rankedAttendanceClientRows = [...attendanceClientRows].sort((a, b) =>
    (b.rate ?? -1) - (a.rate ?? -1) ||
    b.present - a.present ||
    a.absent - b.absent ||
    a.participant.lastName.localeCompare(b.participant.lastName) ||
    a.participant.firstName.localeCompare(b.participant.firstName),
  );
  const attendanceChartData = rankedAttendanceClientRows.map((row) => ({
    ...row,
    name: fullName(row.participant),
  }));
  const bestAttendanceRate = rankedAttendanceClientRows.find((row) => row.rate !== null)?.rate ?? null;
  const bestAttendanceClients = bestAttendanceRate === null
    ? []
    : rankedAttendanceClientRows.filter((row) => row.rate === bestAttendanceRate);
  const mostAbsentCount = Math.max(0, ...attendanceClientRows.map((row) => row.absent));
  const mostAbsentClients = mostAbsentCount
    ? attendanceClientRows.filter((row) => row.absent === mostAbsentCount)
    : [];
  const hasClientAttendanceData = rankedAttendanceClientRows.some(
    (row) => row.present + row.absent + row.excused + row.unmarked > 0,
  );

  return (
    <AppShell active="calendar" breadcrumb="Calendar" campCount={data.camps.length} athleteCount={data.participants.length}>
      <div className="dashboard-content module-page monthly-schedule-page">
        <ModuleHeading
          eyebrow="PROGRAMS"
          title="Calendar"
          description="Review attendance by session or client, then switch to the calendar to manage sessions and trainers."
          actions={(
            <div className="schedule-header-actions monthly-header-actions">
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
          <label className="filter-select monthly-camp-filter"><span>Camp</span>
            <select onChange={(event) => setCampFilter(event.target.value)} value={campFilter}>
              <option value="">All camps</option>
              {data.camps.map((camp) => <option key={camp.id} value={camp.id}>{camp.name}</option>)}
            </select>
          </label>
          <div className="monthly-view-controls" aria-label="Schedule view" role="group">
            <button
              aria-pressed={scheduleView === "calendar"}
              className={`secondary-button${scheduleView === "calendar" ? " monthly-view-active" : ""}`}
              onClick={() => setScheduleView("calendar")}
              type="button"
            ><CalendarDays size={14} />Calendar</button>
            <button
              aria-pressed={scheduleView === "attendance"}
              className={`secondary-button${scheduleView === "attendance" ? " monthly-view-active" : ""}`}
              onClick={() => setScheduleView("attendance")}
              type="button"
            ><Check size={14} />Attendance summary</button>
          </div>
          {scheduleView === "attendance" && (
            <div className="attendance-layout-controls" aria-label="Attendance layout" role="group">
              <button
                aria-pressed={attendanceLayout === "session"}
                className={`secondary-button${attendanceLayout === "session" ? " monthly-view-active" : ""}`}
                onClick={() => setAttendanceLayout("session")}
                type="button"
              >By session</button>
              <button
                aria-pressed={attendanceLayout === "client"}
                className={`secondary-button${attendanceLayout === "client" ? " monthly-view-active" : ""}`}
                disabled={!campFilter}
                onClick={() => setAttendanceLayout("client")}
                title={campFilter ? undefined : "Select a camp to view attendance by client"}
                type="button"
              >By client</button>
            </div>
          )}
        </section>

        {importCamp && !importCamp.archivedAt && (
          <section className="panel monthly-import-panel">
            <div className="report-panel-heading">
              <div><h2>Import sessions</h2><p>Import a CSV for {importCamp.name} while viewing its calendar.</p></div>
            </div>
            <SessionImport
              camp={importCamp}
              client={client}
              onImported={(items) => setSessionsOverride(sortSessions([...sessions, ...items]))}
              sessions={sessions.filter((session) => session.campId === importCamp.id)}
            />
          </section>
        )}

        {scheduleView === "calendar" ? (
        <>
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
                  {(sessionsByDate.get(date) ?? []).slice(0, expandedDate === date ? Number.MAX_SAFE_INTEGER : 2).map((session) => {
                    const camp = campById.get(session.campId);
                    const crew = trainerNames(session.id);
                    const marked = attendance.filter((record) => record.sessionId === session.id).length;
                    return (
                      <div className="monthly-calendar-session" key={session.id}>
                        <button
                          aria-label={`Edit or assign trainers for ${session.title} on ${formatLongDate(session.date)}`}
                          className={`monthly-session-card${session.status === "cancelled" ? " monthly-session-cancelled" : session.status === "completed" ? " monthly-session-completed" : ""}${draggedSessionId === session.id ? " monthly-session-dragging" : ""}`}
                          draggable={session.status !== "completed"}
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
                          <span>{camp?.name ?? camp?.location ?? "Camp"} · {session.startTime}</span>
                          <span><b>L</b> {crew.leader}</span>
                          <span><b>H</b> {crew.helpers}</span>
                          <span className="monthly-session-hint">Click to edit crew · drag to move</span>
                        </button>
                        {session.status !== "cancelled" && (
                          <button
                            aria-label={`${marked ? "Update" : "Take"} attendance for ${session.title}`}
                            className="monthly-session-attendance"
                            onClick={() => openAttendance(session)}
                            type="button"
                          >
                            <Check size={11} />{marked ? "Attendance" : "Mark attendance"}
                          </button>
                        )}
                      </div>
                    );
                  })}
                  {(sessionsByDate.get(date)?.length ?? 0) > 2 && (
                    <button className="monthly-show-more" onClick={() => setExpandedDate(expandedDate === date ? "" : date)} type="button">
                      {expandedDate === date ? "Show fewer" : `+${(sessionsByDate.get(date)?.length ?? 0) - 2} more`}
                    </button>
                  )}
                </div>
              </article>
            ) : <div aria-hidden="true" className="monthly-calendar-empty" key={`empty-${index}`} />)}
          </div>
          {!visibleSessions.length && <div className="monthly-empty-hint">{loading ? "Loading schedule…" : "No sessions in this month yet. Use Add on a date for one session or Bulk add month sessions to schedule a recurring set."}</div>}
        </section>

        <footer className="dashboard-footer"><span>{visibleSessions.length} scheduled session{visibleSessions.length === 1 ? "" : "s"} · L = leader · H = helper</span><span>{data.trainers.filter((trainer) => trainer.active).length} active trainers</span></footer>
        </>
        ) : (
          <section aria-label={`${monthLabel(month)} attendance`} className="panel attendance-review-panel">
            <header className="attendance-review-heading">
              <div>
                <p className="module-eyebrow">ATTENDANCE OVERVIEW</p>
                <h2>{monthLabel(month)}{campFilter ? ` · ${campById.get(campFilter)?.name ?? "Selected camp"}` : " · All camps"}</h2>
                <p>Review recorded attendance by session, or compare clients across a selected camp’s sessions.</p>
              </div>
              <span className="attendance-period-count">{sessionAttendanceSummaries.length} session{sessionAttendanceSummaries.length === 1 ? "" : "s"}</span>
            </header>
            <div className="attendance-metric-grid">
              <article className="attendance-metric-card">
                <span>Attendance rate</span>
                <strong>{attendanceRate === null ? "—" : `${attendanceRate}%`}</strong>
                <small>{presentAttendanceCount} present of {markedAttendanceCount} recorded marks</small>
              </article>
              <article className="attendance-metric-card">
                <span>Sessions recorded</span>
                <strong>{recordedDueSessionCount}<small> / {dueAttendanceSummaries.length}</small></strong>
                <small>Past or completed sessions</small>
              </article>
              <article className="attendance-metric-card">
                <span>Clients not marked</span>
                <strong>{unmarkedParticipantCount}</strong>
                <small>Expected marks in past or completed sessions</small>
              </article>
              <article className="attendance-metric-card">
                <span>Present marks</span>
                <strong>{presentAttendanceCount}</strong>
                <small>Across non-cancelled sessions with marks</small>
              </article>
            </div>

            {attendanceLayout === "session" ? (
              sortedAttendanceSummaries.length ? (
                <div className="attendance-date-groups">
                  {[...new Set(sortedAttendanceSummaries.map(({ session }) => session.date))].map((date) => (
                    <section className="attendance-date-group" key={date}>
                      <h3>{formatLongDate(date)}</h3>
                      <div className="attendance-session-list">
                        {sortedAttendanceSummaries.filter(({ session }) => session.date === date).map((summary) => {
                          const { session } = summary;
                          const statusLabel = session.status === "cancelled" ? "Cancelled" :
                            session.status === "completed" ? "Completed" :
                              summary.marked ? "Attendance recorded" :
                                summary.isDue ? "Needs attendance" : "Scheduled";
                          const statusClass = session.status === "cancelled" ? "cancelled" :
                            session.status === "completed" || summary.marked ? "completed" :
                              summary.isDue ? "needs-attendance" : "scheduled";
                          const unmarkedIds = summary.isDue ? summary.unmarkedParticipantIds : [];
                          const peopleForStatus = (status: AttendanceStatus) => summary.roster
                            .filter((participant) => summary.statusByParticipant.get(participant.id) === status)
                            .map(fullName);
                          const unmarkedNames = unmarkedIds
                            .map((participantId) => participantById.get(participantId))
                            .filter((participant): participant is NonNullable<typeof participant> => participant !== undefined)
                            .map(fullName);
                          return (
                            <article className="attendance-session-review-card" key={session.id}>
                              <div className="attendance-session-card-heading">
                                <div className="attendance-session-copy">
                                  <span>{campById.get(session.campId)?.name ?? "Camp"} · {session.startTime}–{session.endTime}</span>
                                  <h4>{session.title}</h4>
                                </div>
                                <span className={`attendance-session-status attendance-session-status-${statusClass}`}>{statusLabel}</span>
                              </div>
                              <div className="attendance-session-status-counts">
                                {attendanceOptions.map((option) => (
                                  <div className={`attendance-count attendance-count-${option.value}`} key={option.value}>
                                    <strong>{summary[option.value]}</strong><span>{option.label}</span>
                                  </div>
                                ))}
                                <div className="attendance-count attendance-count-unmarked">
                                  <strong>{summary.isDue ? unmarkedIds.length : summary.expected}</strong>
                                  <span>{summary.isDue ? "Not marked" : session.status === "cancelled" ? "Recorded" : "On roster"}</span>
                                </div>
                              </div>
                              <div className="attendance-session-card-footer">
                                <span>{summary.isDue
                                  ? `${summary.marked} of ${summary.expected} clients marked${summary.rate === null ? "" : ` · ${summary.rate}% attendance`}`
                                  : session.status === "cancelled"
                                    ? `${summary.marked} attendance marks recorded`
                                    : `${summary.expected} clients on roster · Attendance not due`}</span>
                                {session.status !== "cancelled" && (
                                  <button className="monthly-session-attendance" onClick={() => openAttendance(session)} type="button">
                                    <Check size={13} />{summary.marked ? "Update attendance" : "Record attendance"}
                                  </button>
                                )}
                              </div>
                              <details className="attendance-client-details">
                                <summary>Review client list</summary>
                                <div className="attendance-client-groups">
                                  {attendanceOptions.map((option) => {
                                    const names = peopleForStatus(option.value);
                                    return names.length ? (
                                      <div className={`attendance-client-group attendance-client-group-${option.value}`} key={option.value}>
                                        <strong>{option.label} <span>{names.length}</span></strong>
                                        <p>{names.join(", ")}</p>
                                      </div>
                                    ) : null;
                                  })}
                                  {unmarkedNames.length > 0 && (
                                    <div className="attendance-client-group attendance-client-group-unmarked">
                                      <strong>Not marked <span>{unmarkedNames.length}</span></strong>
                                      <p>{unmarkedNames.join(", ")}</p>
                                    </div>
                                  )}
                                  {!summary.expected && <p className="attendance-no-roster">No clients were assigned to this session.</p>}
                                </div>
                              </details>
                            </article>
                          );
                        })}
                      </div>
                    </section>
                  ))}
                </div>
              ) : (
                <div className="attendance-view-empty">
                  <Check size={22} />
                  <strong>No sessions in {monthLabel(month)}</strong>
                  <p>Choose another month or add sessions from Calendar view.</p>
                  <button className="secondary-button" onClick={() => setScheduleView("calendar")} type="button"><CalendarDays size={14} />Open Calendar</button>
                </div>
              )
            ) : !campFilter ? (
              <div className="attendance-view-empty"><Users size={22} /><strong>Select a camp</strong><p>Choose one camp above to compare clients across its sessions.</p></div>
            ) : (
              <>
                <div className="attendance-client-table-heading">
                  <div><h3>Attendance by client</h3><p>Each column is a session. A dash means not enrolled or not yet due; a dot means expected but not marked.</p></div>
                  <label className="attendance-client-search">Search clients
                    <input onChange={(event) => setClientAttendanceSearch(event.target.value)} placeholder="Name" type="search" value={clientAttendanceSearch} />
                  </label>
                </div>
                {campAttendanceSessions.length ? (
                  attendanceClientRows.length ? (
                    <>
                      <section className="attendance-client-graph-panel" aria-label="Client attendance graph">
                        <div className="attendance-client-graph-heading">
                          <div>
                            <h4>Present vs absent by client</h4>
                            <p>Ranked by attendance rate. Bars compare present, absent, excused, and not-marked sessions.</p>
                          </div>
                          <span className="attendance-rank-note">Best rate first</span>
                        </div>
                        <div className="attendance-client-highlights">
                          <article className="attendance-client-highlight attendance-client-highlight-best">
                            <span>Best attendance rate</span>
                            <strong>{bestAttendanceClients.length > 1
                              ? `${bestAttendanceClients.length} clients tied`
                              : bestAttendanceClients.length
                                ? fullName(bestAttendanceClients[0].participant)
                                : "No recorded marks"}</strong>
                            <small>{bestAttendanceClients.length
                              ? `${bestAttendanceClients.length > 1
                                ? `${bestAttendanceClients.map((row) => fullName(row.participant)).join(", ")} · `
                                : ""}${bestAttendanceRate}% attendance`
                              : "Record attendance to compare clients"}</small>
                          </article>
                          <article className="attendance-client-highlight attendance-client-highlight-absent">
                            <span>Most absences</span>
                            <strong>{mostAbsentClients.length > 1
                              ? `${mostAbsentClients.length} clients tied`
                              : mostAbsentClients.length
                                ? fullName(mostAbsentClients[0].participant)
                                : "No absences recorded"}</strong>
                            <small>{mostAbsentClients.length
                              ? `${mostAbsentClients.length > 1
                                ? `${mostAbsentClients.map((row) => fullName(row.participant)).join(", ")} · `
                                : ""}${mostAbsentCount} absent mark${mostAbsentCount === 1 ? "" : "s"}${mostAbsentClients.length > 1 ? " each" : ""}`
                              : "No absent marks in this month"}</small>
                          </article>
                        </div>
                        {hasClientAttendanceData ? (
                          <div className="attendance-client-chart-scroll">
                            <div
                              aria-label="Horizontal stacked bar chart comparing each client's present, absent, excused, and unmarked sessions"
                              className="attendance-client-chart-canvas"
                              role="img"
                              style={{ height: Math.max(220, Math.min(540, rankedAttendanceClientRows.length * 46)) }}
                            >
                              <ResponsiveContainer height="100%" width="100%">
                                <BarChart
                                  barCategoryGap={8}
                                  data={attendanceChartData}
                                  layout="vertical"
                                  margin={{ top: 8, right: 12, bottom: 8, left: 0 }}
                                >
                                  <CartesianGrid horizontal={false} stroke="var(--border)" />
                                  <XAxis allowDecimals={false} axisLine={false} tick={{ fill: "var(--text-secondary)", fontSize: 9 }} tickLine={false} type="number" />
                                  <YAxis axisLine={false} dataKey="name" tick={{ fill: "var(--text-secondary)", fontSize: 9 }} tickLine={false} type="category" width={120} />
                                  <Tooltip
                                    contentStyle={{ backgroundColor: "var(--surface-raised)", borderColor: "var(--border)", borderRadius: 8, color: "var(--text-primary)" }}
                                    cursor={{ fill: "var(--surface-hover)" }}
                                  />
                                  <Bar dataKey="present" fill="#7fc18a" name="Present" stackId="attendance" />
                                  <Bar dataKey="absent" fill="#e77e72" name="Absent" stackId="attendance" />
                                  <Bar dataKey="excused" fill="#dfb943" name="Excused" stackId="attendance" />
                                  <Bar dataKey="unmarked" fill="#89877f" name="Not marked" stackId="attendance" />
                                </BarChart>
                              </ResponsiveContainer>
                            </div>
                          </div>
                        ) : (
                          <p className="attendance-chart-empty">No past or completed sessions are ready to compare yet.</p>
                        )}
                        <div className="attendance-client-chart-legend" aria-label="Client chart legend" role="list">
                          <span role="listitem"><i className="attendance-chart-dot attendance-chart-dot-present" />Present</span>
                          <span role="listitem"><i className="attendance-chart-dot attendance-chart-dot-absent" />Absent</span>
                          <span role="listitem"><i className="attendance-chart-dot attendance-chart-dot-excused" />Excused</span>
                          <span role="listitem"><i className="attendance-chart-dot attendance-chart-dot-unmarked" />Not marked</span>
                        </div>
                      </section>
                      <div className="attendance-matrix-scroll">
                        <table aria-label={`${campById.get(campFilter)?.name ?? "Camp"} attendance by client`} className="attendance-matrix">
                          <thead>
                            <tr>
                              <th scope="col">Client</th>
                              {campAttendanceSessions.map(({ session }) => (
                                <th key={session.id} scope="col">
                                  <span>{formatDate(session.date)}</span><small>{session.title}</small>
                                </th>
                              ))}
                              <th scope="col">Present</th><th scope="col">Absent</th><th scope="col">Marked</th><th scope="col">Rate</th>
                            </tr>
                          </thead>
                          <tbody>
                            {attendanceClientRows.map((row) => (
                              <tr key={row.participant.id}>
                                <th scope="row">{fullName(row.participant)}</th>
                                {row.cells.map((cell, index) => {
                                  const label = cell.status === "unmarked" ? "Not marked" :
                                    cell.status ? attendanceStatusLabels[cell.status] :
                                      cell.expected ? "Not marked yet" : "Not enrolled";
                                  const mark = cell.status === "present" ? "P" :
                                    cell.status === "absent" ? "A" :
                                      cell.status === "excused" ? "E" :
                                        cell.status === "unmarked" ? "·" : "—";
                                  return (
                                    <td key={campAttendanceSessions[index].session.id}>
                                      <span aria-label={`${label} for ${fullName(row.participant)} on ${formatLongDate(campAttendanceSessions[index].session.date)}`} className={`attendance-matrix-mark${cell.status ? ` attendance-matrix-${cell.status}` : ""}`} title={label}>{mark}</span>
                                    </td>
                                  );
                                })}
                                <td>{row.present}</td><td>{row.absent}</td><td>{row.marked}</td><td>{row.rate === null ? "—" : `${row.rate}%`}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  ) : <p className="attendance-view-empty">No clients match this search.</p>
                ) : <p className="attendance-view-empty">No sessions for this camp in {monthLabel(month)}.</p>}
                <div className="attendance-matrix-legend" aria-label="Attendance status legend">
                  {attendanceOptions.map((option) => <span key={option.value}><i className={`attendance-matrix-mark attendance-matrix-${option.value}`}>{option.value[0].toUpperCase()}</i>{option.label}</span>)}
                  <span><i className="attendance-matrix-mark attendance-matrix-unmarked">·</i>Not marked</span>
                  <span><i className="attendance-matrix-mark">—</i>Not enrolled / not yet due</span>
                </div>
              </>
            )}
          </section>
        )}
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
              <div className="session-workout-picker"><div><strong><Dumbbell size={15} />Workout</strong><span>{savedWorkouts.length ? "Choose a saved workout for this session." : "Save a workout first from the Workouts page."}</span></div><select aria-label="Workout for this session" disabled={sessionBusy || savedWorkouts.length === 0} onChange={(event) => setSessionWorkoutId(event.target.value)} value={sessionWorkoutId}><option value="">No workout assigned</option>{savedWorkouts.map((workout) => <option key={workout.id} value={workout.id}>{workout.name}</option>)}</select>{sessionWorkoutId && <small>Assigned workout: {savedWorkouts.find((workout) => workout.id === sessionWorkoutId)?.name}</small>}</div>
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

      {attendanceSession && (
        <div className="modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) closeAttendance();
        }}>
          <section aria-labelledby="calendar-attendance-title" aria-modal="true" className="camp-modal attendance-modal monthly-attendance-modal" role="dialog">
            <div className="modal-heading">
              <div><span className="modal-icon"><Check size={18} /></span><h2 id="calendar-attendance-title">Take attendance</h2><p>{attendanceSession.title} · {formatLongDate(attendanceSession.date)} · {campById.get(attendanceSession.campId)?.name}</p></div>
              <button aria-label="Close dialog" className="icon-button" disabled={attendanceBusy} onClick={closeAttendance} type="button"><X size={19} /></button>
            </div>
            <label className="attendance-visitor-select">Add visiting client
              <select disabled={attendanceBusy} onChange={(event) => {
                const participantId = event.target.value;
                if (participantId) setAttendanceVisitorIds((current) => [...new Set([...current, participantId])]);
              }} value="">
                <option value="">Choose a client from another camp</option>
                {data.participants.filter((participant) => !participant.archivedAt && !attendanceRoster.some((item) => item.id === participant.id))
                  .sort((a, b) => fullName(a).localeCompare(fullName(b)))
                  .map((participant) => <option key={participant.id} value={participant.id}>{fullName(participant)}</option>)}
              </select>
              <span className="field-hint">Visitors are recorded for this session only; their primary camp is unchanged.</span>
            </label>
            {attendanceRoster.length === 0 ? (
              <div className="empty-state"><Users size={18} />No clients on this roster. Add a visiting client above.</div>
            ) : (
              <>
                <div className="attendance-tools attendance-tools-wide">
                  <span className="attendance-counts">{attendanceDraftCount("present")} present · {attendanceDraftCount("absent")} absent · {attendanceDraftCount("excused")} excused · {attendanceRoster.length - Object.keys(attendanceDraft).length} not marked</span>
                  <span className="attendance-tools-actions">
                    <button className="text-link" disabled={attendanceBusy} onClick={() => setAttendanceDraft(Object.fromEntries(attendanceRoster.map((participant) => [participant.id, "present" as AttendanceStatus])))} type="button">Mark all present</button>
                    <button className="text-link" disabled={attendanceBusy} onClick={() => setAttendanceDraft({})} type="button">Clear all</button>
                  </span>
                </div>
                <div className="attendance-list">
                  {attendanceRoster.map((participant) => (
                    <div className="attendance-row" key={participant.id}>
                      <div className="athlete-cell"><span className={`athlete-avatar ${avatarFor(fullName(participant))}`}>{initialsOf(participant)}</span><strong>{fullName(participant)}</strong></div>
                      <div className="segmented" role="group" aria-label={`Attendance for ${fullName(participant)}`}>
                        {attendanceOptions.map((option) => (
                          <button aria-pressed={attendanceDraft[participant.id] === option.value} className={`segment segment-${option.value} ${attendanceDraft[participant.id] === option.value ? "segment-active" : ""}`} disabled={attendanceBusy} key={option.value} onClick={() => setAttendanceStatus(participant.id, option.value)} type="button">{option.label}</button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
            {attendanceError && <p className="camp-alert" role="alert">{attendanceError}</p>}
            <div className="modal-actions attendance-actions">
              <span className="field-hint">Saving marks this session complete. Existing marks can still be updated.</span>
              <span className="modal-actions-spacer" />
              <button className="secondary-button" disabled={attendanceBusy} onClick={closeAttendance} type="button">Cancel</button>
              <button className="primary-button" disabled={attendanceBusy || attendanceRoster.length === 0} onClick={() => void saveCalendarAttendance()} type="button">{attendanceBusy ? "Saving…" : "Save attendance"}</button>
            </div>
          </section>
        </div>
      )}
    </AppShell>
  );
}

export default function MonthlySchedulePage() {
  return (
    <Suspense fallback={null}>
      <MonthlyScheduleContent />
    </Suspense>
  );
}
