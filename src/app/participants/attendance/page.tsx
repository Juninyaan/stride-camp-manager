"use client";

import { Activity, Check, CircleAlert } from "lucide-react";
import { ClientWorkspace } from "@/components/client-workspace";
import { formatDateYear, sortSessions } from "@/lib/camp-model";

export default function ClientAttendancePage() {
  return <ClientWorkspace section="attendance" title="Attendance" description="Review this client’s attendance history across every camp and session.">
    {({ data, participantId }) => {
      const sessions = sortSessions(data.sessions.filter((item) => data.attendance.some((record) => record.sessionId === item.id && record.participantId === participantId)));
      const marks = sessions.map((session) => ({ session, record: data.attendance.find((item) => item.sessionId === session.id && item.participantId === participantId)! }));
      const present = marks.filter((item) => item.record.status === "present").length;
      return <>
        <section className="stats-grid module-stats"><article className="stat-card"><div className="stat-top"><span>Attendance rate</span><span className="stat-icon stat-icon-mint"><Activity size={17} /></span></div><div className="stat-value">{marks.length ? `${Math.round((present / marks.length) * 100)}%` : "—"}</div><p className="stat-foot">Across recorded sessions</p></article><article className="stat-card"><div className="stat-top"><span>Present</span><span className="stat-icon stat-icon-mint"><Check size={17} /></span></div><div className="stat-value">{present}</div><p className="stat-foot">Sessions attended</p></article><article className="stat-card"><div className="stat-top"><span>Absent</span><span className="stat-icon stat-icon-peach"><CircleAlert size={17} /></span></div><div className="stat-value">{marks.filter((item) => item.record.status === "absent").length}</div><p className="stat-foot">Ready for follow-up</p></article></section>
        <section className="panel client-detail-page-panel"><div className="panel-heading"><div><p className="eyebrow">SESSION HISTORY</p><h2>Attendance record</h2><p>Attendance marks are recorded from the camp session workflow.</p></div></div>{marks.length === 0 ? <div className="empty-state">No attendance has been recorded for this client yet.</div> : <div className="participant-table-wrap"><table className="participant-table"><thead><tr><th>SESSION</th><th>CAMP</th><th>DATE</th><th>STATUS</th></tr></thead><tbody>{marks.map(({ session, record }) => <tr key={session.id}><td><strong className="cell-title">{session.title}</strong></td><td>{data.camps.find((camp) => camp.id === session.campId)?.name ?? "Camp"}</td><td>{formatDateYear(session.date)}</td><td><span className={`attend-badge attend-${record.status}`}>{record.status}</span></td></tr>)}</tbody></table></div>}</section>
      </>;
    }}
  </ClientWorkspace>;
}
