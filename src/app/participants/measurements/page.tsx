"use client";

import { HeartPulse } from "lucide-react";
import { ClientWorkspace } from "@/components/client-workspace";
import { formatDateYear } from "@/lib/camp-model";

export default function ClientMeasurementsPage() {
  return <ClientWorkspace section="measurements" title="Measurements" description="Track body measurements and fitness markers over time without mixing them into the general client view.">
    {({ data, participantId }) => { const records = data.vitals.filter((item) => item.participantId === participantId).sort((a, b) => b.recordedOn.localeCompare(a.recordedOn)); return <section className="panel client-detail-page-panel"><div className="panel-heading"><div><p className="eyebrow">PROGRESS TRACKING</p><h2>Fitness & vital records</h2><p>Newest measurements appear first.</p></div><HeartPulse size={18} /></div>{records.length === 0 ? <div className="empty-state">No measurements have been recorded yet.</div> : <div className="participant-table-wrap"><table className="participant-table"><thead><tr><th>DATE</th><th>WEIGHT</th><th>BMI</th><th>BODY FAT</th><th>WAIST / HIP</th><th>HEART RATE</th><th>BLOOD PRESSURE</th></tr></thead><tbody>{records.map((record) => <tr key={record.id}><td>{formatDateYear(record.recordedOn)}</td><td>{record.weightKg !== null ? `${record.weightKg} kg` : "—"}</td><td>{record.bmi ?? "—"}</td><td>{record.bodyFatPct !== null ? `${record.bodyFatPct}%` : "—"}</td><td>{record.waistCm ?? "—"} / {record.hipCm ?? "—"} cm</td><td>{record.restingHeartRate ?? "—"}</td><td>{record.systolic !== null && record.diastolic !== null ? `${record.systolic}/${record.diastolic}` : "—"}</td></tr>)}</tbody></table></div>}</section>; }}
  </ClientWorkspace>;
}
