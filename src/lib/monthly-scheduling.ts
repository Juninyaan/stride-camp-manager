import { addDays, localDate } from "./camp-model.ts";
import {
  allocatePlannedSessionTrainers,
  type PlannedSessionStaffingRule,
} from "./trainer-scheduling.ts";
import type { Camp, CampSession, SessionTrainer, Trainer } from "./camp-model.ts";

export type MonthlyCampRule = {
  campId: string;
  title: string;
  weekdays: number[];
  startTime: string;
  endTime: string;
  minimumTrainers: number;
  targetTrainers: number;
  staffingChangeDate?: string;
  minimumTrainersAfter?: number;
  targetTrainersAfter?: number;
};

export type TrainerLeavePeriod = {
  trainerId: string;
  startDate: string;
  endDate: string;
};

export type MonthlyOneOffEvent = {
  campId: string;
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  minimumTrainers: number;
  targetTrainers: number;
};

export type MonthlyScheduleInput = {
  month: string;
  camps: Camp[];
  existingSessions: CampSession[];
  existingAssignments: SessionTrainer[];
  trainers: Trainer[];
  campRules: MonthlyCampRule[];
  oneOffEvents?: MonthlyOneOffEvent[];
  leavePeriods: TrainerLeavePeriod[];
  excludedDates: string[];
  random?: () => number;
};

export type MonthlyScheduleResult = {
  sessions: CampSession[];
  assignments: SessionTrainer[];
  understaffed: { sessionId: string; minimumTrainers: number; assignedTrainers: number }[];
  skippedExisting: number;
};

function isValidDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00`);
  return !Number.isNaN(date.getTime()) && localDate(date) === value;
}

function monthBounds(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw new Error("Choose a valid month.");
  }
  const [year, monthNumber] = month.split("-").map(Number);
  const lastDay = new Date(year, monthNumber, 0).getDate();
  return { start: `${month}-01`, end: `${month}-${String(lastDay).padStart(2, "0")}` };
}

function validateCrew(minimum: number, target: number, campName: string) {
  if (!Number.isInteger(minimum) || minimum < 1 || !Number.isInteger(target) || target < minimum) {
    throw new Error(`${campName}: target trainer count must be at least the minimum.`);
  }
}

export function generateMonthlySchedule(input: MonthlyScheduleInput): MonthlyScheduleResult {
  const { start: monthStart, end: monthEnd } = monthBounds(input.month);
  const campById = new Map(input.camps.map((camp) => [camp.id, camp]));
  const leavePeriods = input.leavePeriods.filter((period) => period.trainerId);
  const excludedDates = new Set(input.excludedDates.filter(Boolean));
  const existingSessions = input.existingSessions.filter((session) => session.status !== "cancelled");
  const occupiedSlots = new Set(existingSessions.map((session) => `${session.campId}:${session.date}:${session.startTime}`));
  const sessions: CampSession[] = [];
  const staffingRules: PlannedSessionStaffingRule[] = [];
  let skippedExisting = 0;
  const appendSession = (session: CampSession, minimumTrainers: number, targetTrainers: number) => {
    const slot = `${session.campId}:${session.date}:${session.startTime}`;
    if (occupiedSlots.has(slot)) {
      skippedExisting += 1;
      return;
    }

    sessions.push(session);
    occupiedSlots.add(slot);
    const unavailableTrainerIds = new Set(leavePeriods
      .filter((period) => period.startDate <= session.date && session.date <= period.endDate)
      .map((period) => period.trainerId));
    for (const existing of existingSessions) {
      if (existing.date !== session.date || existing.startTime >= session.endTime || session.startTime >= existing.endTime) continue;
      for (const assignment of input.existingAssignments) {
        if (assignment.sessionId === existing.id) unavailableTrainerIds.add(assignment.trainerId);
      }
    }
    staffingRules.push({
      sessionId: session.id,
      minimumTrainers,
      targetTrainers,
      unavailableTrainerIds: [...unavailableTrainerIds],
    });
    if (sessions.length > 1000) throw new Error("Monthly planning is limited to 1,000 sessions.");
  };

  for (const date of excludedDates) {
    if (!isValidDate(date)) throw new Error(`Invalid excluded date: ${date}`);
  }
  for (const period of leavePeriods) {
    if (!isValidDate(period.startDate) || !isValidDate(period.endDate) || period.startDate > period.endDate) {
      throw new Error("Trainer leave dates must form a valid date range.");
    }
  }

  for (const rule of input.campRules) {
    const camp = campById.get(rule.campId);
    if (!camp) throw new Error("A selected camp is no longer available. Reload the page and try again.");
    const title = rule.title.trim();
    if (!title) throw new Error(`${camp.name}: enter a session title.`);
    if (rule.endTime <= rule.startTime) throw new Error(`${camp.name}: end time must be after start time.`);
    if (!rule.weekdays.length || rule.weekdays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) {
      throw new Error(`${camp.name}: select at least one valid weekday.`);
    }
    validateCrew(rule.minimumTrainers, rule.targetTrainers, camp.name);
    if (rule.staffingChangeDate) {
      if (!isValidDate(rule.staffingChangeDate)) throw new Error(`${camp.name}: choose a valid staffing change date.`);
      validateCrew(
        rule.minimumTrainersAfter ?? rule.minimumTrainers,
        rule.targetTrainersAfter ?? rule.targetTrainers,
        camp.name,
      );
    }

    const firstDate = camp.startDate > monthStart ? camp.startDate : monthStart;
    const lastDate = camp.endDate < monthEnd ? camp.endDate : monthEnd;
    if (firstDate > lastDate) continue;

    for (let date = firstDate; date <= lastDate; date = addDays(date, 1)) {
      if (!rule.weekdays.includes(new Date(`${date}T12:00:00`).getDay()) || excludedDates.has(date)) continue;
      const id = `monthly-draft-${sessions.length + 1}`;
      const session: CampSession = {
        id,
        campId: camp.id,
        title,
        date,
        startTime: rule.startTime,
        endTime: rule.endTime,
        status: "scheduled",
        cancelReason: "",
      };
      const afterChange = Boolean(rule.staffingChangeDate && date >= rule.staffingChangeDate);
      appendSession(
        session,
        afterChange ? rule.minimumTrainersAfter ?? rule.minimumTrainers : rule.minimumTrainers,
        afterChange ? rule.targetTrainersAfter ?? rule.targetTrainers : rule.targetTrainers,
      );
    }
  }

  for (const [index, event] of (input.oneOffEvents ?? []).entries()) {
    const camp = campById.get(event.campId);
    if (!camp) throw new Error(`Special event ${index + 1}: choose an available camp.`);
    const title = event.title.trim();
    if (!title) throw new Error(`Special event ${index + 1}: enter a title.`);
    if (!isValidDate(event.date) || event.date < monthStart || event.date > monthEnd) {
      throw new Error(`Special event ${index + 1}: choose a date in ${input.month}.`);
    }
    if (event.date < camp.startDate || event.date > camp.endDate) {
      throw new Error(`Special event ${index + 1}: date must fall within ${camp.name}'s dates.`);
    }
    if (event.endTime <= event.startTime) throw new Error(`Special event ${index + 1}: end time must be after start time.`);
    validateCrew(event.minimumTrainers, event.targetTrainers, title);
    appendSession({
      id: `monthly-draft-${sessions.length + 1}`,
      campId: event.campId,
      title,
      date: event.date,
      startTime: event.startTime,
      endTime: event.endTime,
      status: "scheduled",
      cancelReason: "",
    }, event.minimumTrainers, event.targetTrainers);
  }

  const staffing = allocatePlannedSessionTrainers(sessions, input.trainers, staffingRules, input.random);
  return { sessions, assignments: staffing.assignments, understaffed: staffing.understaffed, skippedExisting };
}

export function monthDates(month: string) {
  const { start, end } = monthBounds(month);
  const dates: string[] = [];
  for (let date = start; date <= end; date = addDays(date, 1)) dates.push(date);
  return dates;
}

export function monthLabel(month: string) {
  const { start } = monthBounds(month);
  return new Date(`${start}T12:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" });
}
