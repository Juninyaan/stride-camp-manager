import test from "node:test";
import assert from "node:assert/strict";
import { generateMonthlySchedule, monthDates, monthLabel } from "../src/lib/monthly-scheduling.ts";

const camp = (id, name, location) => ({
  id, name, location, startDate: "2026-12-01", endDate: "2026-12-31",
  ageGroup: "All", capacity: 30, price: 0,
});
const trainers = ["Dhags", "Mahin", "Moochi", "Yante"].map((name) => ({
  id: name.toLowerCase(), name, email: "", phone: "", active: true,
}));
const rule = (campId, weekdays, overrides = {}) => ({
  campId, title: "Regular class", weekdays, startTime: "20:00", endTime: "21:00",
  minimumTrainers: 2, targetTrainers: 2, ...overrides,
});

test("monthly planning follows each location's weekly pattern and skips existing or excluded dates", () => {
  const result = generateMonthlySchedule({
    month: "2026-12",
    camps: [camp("male", "Male Regular", "Malé"), camp("hulhumale", "Hulhumale Regular", "Hulhumalé")],
    existingSessions: [{
      id: "existing", campId: "male", title: "Already planned", date: "2026-12-02",
      startTime: "20:00", endTime: "21:00", status: "scheduled", cancelReason: "",
    }],
    existingAssignments: [],
    trainers,
    campRules: [rule("male", [1, 3, 6]), rule("hulhumale", [0, 2, 4])],
    leavePeriods: [],
    excludedDates: ["2026-12-14"],
    random: () => 0.25,
  });

  assert.equal(result.skippedExisting, 1);
  assert.ok(result.sessions.some((session) => session.campId === "male" && session.date === "2026-12-05"));
  assert.ok(result.sessions.some((session) => session.campId === "hulhumale" && session.date === "2026-12-01"));
  assert.ok(result.sessions.every((session) => session.date !== "2026-12-14"));
  assert.ok(result.sessions.every((session) => session.startTime === "20:00" && session.endTime === "21:00"));
});

test("staffing rules apply on their effective date and leave is respected", () => {
  const result = generateMonthlySchedule({
    month: "2026-12",
    camps: [camp("male", "Male Regular", "Malé"), camp("new", "Male New Batch", "Malé")],
    existingSessions: [],
    existingAssignments: [],
    trainers,
    campRules: [
      rule("male", [3]),
      rule("new", [3], {
        minimumTrainers: 2, targetTrainers: 2, staffingChangeDate: "2026-12-16",
        minimumTrainersAfter: 1, targetTrainersAfter: 2,
      }),
    ],
    leavePeriods: [{ trainerId: "dhags", startDate: "2026-12-16", endDate: "2026-12-31" }],
    excludedDates: [],
    random: () => 0.25,
  });

  const onLeave = result.sessions.filter((session) => session.date >= "2026-12-16");
  assert.ok(onLeave.length > 0);
  assert.ok(result.assignments.every((assignment) =>
    !onLeave.some((session) => session.id === assignment.sessionId) || assignment.trainerId !== "dhags"));
  const newBatchAfterCutoff = result.sessions.find((session) => session.campId === "new" && session.date === "2026-12-16");
  assert.ok(newBatchAfterCutoff);
  assert.equal(result.understaffed.length, 0);
});

test("planner reports minimum crew gaps when no trainer is available", () => {
  const result = generateMonthlySchedule({
    month: "2026-12",
    camps: [camp("male", "Male Regular", "Malé")],
    existingSessions: [],
    existingAssignments: [],
    trainers,
    campRules: [rule("male", [3])],
    leavePeriods: trainers.map((trainer) => ({
      trainerId: trainer.id, startDate: "2026-12-02", endDate: "2026-12-02",
    })),
    excludedDates: [],
    random: () => 0,
  });

  const session = result.sessions.find((item) => item.date === "2026-12-02");
  assert.deepEqual(result.understaffed.find((item) => item.sessionId === session.id), {
    sessionId: session.id, minimumTrainers: 2, assignedTrainers: 0,
  });
});

test("overlapping sessions do not double-book a trainer when minimum staffing is impossible", () => {
  const result = generateMonthlySchedule({
    month: "2026-12",
    camps: [camp("male", "Male Regular", "Malé"), camp("hulhumale", "Hulhumale Regular", "Hulhumalé")],
    existingSessions: [],
    existingAssignments: [],
    trainers: [trainers[0]],
    campRules: [
      rule("male", [3], { minimumTrainers: 1, targetTrainers: 1 }),
      rule("hulhumale", [3], { minimumTrainers: 1, targetTrainers: 1 }),
    ],
    leavePeriods: [],
    excludedDates: [],
    random: () => 0,
  });

  const overlappingSessions = result.sessions.filter((session) => session.date === "2026-12-02");
  const overlappingIds = new Set(overlappingSessions.map((session) => session.id));
  const overlappingAssignments = result.assignments.filter((assignment) => overlappingIds.has(assignment.sessionId));

  assert.equal(overlappingAssignments.length, 1);
  assert.equal(new Set(overlappingAssignments.map((assignment) => assignment.trainerId)).size, 1);
  assert.equal(result.understaffed.filter((session) => overlappingIds.has(session.sessionId)).length, 1);
  assert.equal(result.understaffed.find((session) => overlappingIds.has(session.sessionId)).assignedTrainers, 0);
});

test("one-off events can staff every active trainer and existing overlaps reserve their assigned trainers", () => {
  const result = generateMonthlySchedule({
    month: "2026-12",
    camps: [camp("male", "Male Regular", "Malé"), camp("other", "Other session", "Malé")],
    existingSessions: [{
      id: "busy", campId: "other", title: "Existing session", date: "2026-12-02",
      startTime: "20:00", endTime: "21:00", status: "scheduled", cancelReason: "",
    }],
    existingAssignments: [{ sessionId: "busy", trainerId: "dhags", role: "leader" }],
    trainers,
    campRules: [rule("male", [3], { minimumTrainers: 1, targetTrainers: 1 })],
    oneOffEvents: [{
      campId: "male", title: "Fun day", date: "2026-12-13", startTime: "20:00", endTime: "21:00",
      minimumTrainers: 4, targetTrainers: 4,
    }],
    leavePeriods: [],
    excludedDates: [],
    random: () => 0.25,
  });

  const overlapping = result.sessions.find((session) => session.date === "2026-12-02");
  assert.ok(result.assignments.filter((item) => item.sessionId === overlapping.id).every((item) => item.trainerId !== "dhags"));
  const event = result.sessions.find((session) => session.title === "Fun day");
  assert.equal(result.assignments.filter((item) => item.sessionId === event.id).length, 4);
});

test("month helpers validate input and describe the selected month", () => {
  assert.equal(monthDates("2026-12").length, 31);
  assert.equal(monthLabel("2026-12"), "December 2026");
  assert.throws(() => monthDates("2026-13"), /valid month/);
});
