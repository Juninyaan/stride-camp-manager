import type { CampSession, SessionTrainer, Trainer } from "./camp-model.ts";

type SessionGroup = { sessions: CampSession[]; endTime: string };

function choose<T>(items: T[], random: () => number): T {
  const index = Math.min(items.length - 1, Math.floor(random() * items.length));
  return items[index];
}

function shuffle<T>(items: T[], random: () => number): T[] {
  const shuffled = [...items];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.min(index, Math.floor(random() * (index + 1)));
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }
  return shuffled;
}

function chooseLeast<T>(items: T[], score: (item: T) => number, random: () => number): T {
  const lowest = Math.min(...items.map(score));
  return choose(items.filter((item) => score(item) === lowest), random);
}

function overlappingGroups(sessions: CampSession[]): SessionGroup[] {
  const sorted = sessions
    .filter((session) => session.status !== "cancelled")
    .sort((a, b) => `${a.date}${a.startTime}${a.campId}${a.id}`.localeCompare(`${b.date}${b.startTime}${b.campId}${b.id}`));
  const groups: SessionGroup[] = [];

  for (const session of sorted) {
    const current = groups[groups.length - 1];
    if (current && current.sessions[0].date === session.date && session.startTime < current.endTime) {
      current.sessions.push(session);
      if (session.endTime > current.endTime) current.endTime = session.endTime;
    } else {
      groups.push({ sessions: [session], endTime: session.endTime });
    }
  }

  return groups;
}

export function allocateSessionTrainers(
  sessions: CampSession[],
  trainers: Trainer[],
  random: () => number = Math.random,
): SessionTrainer[] {
  const activeTrainers = trainers.filter((trainer) => trainer.active);
  if (!activeTrainers.length) return [];

  const leaderCount = new Map(activeTrainers.map((trainer) => [trainer.id, 0]));
  const assignmentCount = new Map(activeTrainers.map((trainer) => [trainer.id, 0]));
  const assignments: SessionTrainer[] = [];

  for (const group of overlappingGroups(sessions)) {
    const usedInGroup = new Set<string>();
    const leaderBySession = new Map<string, string>();

    for (const session of group.sessions) {
      const candidates = activeTrainers.length >= group.sessions.length
        ? activeTrainers.filter((trainer) => !usedInGroup.has(trainer.id))
        : activeTrainers;
      const leader = chooseLeast(candidates, (trainer) => leaderCount.get(trainer.id) ?? 0, random);
      leaderBySession.set(session.id, leader.id);
      usedInGroup.add(leader.id);
      leaderCount.set(leader.id, (leaderCount.get(leader.id) ?? 0) + 1);
      assignmentCount.set(leader.id, (assignmentCount.get(leader.id) ?? 0) + 1);
      assignments.push({ sessionId: session.id, trainerId: leader.id, role: "leader" });
    }

    if (activeTrainers.length < group.sessions.length) continue;

    const minimumCrewSize = Math.floor(activeTrainers.length / group.sessions.length);
    const extraCrewSlots = activeTrainers.length % group.sessions.length;
    const extraSlotSessions = new Set(shuffle(group.sessions, random).slice(0, extraCrewSlots).map((session) => session.id));

    const crewTargets = new Map(group.sessions.map((session) => [
      session.id,
      minimumCrewSize + (extraSlotSessions.has(session.id) ? 1 : 0),
    ]));
    const crewCounts = new Map(group.sessions.map((session) => [session.id, 1]));

    while (usedInGroup.size < activeTrainers.length) {
      const eligibleSessions = group.sessions.filter((session) =>
        (crewCounts.get(session.id) ?? 0) < (crewTargets.get(session.id) ?? 0),
      );
      if (!eligibleSessions.length) break;

      const session = chooseLeast(eligibleSessions, (item) => crewCounts.get(item.id) ?? 0, random);
      const trainer = chooseLeast(
        activeTrainers.filter((item) => !usedInGroup.has(item.id)),
        (item) => assignmentCount.get(item.id) ?? 0,
        random,
      );
      assignments.push({ sessionId: session.id, trainerId: trainer.id, role: "helper" });
      usedInGroup.add(trainer.id);
      crewCounts.set(session.id, (crewCounts.get(session.id) ?? 0) + 1);
      assignmentCount.set(trainer.id, (assignmentCount.get(trainer.id) ?? 0) + 1);
    }
  }

  return assignments;
}
