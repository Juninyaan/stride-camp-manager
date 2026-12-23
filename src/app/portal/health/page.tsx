"use client";

/* eslint-disable react/no-unescaped-entities */

import { useEffect, useState } from "react";
import { Activity, ArrowLeft, BarChart3, HeartPulse, LogOut } from "lucide-react";
import Link from "next/link";
import { useSupabase } from "@/lib/supabase-context";

type Intake = { submitted_at: string | null; medical_clearance_status: string; medically_fit_for_exercise: boolean; health_answers: Record<string, string>; other_medical_conditions: string | null };
type Vital = { id: string; recorded_on: string; height_cm: number | null; weight_kg: number | null; resting_heart_rate: number | null; systolic: number | null; diastolic: number | null };
type Attendance = { session_id: string; title: string; starts_at: string; location: string | null; attendance_status: "present" | "absent" | "excused" };

const questions: Record<string, string> = { chest_pain: "Chest pain or pressure during exercise", dizziness: "Dizziness, fainting, or blackout during exercise", breathing: "Breathing problems or asthma", surgery: "Recent surgery or major injury", conditions: "Blood pressure, diabetes, or heart-related condition", family_history: "Family history of heart disease or chronic disease", allergies: "Allergies or allergic reactions" };
const dateLabel = (value: string) => new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(new Date(`${value.slice(0, 10)}T12:00:00`));

export default function ClientHealthPage() {
  const { client, session, loading } = useSupabase();
  const [intake, setIntake] = useState<Intake | null>(null);
  const [vitals, setVitals] = useState<Vital[]>([]);
  const [attendance, setAttendance] = useState<Attendance[]>([]);
  const [name, setName] = useState("there");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!client || !session) return;
    const supabase = client;
    let active = true;
    async function load() {
      const claim = await supabase.rpc("claim_client_portal");
      if (claim.error) { if (active) { setError(claim.error.message); setBusy(false); } return; }
      const participantId = String(claim.data);
      const [person, intakeResult, vitalsResult, attendanceResult] = await Promise.all([
        supabase.from("participants").select("first_name").eq("id", participantId).single(),
        supabase.from("client_portal_medical_intakes").select("submitted_at, medical_clearance_status, medically_fit_for_exercise, health_answers, other_medical_conditions").eq("participant_id", participantId).maybeSingle(),
        supabase.from("participant_vitals").select("id, recorded_on, height_cm, weight_kg, resting_heart_rate, systolic, diastolic").eq("participant_id", participantId).order("recorded_on", { ascending: true }),
        supabase.rpc("list_my_client_attendance"),
      ]);
      const failure = person.error || intakeResult.error || vitalsResult.error || attendanceResult.error;
      if (active) {
        if (failure) setError(failure.message);
        else { setName(person.data?.first_name || "there"); setIntake((intakeResult.data as Intake | null) ?? null); setVitals((vitalsResult.data ?? []) as Vital[]); setAttendance((attendanceResult.data ?? []) as Attendance[]); }
        setBusy(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [client, session]);

  if (loading || busy) return <main className="client-auth-screen"><div className="auth-loading"><Activity size={22} />Loading your health records...</div></main>;
  if (!session) return <main className="client-auth-screen"><section className="client-auth-card"><h1>Please sign in</h1><p>Sign in to view your private health records.</p><Link className="primary-button" href="/portal">Go to client portal</Link></section></main>;

  const latest = vitals.at(-1);
  const maxWeight = Math.max(...vitals.map((item) => Number(item.weight_kg) || 0), 1);
  const presentCount = attendance.filter((item) => item.attendance_status === "present").length;
  const attendanceRate = attendance.length ? Math.round((presentCount / attendance.length) * 100) : 0;

  return <main className="client-portal"><header className="client-portal-header"><Link className="client-brand" href="/portal"><span className="brand-mark"><Activity size={19} /></span><span>stride<span className="brand-light">camp</span></span></Link><button className="secondary-button" onClick={() => void client?.auth.signOut()} type="button"><LogOut size={15} />Sign out</button></header><div className="client-portal-content"><div className="client-welcome"><div><p className="eyebrow">YOUR HEALTH RECORDS</p><h1>{name}'s progress</h1><p>Only your linked medical, measurement, and attendance records are shown here.</p></div><HeartPulse size={28} /></div>{error && <p className="camp-alert camp-alert-error" role="alert">{error}</p>}<div className="client-health-page-actions"><Link className="secondary-button" href="/portal"><ArrowLeft size={15} />Back to portal</Link></div><section className="client-summary-grid"><article className="client-summary-card"><span className="client-summary-icon"><HeartPulse size={18} /></span><div><small>MEDICAL STATUS</small><strong>{intake?.medically_fit_for_exercise ? "Cleared" : intake?.medical_clearance_status === "submitted" ? "Under review" : intake?.submitted_at ? "Submitted" : "Not submitted"}</strong><span>{intake?.submitted_at ? dateLabel(intake.submitted_at) : "No submission"}</span></div></article><article className="client-summary-card"><span className="client-summary-icon"><Activity size={18} /></span><div><small>ATTENDANCE</small><strong>{attendanceRate}%</strong><span>{presentCount} of {attendance.length} recorded sessions</span></div></article><article className="client-summary-card"><span className="client-summary-icon"><BarChart3 size={18} /></span><div><small>MEASUREMENTS</small><strong>{vitals.length}</strong><span>Records from camp staff</span></div></article></section><section className="client-portal-grid client-health-grid"><section className="client-portal-panel"><div className="client-panel-heading"><div><p className="eyebrow">MEDICAL RECORD</p><h2>Medical intake</h2></div><HeartPulse size={18} /></div><div className="client-health-status"><strong>{intake?.medically_fit_for_exercise ? "Cleared for exercise" : intake?.medical_clearance_status === "submitted" ? "Clearance under review" : intake?.submitted_at ? "Submitted for review" : "Not submitted"}</strong><span>{intake?.submitted_at ? `Submitted ${dateLabel(intake.submitted_at)}` : "Complete your medical intake from the portal."}</span></div>{intake && Object.entries(intake.health_answers || {}).filter(([key]) => !key.endsWith("_details")).map(([key, answer]) => <div className="client-health-answer" key={key}><span>{questions[key] || key}</span><strong>{answer === "yes" ? "Yes" : answer === "no" ? "No" : answer}</strong></div>)}{intake?.other_medical_conditions && <p className="client-health-note"><strong>Other conditions:</strong> {intake.other_medical_conditions}</p>}</section><section className="client-portal-panel"><div className="client-panel-heading"><div><p className="eyebrow">MEASUREMENTS & VITALS</p><h2>Progress chart</h2><p>Measurements recorded by the camp team.</p></div><BarChart3 size={18} /></div>{vitals.length ? <><div className="client-vitals-chart" aria-label="Weight trend chart">{vitals.map((item) => <div className="client-vital-bar" key={item.id}><span style={{ height: `${Math.max(8, ((Number(item.weight_kg) || 0) / maxWeight) * 100)}%` }} /><small>{dateLabel(item.recorded_on)}</small></div>)}</div><div className="client-vitals-latest"><div><small>LATEST WEIGHT</small><strong>{latest?.weight_kg ? `${latest.weight_kg} kg` : "-"}</strong></div><div><small>HEIGHT</small><strong>{latest?.height_cm ? `${latest.height_cm} cm` : "-"}</strong></div><div><small>RESTING HR</small><strong>{latest?.resting_heart_rate ? `${latest.resting_heart_rate} bpm` : "-"}</strong></div><div><small>BLOOD PRESSURE</small><strong>{latest?.systolic && latest?.diastolic ? `${latest.systolic}/${latest.diastolic}` : "-"}</strong></div></div></> : <p className="client-empty">No measurements have been recorded yet.</p>}</section></section><section className="client-portal-panel client-attendance-panel"><div className="client-panel-heading"><div><p className="eyebrow">ATTENDANCE HISTORY</p><h2>Your attendance</h2><p>Only your own session records are shown.</p></div><Activity size={18} /></div>{attendance.length ? <div className="client-attendance-list">{attendance.map((item) => <div className="client-attendance-row" key={item.session_id}><div><strong>{item.title}</strong><span>{dateLabel(item.starts_at)} · {item.location || "Camp session"}</span></div><span className={`client-attendance-badge client-attendance-${item.attendance_status}`}>{item.attendance_status}</span></div>)}</div> : <p className="client-empty">No attendance records have been recorded yet.</p>}</section></div></main>;
}
