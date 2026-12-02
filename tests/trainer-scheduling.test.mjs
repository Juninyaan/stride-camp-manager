import test from "node:test";
import assert from "node:assert/strict";
import { allocateSessionTrainers } from "../src/lib/trainer-scheduling.ts";

function makeSession(id, date, startTime = "09:00", endTime = "10:00", campId = `camp-${id}`) {
  return { id, campId, title: id, date, startTime, endTime, status: "scheduled", cancelReason: "" };
}

function makeTrainers(count) {
  return Array.from({ length: count }, (_, index) => ({
    id: `trainer-${index + 1}`,
    name: `Trainer ${index + 1}`,
    email: "",
    phone: "",
    active: true,
  }));
}

function seededRandom() {
  let state = 27;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

test("simultaneous camps receive distinct trainers and evenly sized leader/helper crews", () => {
  const sessions = [
    makeSession("one", "2026-11-02", "09:00", "10:30"),
    makeSession("two", "2026-11-02", "09:00", "10:30"),
  ];
  const assignments = allocateSessionTrainers(sessions, makeTrainers(4), seededRandom());
  const firstCrew = assignments.filter((assignment) => assignment.sessionId === "one");
  const secondCrew = assignments.filter((assignment) => assignment.sessionId === "two");

  assert.equal(firstCrew.filter((assignment) => assignment.role === "leader").length, 1);
  assert.equal(secondCrew.filter((assignment) => assignment.role === "leader").length, 1);
  assert.equal(firstCrew.length, 2);
  assert.equal(secondCrew.length, 2);
  assert.equal(new Set(assignments.map((assignment) => assignment.trainerId)).size, 4);
});

test("odd team sizes are split one trainer apart across simultaneous camps", () => {
  const sessions = [
    makeSession("one", "2026-11-02", "09:00", "10:30"),
    makeSession("two", "2026-11-02", "09:00", "10:30"),
  ];
  const assignments = allocateSessionTrainers(sessions, makeTrainers(3), seededRandom());
  const crewSizes = sessions.map((session) => assignments.filter((assignment) => assignment.sessionId === session.id).length);

  assert.equal(crewSizes.reduce((sum, size) => sum + size, 0), 3);
  assert.equal(Math.max(...crewSizes) - Math.min(...crewSizes), 1);
});

test("leader assignments stay balanced across separate session dates", () => {
  const sessions = Array.from({ length: 10 }, (_, index) =>
    makeSession(`session-${index}`, `2026-11-${String(index + 1).padStart(2, "0")}`),
  );
  const assignments = allocateSessionTrainers(sessions, makeTrainers(3), seededRandom());
  const leaderCounts = new Map(makeTrainers(3).map((trainer) => [trainer.id, 0]));
  assignments.filter((assignment) => assignment.role === "leader").forEach((assignment) => {
    leaderCounts.set(assignment.trainerId, leaderCounts.get(assignment.trainerId) + 1);
  });
  const counts = [...leaderCounts.values()];

  assert.equal(assignments.filter((assignment) => assignment.role === "leader").length, 10);
  assert.ok(Math.max(...counts) - Math.min(...counts) <= 1);
});

test("one active trainer can lead every simultaneous camp", () => {
  const sessions = [
    makeSession("one", "2026-11-02"),
    makeSession("two", "2026-11-02"),
    makeSession("three", "2026-11-02"),
  ];
  const assignments = allocateSessionTrainers(sessions, makeTrainers(1), seededRandom());

  assert.deepEqual(assignments.map(({ sessionId, trainerId, role }) => [sessionId, trainerId, role]), [
    ["one", "trainer-1", "leader"],
    ["three", "trainer-1", "leader"],
    ["two", "trainer-1", "leader"],
  ]);
});

test("inactive trainers and cancelled sessions are excluded", () => {
  const sessions = [
    makeSession("active", "2026-11-02"),
    { ...makeSession("cancelled", "2026-11-02"), status: "cancelled" },
  ];
  const trainers = makeTrainers(2).map((trainer, index) => ({ ...trainer, active: index === 0 }));
  const assignments = allocateSessionTrainers(sessions, trainers, seededRandom());

  assert.deepEqual(assignments, [{ sessionId: "active", trainerId: "trainer-1", role: "leader" }]);
});

test("no active trainers produces no assignments", () => {
  const assignments = allocateSessionTrainers(
    [makeSession("one", "2026-11-02")],
    makeTrainers(2).map((trainer) => ({ ...trainer, active: false })),
    seededRandom(),
  );

  assert.deepEqual(assignments, []);
});
