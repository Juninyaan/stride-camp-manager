import type { AttendanceRecord, CampSession, VitalRecord } from "@/lib/camp-model";

export type MonthlyAttendanceStat = {
  participantId: string;
  present: number;
  marked: number;
  rate: number;
};

export function monthlyAttendanceStats(
  month: string,
  sessions: CampSession[],
  attendance: AttendanceRecord[],
): MonthlyAttendanceStat[] {
  const sessionsById = new Map(sessions.map((session) => [session.id, session]));
  const stats = new Map<string, { present: number; marked: number }>();

  attendance.forEach((record) => {
    const session = sessionsById.get(record.sessionId);
    if (!session || session.status === "cancelled" || !session.date.startsWith(month)) return;
    const current = stats.get(record.participantId) ?? { present: 0, marked: 0 };
    current.marked += 1;
    if (record.status === "present") current.present += 1;
    stats.set(record.participantId, current);
  });

  return [...stats.entries()].map(([participantId, counts]) => ({
    participantId,
    ...counts,
    rate: Math.round((counts.present / counts.marked) * 100),
  }));
}

export function hasMeasurementInMonth(vitals: VitalRecord[], participantId: string, month: string) {
  const measuredFields: (keyof VitalRecord)[] = [
    "heightCm", "weightKg", "bmi", "bodyFatPct", "waistCm", "hipCm", "chestCm",
    "armCm", "thighCm", "restingHeartRate", "systolic", "diastolic",
  ];
  return vitals.some((record) =>
    record.participantId === participantId &&
    record.recordedOn.startsWith(month) &&
    measuredFields.some((field) => record[field] !== null),
  );
}

export function monthlyMeasurementComparison(
  vitals: VitalRecord[],
  participantId: string,
  month: string,
  valueOf: (record: VitalRecord) => number | null,
) {
  const monthStart = `${month}-01`;
  const records = vitals
    .filter((record) => record.participantId === participantId && valueOf(record) !== null)
    .sort((a, b) => a.recordedOn.localeCompare(b.recordedOn) || a.id.localeCompare(b.id));
  const currentRecord = records.filter((record) => record.recordedOn.startsWith(month)).at(-1) ?? null;
  const baselineRecord = records.filter((record) => record.recordedOn < monthStart).at(-1) ?? null;
  const currentValue = currentRecord ? valueOf(currentRecord) : null;
  const baselineValue = baselineRecord ? valueOf(baselineRecord) : null;

  return {
    currentRecord,
    baselineRecord,
    currentValue,
    baselineValue,
    change: currentValue !== null && baselineValue !== null ? currentValue - baselineValue : null,
  };
}
