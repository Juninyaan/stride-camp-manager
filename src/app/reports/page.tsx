"use client";

import { useMemo, useState } from "react";
import { Activity, BarChart3, CreditCard, Users } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { ModuleHeading } from "@/components/module-heading";
import { addDays, formatMoney, localDate, withExpiry } from "@/lib/camp-model";
import { useCampWorkspace } from "@/lib/use-camp-workspace";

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
  const [year, month] = selectedMonth.split("-").map(Number);
  const monthStart = `${selectedMonth}-01`;
  const monthEnd = localDate(new Date(year, month, 0));
  const monthRegistrations = data.registrations.map((registration) => withExpiry(registration, today));
  const campById = new Map(data.camps.map((camp) => [camp.id, camp]));
  const sessionsById = new Map(data.sessions.map((session) => [session.id, session]));
  const activeParticipantIds = new Set(data.participants.filter((participant) => !participant.archivedAt).map((participant) => participant.id));
  const activeRegistrations = monthRegistrations.filter((registration) =>
    registration.status === "registered" && registration.membershipStatus === "active" &&
    activeParticipantIds.has(registration.participantId) && (campById.get(registration.campId)?.endDate ?? "") >= today,
  );
  const activeClientIds = new Set(activeRegistrations.map((registration) => registration.participantId));
  const monthlyAttendance = data.attendance.filter((record) => {
    const session = sessionsById.get(record.sessionId);
    return session && session.status !== "cancelled" && session.date >= monthStart && session.date <= monthEnd;
  });
  const presentCount = monthlyAttendance.filter((record) => record.status === "present").length;
  const attendanceRate = monthlyAttendance.length ? Math.round((presentCount / monthlyAttendance.length) * 100) : null;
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
    <AppShell active="reports" breadcrumb="Reports" campCount={data.camps.filter((camp) => !camp.archivedAt).length} athleteCount={activeParticipantIds.size}>
      <div className="dashboard-content module-page">
        <ModuleHeading
          eyebrow="OPERATIONS"
          title="Reports"
          description="A quick view of membership, attendance, payments, camp capacity, and upcoming trainer coverage."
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
            <p className="stat-foot">{presentCount} present of {monthlyAttendance.length} marks</p>
          </article>
          <article className="stat-card">
            <div className="stat-top"><span>Collected</span><span className="stat-icon stat-icon-yellow"><CreditCard size={17} /></span></div>
            <div className="stat-value">{formatMoney(collectedAmount)}</div>
            <p className="stat-foot">{paidThisMonth.length} payments recorded in {monthLabel(selectedMonth)}</p>
          </article>
        </section>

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
