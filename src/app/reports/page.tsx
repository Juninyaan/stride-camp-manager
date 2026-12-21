"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Activity, ArrowDownRight, ArrowUpRight, BarChart3, CalendarCheck, CreditCard, Users } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { ModuleHeading } from "@/components/module-heading";
import { addDays, formatDateYear, formatMoney, fullName, localDate, withExpiry, type VitalRecord } from "@/lib/camp-model";
import { hasMeasurementInMonth, monthlyAttendanceStats, monthlyMeasurementComparison } from "@/lib/report-analytics";
import { useCampWorkspace } from "@/lib/use-camp-workspace";

type ProgressMetric = {
  key: string;
  label: string;
  unit: string;
  value: (record: VitalRecord) => number | null;
};

const progressMetrics: ProgressMetric[] = [
  { key: "weight", label: "Weight", unit: " kg", value: (record) => record.weightKg },
  { key: "bmi", label: "BMI", unit: "", value: (record) => record.bmi },
  { key: "bodyFat", label: "Body fat", unit: "%", value: (record) => record.bodyFatPct },
  { key: "waist", label: "Waist", unit: " cm", value: (record) => record.waistCm },
  { key: "hip", label: "Hip", unit: " cm", value: (record) => record.hipCm },
  { key: "chest", label: "Chest", unit: " cm", value: (record) => record.chestCm },
  { key: "arm", label: "Arm", unit: " cm", value: (record) => record.armCm },
  { key: "thigh", label: "Thigh", unit: " cm", value: (record) => record.thighCm },
  { key: "heartRate", label: "Resting heart rate", unit: " bpm", value: (record) => record.restingHeartRate },
  { key: "systolic", label: "Systolic pressure", unit: " mmHg", value: (record) => record.systolic },
  { key: "diastolic", label: "Diastolic pressure", unit: " mmHg", value: (record) => record.diastolic },
];

function monthKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function monthLabel(value: string) {
  return new Date(`${value}-01T12:00:00`).toLocaleDateString("en-US", { month: "short", year: "numeric" });
}

export default function ReportsPage() {
  const { data, loading, error } = useCampWorkspace();
  const today = localDate();
  const [selectedMonth, setSelectedMonth] = useState(today.slice(0, 7));
  const [selectedMetricKey, setSelectedMetricKey] = useState("weight");
  const [progressDirection, setProgressDirection] = useState<"decrease" | "increase">("decrease");
  const [year, month] = selectedMonth.split("-").map(Number);
  const monthRegistrations = data.registrations.map((registration) => withExpiry(registration, today));
  const campById = new Map(data.camps.map((camp) => [camp.id, camp]));
  const sessionsById = new Map(data.sessions.map((session) => [session.id, session]));
  const nonArchivedParticipantIds = new Set(data.participants.filter((participant) => !participant.archivedAt).map((participant) => participant.id));
  const reportParticipants = data.participants.filter((participant) => !participant.archivedAt);
  const activeRegistrations = monthRegistrations.filter((registration) =>
    registration.status === "registered" && registration.membershipStatus === "active" &&
    nonArchivedParticipantIds.has(registration.participantId) && (campById.get(registration.campId)?.endDate ?? "") >= today,
  );
  const activeClientIds = new Set(activeRegistrations.map((registration) => registration.participantId));
  const allMonthlyAttendance = monthlyAttendanceStats(selectedMonth, data.sessions, data.attendance);
  const monthlyAttendance = allMonthlyAttendance
    .filter((stat) => nonArchivedParticipantIds.has(stat.participantId));
  const markedCount = allMonthlyAttendance.reduce((sum, stat) => sum + stat.marked, 0);
  const presentCount = allMonthlyAttendance.reduce((sum, stat) => sum + stat.present, 0);
  const attendanceRate = markedCount ? Math.round((presentCount / markedCount) * 100) : null;
  const attendanceLeaders = monthlyAttendance
    .map((stat) => ({ ...stat, participant: data.participants.find((item) => item.id === stat.participantId) }))
    .filter((stat) => stat.participant)
    .sort((a, b) => b.rate - a.rate || b.marked - a.marked || fullName(a.participant!).localeCompare(fullName(b.participant!)))
    .slice(0, 5);
  const selectedMetric = progressMetrics.find((metric) => metric.key === selectedMetricKey) ?? progressMetrics[0];
  const progressRows = reportParticipants
    .map((participant) => ({
      participant,
      ...monthlyMeasurementComparison(data.vitals, participant.id, selectedMonth, selectedMetric.value),
    }))
    .filter((row) => row.currentRecord && row.baselineRecord && row.change !== null &&
      (progressDirection === "decrease" ? row.change < 0 : row.change > 0))
    .sort((a, b) => progressDirection === "decrease" ? a.change! - b.change! : b.change! - a.change!)
    .slice(0, 5);
  const measuredThisMonth = reportParticipants.filter((participant) =>
    hasMeasurementInMonth(data.vitals, participant.id, selectedMonth),
  );
  const measuredParticipantIds = new Set(measuredThisMonth.map((participant) => participant.id));
  const lastMeasurementByParticipant = new Map<string, VitalRecord>();
  data.vitals
    .slice()
    .sort((a, b) => b.recordedOn.localeCompare(a.recordedOn))
    .forEach((record) => {
      if (!lastMeasurementByParticipant.has(record.participantId)) lastMeasurementByParticipant.set(record.participantId, record);
    });
  const missingMeasurements = reportParticipants
    .filter((participant) => !measuredParticipantIds.has(participant.id))
    .sort((a, b) =>
      (lastMeasurementByParticipant.get(a.id)?.recordedOn ?? "").localeCompare(lastMeasurementByParticipant.get(b.id)?.recordedOn ?? "") ||
      fullName(a).localeCompare(fullName(b)),
    );
  const measurementCoverage = reportParticipants.length
    ? Math.round((measuredThisMonth.length / reportParticipants.length) * 100)
    : null;
  const periodPayments = data.monthlyPayments.filter((payment) => payment.billingMonth.startsWith(selectedMonth));
  const paidThisMonth = data.monthlyPayments.filter((payment) =>
    payment.status === "paid" && payment.paidAt.startsWith(selectedMonth),
  );
  const collectedAmount = paidThisMonth.reduce((sum, payment) => sum + payment.amount, 0);
  const outstanding = periodPayments.filter((payment) => payment.status === "unpaid");
  const expired = periodPayments.filter((payment) => payment.status === "expired");

  const growthMonths = useMemo(() => {
    return Array.from({ length: 6 }, (_, index) => {
      const date = new Date(year, month - 6 + index, 1);
      const key = monthKey(date);
      const count = data.registrations.filter((registration) => registration.registeredAt.startsWith(key)).length;
      return { key, count };
    });
  }, [data.registrations, month, year]);

  const campRows = data.camps.filter((camp) => !camp.archivedAt).map((camp) => {
    const members = activeRegistrations.filter((registration) => registration.campId === camp.id).length;
    return { camp, members, spaces: Math.max(camp.capacity - members, 0) };
  });
  const assignedSessions = data.sessions.filter((session) =>
    session.status !== "cancelled" && session.date >= today && session.date <= addDays(today, 30),
  );
  const assignmentsByCamp = new Map<string, Set<string>>();
  data.sessionTrainers.forEach((assignment) => {
    if (!assignedSessions.some((session) => session.id === assignment.sessionId)) return;
    const session = sessionsById.get(assignment.sessionId);
    if (!session) return;
    const trainers = assignmentsByCamp.get(session.campId) ?? new Set<string>();
    trainers.add(assignment.trainerId);
    assignmentsByCamp.set(session.campId, trainers);
  });

  return (
    <AppShell active="clients" breadcrumb="Clients / Progress reports" campCount={data.camps.filter((camp) => !camp.archivedAt).length} athleteCount={nonArchivedParticipantIds.size} tabs={[
      { label: "Client directory", href: "/participants" },
      { label: "Progress reports", href: "/reports", active: true },
      { label: "Measurements", href: "/participants#vitals" },
    ]}>
      <div className="dashboard-content module-page">
        <ModuleHeading
          eyebrow="OPERATIONS"
          title="Reports"
          description="See attendance leaders, measurement changes, monthly check-ins, payments, and camp operations."
          actions={(
            <label className="filter-select report-month-select">
              <span>Report month</span>
              <input aria-label="Report month" type="month" value={selectedMonth} onChange={(event) => setSelectedMonth(event.target.value)} />
            </label>
          )}
        />
        {error && <p className="camp-alert" role="alert">{error}</p>}
        {loading && <p className="camp-alert camp-alert-info" role="status">Loading report data…</p>}

        <section className="stats-grid module-stats" aria-label="Monthly operations summary">
          <article className="stat-card">
            <div className="stat-top"><span>Active clients</span><span className="stat-icon stat-icon-mint"><Users size={17} /></span></div>
            <div className="stat-value">{activeClientIds.size}</div>
            <p className="stat-foot">Across current camps</p>
          </article>
          <article className="stat-card">
            <div className="stat-top"><span>Attendance</span><span className="stat-icon stat-icon-lavender"><Activity size={17} /></span></div>
            <div className="stat-value">{attendanceRate === null ? "—" : `${attendanceRate}%`}</div>
            <p className="stat-foot">{presentCount} present of {markedCount} recorded marks</p>
          </article>
          <article className="stat-card">
            <div className="stat-top"><span>Measurement check-ins</span><span className="stat-icon stat-icon-mint"><CalendarCheck size={17} /></span></div>
            <div className="stat-value">{measuredThisMonth.length}/{reportParticipants.length}</div>
            <p className="stat-foot">{measurementCoverage === null ? "No clients to track" : `${measurementCoverage}% recorded · ${missingMeasurements.length} need follow-up`}</p>
          </article>
          <article className="stat-card">
            <div className="stat-top"><span>Collected</span><span className="stat-icon stat-icon-yellow"><CreditCard size={17} /></span></div>
            <div className="stat-value">{formatMoney(collectedAmount)}</div>
            <p className="stat-foot">{paidThisMonth.length} payments recorded in {monthLabel(selectedMonth)}</p>
          </article>
        </section>

        <div className="report-grid">
          <section className="panel report-panel">
            <div className="report-panel-heading">
              <div><h2>Attendance leaders</h2><p>Highest attendance among clients with recorded marks in {monthLabel(selectedMonth)}.</p></div>
              <Activity size={18} />
            </div>
            {attendanceLeaders.length ? (
              <ol className="report-rank-list">
                {attendanceLeaders.map((stat, index) => (
                  <li className="report-rank-row" key={stat.participantId}>
                    <span className="report-rank-number">{String(index + 1).padStart(2, "0")}</span>
                    <div className="report-rank-copy">
                      <Link href={`/participants?id=${stat.participantId}`}>{fullName(stat.participant!)}</Link>
                      <small>{stat.present} present of {stat.marked} recorded marks</small>
                    </div>
                    <strong>{stat.rate}%</strong>
                    <span aria-label={`${stat.rate}% attendance`} className="report-rank-track"><span style={{ width: `${stat.rate}%` }} /></span>
                  </li>
                ))}
              </ol>
            ) : <p className="empty-state">No attendance marks recorded for clients in {monthLabel(selectedMonth)}.</p>}
          </section>

          <section className="panel report-panel">
            <div className="report-panel-heading">
              <div><h2>Measurement progress</h2><p>Compare the latest reading this month with the latest earlier reading.</p></div>
              <BarChart3 size={18} />
            </div>
            <div className="report-progress-controls">
              <label className="report-control-select"><span>Measurement</span>
                <select aria-label="Progress measurement" onChange={(event) => setSelectedMetricKey(event.target.value)} value={selectedMetric.key}>
                  {progressMetrics.map((metric) => <option key={metric.key} value={metric.key}>{metric.label}</option>)}
                </select>
              </label>
              <label className="report-control-select"><span>Show largest</span>
                <select aria-label="Progress direction" onChange={(event) => setProgressDirection(event.target.value as "decrease" | "increase")} value={progressDirection}>
                  <option value="decrease">Decrease</option>
                  <option value="increase">Increase</option>
                </select>
              </label>
            </div>
            {progressRows.length ? (
              <ol className="report-progress-list">
                {progressRows.map((row, index) => {
                  const change = row.change!;
                  const changeLabel = `${change > 0 ? "+" : ""}${change.toFixed(1)}${selectedMetric.unit}`;
                  const ChangeIcon = change < 0 ? ArrowDownRight : ArrowUpRight;
                  return (
                    <li key={row.participant.id}>
                      <span className="report-rank-number">{String(index + 1).padStart(2, "0")}</span>
                      <div className="report-progress-copy">
                        <Link href={`/participants?id=${row.participant.id}`}>{fullName(row.participant)}</Link>
                        <small>{row.baselineValue?.toFixed(1)}{selectedMetric.unit} → {row.currentValue?.toFixed(1)}{selectedMetric.unit} · since {formatDateYear(row.baselineRecord!.recordedOn)}</small>
                      </div>
                      <strong className={`report-progress-change ${change < 0 ? "is-decrease" : change > 0 ? "is-increase" : ""}`}>
                        <ChangeIcon size={15} />{changeLabel}
                      </strong>
                    </li>
                  );
                })}
              </ol>
            ) : <p className="empty-state">No {selectedMetric.label.toLowerCase()} {progressDirection}s recorded for {monthLabel(selectedMonth)}. A reading before and during the selected month is needed.</p>}
            <p className="report-direction-note">Change is informational, not a health score. Choose the measurement and direction that match the goal you want to monitor.</p>
          </section>
        </div>

        <div className="report-grid">
          <section className="panel report-panel report-panel-wide">
            <div className="report-panel-heading">
              <div><h2>Monthly measurement check-ins</h2><p>Clients without any recorded measurement in {monthLabel(selectedMonth)}. One measured value is enough; no specific fields are assumed mandatory.</p></div>
              <CalendarCheck size={18} />
            </div>
            {missingMeasurements.length ? (
              <div className="report-missing-list">
                {missingMeasurements.map((participant) => {
                  const registration = monthRegistrations.find((item) => item.participantId === participant.id && item.isPrimary);
                  const campName = registration ? campById.get(registration.campId)?.name : "";
                  const lastMeasurement = lastMeasurementByParticipant.get(participant.id);
                  return (
                    <div className="report-missing-row" key={participant.id}>
                      <div className="report-missing-client">
                        <Link href={`/participants?id=${participant.id}`}>{fullName(participant)}</Link>
                        <small>{campName || "No primary camp"}</small>
                      </div>
                      <span className={lastMeasurement ? "" : "report-never-measured"}>
                        {lastMeasurement ? `Last recorded ${formatDateYear(lastMeasurement.recordedOn)}` : "No measurements on file"}
                      </span>
                      <Link className="report-follow-up-link" href={`/participants?id=${participant.id}`}>Open profile <span aria-hidden="true">→</span></Link>
                    </div>
                  );
                })}
              </div>
            ) : reportParticipants.length ? (
              <p className="empty-state">Every non-archived client has a measurement record in {monthLabel(selectedMonth)}.</p>
            ) : <p className="empty-state">No non-archived clients to check.</p>}
          </section>
        </div>

        <div className="report-grid">
          <section className="panel report-panel">
            <div className="report-panel-heading"><div><h2>Camp capacity</h2><p>Active registered clients against each camp limit.</p></div><Users size={18} /></div>
            {campRows.length ? (
              <div className="participant-table-wrap">
                <table className="participant-table">
                  <thead><tr><th>CAMP</th><th>CLIENTS</th><th>AVAILABLE</th><th>CAPACITY</th></tr></thead>
                  <tbody>{campRows.map(({ camp, members, spaces }) => (
                    <tr key={camp.id}><td>{camp.name}</td><td>{members}</td><td>{spaces}</td><td>{camp.capacity}</td></tr>
                  ))}</tbody>
                </table>
              </div>
            ) : <p className="empty-state">No camps to report yet.</p>}
          </section>

          <section className="panel report-panel">
            <div className="report-panel-heading"><div><h2>Payment follow-up</h2><p>Outstanding payment records by current status.</p></div><CreditCard size={18} /></div>
            <div className="report-follow-up">
              <div><span>Unpaid</span><strong>{outstanding.length}</strong><small>{formatMoney(outstanding.reduce((sum, item) => sum + item.amount, 0))} outstanding</small></div>
              <div><span>Expired</span><strong>{expired.length}</strong><small>{formatMoney(expired.reduce((sum, item) => sum + item.amount, 0))} overdue</small></div>
            </div>
          </section>

          <section className="panel report-panel">
            <div className="report-panel-heading"><div><h2>Membership growth</h2><p>New camp registrations over the last six months.</p></div><BarChart3 size={18} /></div>
            <div className="report-growth-list">
              {growthMonths.map(({ key, count }) => {
                const max = Math.max(...growthMonths.map((item) => item.count), 1);
                return (
                  <div className="report-growth-row" key={key}>
                    <span>{monthLabel(key)}</span>
                    <span className="report-growth-track"><span style={{ width: `${(count / max) * 100}%` }} /></span>
                    <strong>{count}</strong>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="panel report-panel">
            <div className="report-panel-heading"><div><h2>Trainer assignments</h2><p>Upcoming session coverage for the next 30 days.</p></div><Activity size={18} /></div>
            {campRows.length ? (
              <div className="participant-table-wrap">
                <table className="participant-table">
                  <thead><tr><th>CAMP</th><th>SESSIONS</th><th>TRAINERS</th></tr></thead>
                  <tbody>{campRows.map(({ camp }) => {
                    const sessions = assignedSessions.filter((session) => session.campId === camp.id);
                    return <tr key={camp.id}><td>{camp.name}</td><td>{sessions.length}</td><td>{assignmentsByCamp.get(camp.id)?.size ?? 0}</td></tr>;
                  })}</tbody>
                </table>
              </div>
            ) : <p className="empty-state">No upcoming sessions.</p>}
          </section>
        </div>
        <p className="report-footnote">Payment totals come from the monthly billing ledger. Collection is grouped by payment date; unpaid and expired items are grouped by billing month.</p>
      </div>
    </AppShell>
  );
}
