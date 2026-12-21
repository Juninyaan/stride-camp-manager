"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Activity, ArrowRight, BarChart3, CalendarDays, CheckCircle2, Clock3, FileText, HeartPulse, LogOut, LockKeyhole, Mail, Save, ShieldCheck, UserRound } from "lucide-react";
import { useSupabase } from "@/lib/supabase-context";
import { notifyTelegram } from "@/lib/telegram-notifications";
import { medicalConsentAgreement } from "@/lib/medical-consent";

type Participant = { id: string; first_name: string; last_name: string; email: string | null; phone: string | null };
type Camp = { id: string; name: string; location: string | null; start_date: string; end_date: string };
type Registration = { id: string; camp_id: string; status: string; payment_status: string; amount: number; paid_at: string | null; expires_on: string | null };
type Session = { id: string; camp_id: string; title: string; starts_at: string; ends_at: string; location: string | null; status: string };
type Payment = { id: string; camp_id: string; billing_month: string; due_date: string; amount: number; status: string; paid_at: string | null };
type Vital = { id: string; recorded_on: string; height_cm: number | null; weight_kg: number | null; bmi: number | null; body_fat_pct: number | null; waist_cm: number | null; hip_cm: number | null; chest_cm: number | null; arm_cm: number | null; thigh_cm: number | null; resting_heart_rate: number | null; systolic: number | null; diastolic: number | null; notes: string | null };
type ChartMetric = "weight_kg" | "bmi" | "body_fat_pct" | "waist_cm" | "hip_cm";
type Attendance = { session_id: string; title: string; starts_at: string; location: string | null; attendance_status: "present" | "absent" | "excused" };
type Profile = { participant_id: string; user_id: string; phone: string | null; date_of_birth: string | null; blood_type: string | null; allergies: string | null; medical_conditions: string | null; medications: string | null; emergency_contact_name: string | null; emergency_contact_phone: string | null; medical_notes: string | null; updated_at?: string | null };
type PortalRequest = { id: string; status: "pending" | "approved" | "rejected"; first_name: string; last_name: string | null; phone: string; created_at: string };
type ClientIntake = {
  id: string; participant_id: string; user_id: string; full_legal_name: string; preferred_name: string | null;
  date_of_birth: string | null; phone: string | null; email: string | null; bootcamp_or_cohort: string | null;
  start_date: string | null; blood_type: string | null; occupation: string | null;
  emergency_contact_1_name: string; emergency_contact_1_phone: string; emergency_contact_1_relationship: string | null;
  emergency_contact_2_name: string | null; emergency_contact_2_phone: string | null; emergency_contact_2_relationship: string | null;
  health_answers: Record<string, string>; other_medical_conditions: string | null; consent_accepted: boolean; submitted_at: string | null; updated_at: string;
  medical_clearance_status: "not_required" | "required" | "submitted" | "approved" | "rejected"; medical_clearance_notes: string | null;
  clearance_file_path: string | null; clearance_file_name: string | null; clearance_file_type: string | null; clearance_file_size_bytes: number | null; clearance_submitted_at: string | null; medically_fit_for_exercise: boolean;
  signature_file_path: string | null; signature_file_name: string | null; signature_file_type: string | null; signature_file_size_bytes: number | null;
  id_card_front_path: string | null; id_card_front_name: string | null; id_card_front_type: string | null; id_card_front_size_bytes: number | null;
  id_card_back_path: string | null; id_card_back_name: string | null; id_card_back_type: string | null; id_card_back_size_bytes: number | null;
  documents_submitted_at: string | null;
};

const intakeHealthQuestions = [
  ["chest_pain", "Do you have chest pain or pressure during exercise?"],
  ["dizziness", "Have you ever experienced unexplained dizziness, fainting, or blackout during exercise?"],
  ["breathing", "Do you have breathing problems or an asthmatic condition?"],
  ["surgery", "Have you had surgery or a major injury in the past six months?"],
  ["conditions", "Do you have high blood pressure, high cholesterol, diabetes, or any heart-related condition?"],
  ["family_history", "Does your family have a history of heart disease or other chronic diseases?"],
  ["allergies", "Do you have any allergies or allergic reactions?"],
] as const;
const healthAnswerLabels: Record<string, string> = Object.fromEntries(intakeHealthQuestions.map(([key, question]) => [key, question]));
const escapeReportHtml = (value: unknown) => String(value ?? "—")
  .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;").replaceAll("'", "&#039;");

const enhanceMedicalReportHtml = (report: string) => report.replace("</style>", `<style>
  @media screen {
    body { max-width: 980px; margin: 0 auto; padding: 46px 54px 80px; background: #101112; color: #f4efe2; font-family: Inter, Arial, sans-serif; }
    body::before { display: block; height: 4px; margin: -46px -54px 42px; background: linear-gradient(90deg, #8c6715, #e4bf4e, #8c6715); content: ""; }
    .brand { display: inline-block; margin-bottom: 15px; padding: 7px 11px; border: 1px solid #5d4a1d; border-radius: 999px; background: #241f12; color: #e4c35c; font-size: 11px; letter-spacing: .18em; }
    h1 { color: #fff9ea; font-size: 38px; font-weight: 500; letter-spacing: -.04em; }
    .meta { color: #aca58f; font-size: 12px; }
    h2 { margin-top: 34px; border: 0; color: #e4c35c; font-size: 11px; font-weight: 700; letter-spacing: .16em; text-transform: uppercase; }
    .grid { gap: 10px; }
    .field, td { border-color: #363638; }
    .field { padding: 12px 14px; border: 1px solid #303033; border-radius: 8px; background: #18191a; }
    .field b { margin-bottom: 5px; color: #9d967f; letter-spacing: .08em; }
    table { overflow: hidden; border: 1px solid #303033; border-radius: 9px; background: #18191a; }
    td { padding: 12px 14px; }
    td:first-child { color: #d9d2bd; }
    td:nth-child(2) { color: #f6f0df; }
    .status { padding: 16px; border-color: #6d5720; border-radius: 9px; background: linear-gradient(135deg, #282111, #191817); color: #eee5c9; }
    .signature { padding: 12px; border-color: #6d5720; border-radius: 9px; background: #fff; }
    .footer { margin-top: 42px; border-color: #363638; color: #8f8978; }
    .no-print { border: 1px solid #e4bf4e; border-radius: 7px; background: #d9ad35; color: #17130a; font-weight: 700; cursor: pointer; }
    .no-print:hover { background: #f0cf68; }
  }
  @media print {
    body { color: #222; }
    .brand { padding: 0; border: 0; background: transparent; }
    .field, table, .status { background: #fff; }
    .field, td { border-color: #d9d9d9; }
    h2 { color: #8d6915; }
  }
</style>`);

const money = (value: number) => new Intl.NumberFormat(undefined, { style: "currency", currency: process.env.NEXT_PUBLIC_CURRENCY || "MVR" }).format(value);
const dateLabel = (value: string) => new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" }).format(new Date(`${value.slice(0, 10)}T12:00:00`));
const timeLabel = (value: string) => new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(value));

function ClientMetricGraph({ vitals }: { vitals: Vital[] }) {
  const [metric, setMetric] = useState<ChartMetric>("weight_kg");
  const options: Array<[ChartMetric, string, string]> = [["weight_kg", "Weight", "kg"], ["bmi", "BMI", ""], ["body_fat_pct", "Fat %", "%"], ["waist_cm", "Waist", "cm"], ["hip_cm", "Hip", "cm"]];
  const selected = options.find(([key]) => key === metric) ?? options[0];
  const data = vitals.map((item) => ({ item, value: Number(item[metric]) })).filter(({ value }) => Number.isFinite(value) && value > 0);
  const min = data.length ? Math.min(...data.map(({ value }) => value)) : 0;
  const max = data.length ? Math.max(...data.map(({ value }) => value)) : 1;
  const range = max - min || 1;
  const points = data.map(({ value }, index) => `${data.length === 1 ? 50 : 8 + (index / (data.length - 1)) * 84},${94 - ((value - min) / range) * 68}`).join(" ");
  return <div className="client-metric-graph"><div className="client-metric-switcher">{options.map(([key, label, unit]) => <button className={metric === key ? "client-metric-active" : ""} key={key} onClick={() => setMetric(key)} type="button">{label}{unit ? ` (${unit})` : ""}</button>)}</div>{data.length ? <><div className="client-metric-chart"><svg aria-label={`${selected[1]} progress by recorded date`} role="img" viewBox="0 0 100 110" preserveAspectRatio="none"><line className="client-metric-gridline" x1="8" x2="92" y1="26" y2="26" /><line className="client-metric-gridline" x1="8" x2="92" y1="60" y2="60" /><line className="client-metric-axis" x1="8" x2="92" y1="94" y2="94" /><polyline className="client-metric-line" points={points} />{data.map(({ item, value }, index) => { const x = data.length === 1 ? 50 : 8 + (index / (data.length - 1)) * 84; const y = 94 - ((value - min) / range) * 68; return <g key={item.id}><circle className="client-metric-dot" cx={x} cy={y} r="2.2" /><text className="client-metric-value" x={x} y={Math.max(8, y - 5)} textAnchor="middle">{value}</text><text className="client-metric-date" x={x} y="106" textAnchor="middle">{new Date(`${item.recorded_on.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</text></g>; })}</svg></div><div className="client-metric-caption"><span>{selected[1]} over recorded dates</span><strong>{data.at(-1)?.value} {selected[2]}</strong></div></> : <p className="client-empty">No {selected[1].toLowerCase()} measurements have been recorded yet.</p>}</div>;
}

function ClientMeasurementsTable({ vitals }: { vitals: Vital[] }) {
  return <div className="client-vitals-table-wrap client-all-measurements"><table className="client-vitals-table"><thead><tr><th>Date</th><th>Weight</th><th>BMI</th><th>Fat %</th><th>Waist</th><th>Hip</th><th>Chest</th><th>Arm</th><th>Thigh</th></tr></thead><tbody>{vitals.map((item) => <tr key={item.id}><td>{dateLabel(item.recorded_on)}</td><td>{item.weight_kg ? `${item.weight_kg} kg` : "—"}</td><td>{item.bmi ?? "—"}</td><td>{item.body_fat_pct ? `${item.body_fat_pct}%` : "—"}</td><td>{item.waist_cm ? `${item.waist_cm} cm` : "—"}</td><td>{item.hip_cm ? `${item.hip_cm} cm` : "—"}</td><td>{item.chest_cm ? `${item.chest_cm} cm` : "—"}</td><td>{item.arm_cm ? `${item.arm_cm} cm` : "—"}</td><td>{item.thigh_cm ? `${item.thigh_cm} cm` : "—"}</td></tr>)}</tbody></table></div>;
}

function ClientFlow({ intake, registrations, payments, vitals, attendance, onMedical }: { intake: ClientIntake | null; registrations: Registration[]; payments: Payment[]; vitals: Vital[]; attendance: Attendance[]; onMedical: () => void }) {
  const actions: Array<{ id: string; title: string; detail: string; label?: string; onClick?: () => void }> = [];
  if (!intake?.submitted_at || !intake.consent_accepted) actions.push({ id: "medical", title: "Complete your medical intake", detail: "Submit your health information and consent documents before camp participation.", label: "Open medical intake", onClick: onMedical });
  if (intake?.medical_clearance_status === "required" || intake?.medical_clearance_status === "rejected") actions.push({ id: "clearance", title: "Doctor clearance required", detail: intake.medical_clearance_notes || "Staff need a doctor’s letter before HIIT participation.", label: "Update medical intake", onClick: onMedical });
  if (payments.some((payment) => ["unpaid", "pending"].includes(payment.status))) actions.push({ id: "payment", title: "Payment needs attention", detail: "Review your payment status with the camp team before your next session." });
  const timeline = [
    ...(intake?.submitted_at ? [{ date: intake.submitted_at, title: "Medical intake submitted", detail: "Your medical information was sent to camp staff." }] : []),
    ...payments.filter((payment) => payment.paid_at).map((payment) => ({ date: payment.paid_at as string, title: "Payment recorded", detail: `${payment.billing_month} · ${money(payment.amount)}` })),
    ...vitals.map((vital) => ({ date: vital.recorded_on, title: "Measurement recorded", detail: [vital.weight_kg && `${vital.weight_kg} kg`, vital.bmi && `BMI ${vital.bmi}`, vital.waist_cm && `Waist ${vital.waist_cm} cm`].filter(Boolean).join(" · ") || "Health progress updated." })),
    ...attendance.map((item) => ({ date: item.starts_at, title: `Session ${item.attendance_status}`, detail: item.title })),
  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 8);
  return <><section className="client-flow-panel"><div className="client-panel-heading"><div><p className="eyebrow">YOUR NEXT STEPS</p><h2>Action center</h2><p>We’ll show anything that needs your attention here.</p></div><CheckCircle2 size={18} /></div>{actions.length ? <div className="client-flow-actions">{actions.map((action) => <article className="client-flow-action" key={action.id}><div><strong>{action.title}</strong><span>{action.detail}</span></div>{action.onClick && <button className="secondary-button" onClick={action.onClick} type="button">{action.label}</button>}</article>)}</div> : <div className="client-flow-clear"><CheckCircle2 size={16} /><span>You’re up to date. No action is currently required.</span></div>}</section><section className="client-flow-panel"><div className="client-panel-heading"><div><p className="eyebrow">YOUR JOURNEY</p><h2>Activity timeline</h2><p>Your recent portal, payment, health, and session activity.</p></div><Clock3 size={18} /></div>{timeline.length ? <div className="client-flow-timeline">{timeline.map((event, index) => <article key={`${event.title}-${event.date}-${index}`}><span className="client-flow-dot" /><div><strong>{event.title}</strong><span>{event.detail}</span><small>{new Date(event.date).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}</small></div></article>)}</div> : <p className="client-empty">Your activity will appear here as your camp journey progresses.</p>}</section></>;
}

function ClientRecordsPreview({ intake, registrations, payments, vitals, attendance, onMedical, onReport }: { intake: ClientIntake | null; registrations: Registration[]; payments: Payment[]; vitals: Vital[]; attendance: Attendance[]; onMedical: () => void; onReport: () => void }) {
  const [expanded, setExpanded] = useState(true);
  const present = attendance.filter((item) => item.attendance_status === "present").length;
  const rate = attendance.length ? Math.round((present / attendance.length) * 100) : 0;
  const latest = vitals.at(-1);
  const maxWeight = Math.max(...vitals.map((item) => Number(item.weight_kg) || 0), 1);
  useEffect(() => {
    const section = document.querySelector<HTMLElement>(".client-records-detail > section:nth-child(2)");
    const heading = section?.querySelector<HTMLElement>(".client-records-detail-heading");
    if (!section || !heading || !expanded) return;
    const host = document.createElement("div");
    host.className = "client-metric-graph-host";
    heading.insertAdjacentElement("afterend", host);
    const root: Root = createRoot(host);
    root.render(<><ClientMetricGraph vitals={vitals} /><ClientMeasurementsTable vitals={vitals} /></>);
    return () => { root.unmount(); host.remove(); };
  }, [expanded, vitals]);
  useEffect(() => {
    const preview = document.querySelector<HTMLElement>(".client-records-preview");
    const grid = preview?.querySelector<HTMLElement>(".client-records-grid");
    if (!preview || !grid) return;
    const host = document.createElement("div");
    host.className = "client-flow-host";
    grid.insertAdjacentElement("beforebegin", host);
    const root: Root = createRoot(host);
    root.render(<ClientFlow intake={intake} registrations={registrations} payments={payments} vitals={vitals} attendance={attendance} onMedical={onMedical} />);
    return () => { root.unmount(); host.remove(); };
  }, [attendance, intake, onMedical, payments, registrations, vitals]);
  useEffect(() => {
    const heading = document.querySelector<HTMLElement>(".client-records-preview > .client-panel-heading");
    if (!heading || heading.querySelector(".client-report-download")) return;
    const button = document.createElement("button");
    button.className = "secondary-button client-report-download";
    button.type = "button";
    button.textContent = "Download medical report";
    button.addEventListener("click", onReport);
    heading.appendChild(button);
    return () => button.removeEventListener("click", onReport);
  }, [onReport]);
  return <section className="client-records-preview"><div className="client-panel-heading"><div><p className="eyebrow">YOUR RECORDS</p><h2>Health and attendance</h2><p>Your private measurements, vitals, and session history.</p></div><button className="secondary-button" onClick={() => setExpanded((value) => !value)} type="button">{expanded ? "Hide full records" : "View full records"} <ArrowRight size={14} /></button></div><div className="client-records-grid"><article><span className="client-summary-icon"><HeartPulse size={17} /></span><div><small>MEDICAL STATUS</small><strong>{intake?.medically_fit_for_exercise ? "Cleared" : intake?.medical_clearance_status === "submitted" ? "Under review" : intake?.submitted_at ? "Submitted" : "Not submitted"}</strong><span>{intake?.submitted_at ? dateLabel(intake.submitted_at) : "Complete your intake"}</span></div></article><article><span className="client-summary-icon"><BarChart3 size={17} /></span><div><small>LATEST VITALS</small><strong>{latest?.weight_kg ? `${latest.weight_kg} kg` : "No measurements"}</strong><span>{latest?.resting_heart_rate ? `${latest.resting_heart_rate} bpm resting HR` : "Record not available yet"}</span></div></article><article><span className="client-summary-icon"><Activity size={17} /></span><div><small>ATTENDANCE</small><strong>{attendance.length ? `${rate}% present` : "No records"}</strong><span>{attendance.length ? `${present} of ${attendance.length} sessions` : "Attendance appears after sessions"}</span></div></article></div>{expanded && <div className="client-records-detail"><section><div className="client-records-detail-heading"><div><p className="eyebrow">MEDICAL INTAKE</p><h3>Submitted health information</h3></div><HeartPulse size={18} /></div>{intake ? <><div className="client-records-fields"><span><small>SUBMITTED</small><strong>{intake.submitted_at ? dateLabel(intake.submitted_at) : "Not submitted"}</strong></span><span><small>CLEARANCE</small><strong>{intake.medically_fit_for_exercise ? "Cleared" : intake.medical_clearance_status}</strong></span><span><small>OTHER CONDITIONS</small><strong>{intake.other_medical_conditions || "None recorded"}</strong></span></div><div className="client-health-answer-list">{Object.entries(intake.health_answers || {}).filter(([key]) => !key.endsWith("_details")).map(([key, answer]) => <div key={key}><span>{healthAnswerLabels[key] || key}</span><strong>{answer}</strong></div>)}</div></> : <p className="client-empty">No medical intake record is available.</p>}</section><section><div className="client-records-detail-heading"><div><p className="eyebrow">MEASUREMENTS & VITALS</p><h3>Progress over time</h3></div><BarChart3 size={18} /></div>{vitals.length ? <><div className="client-vitals-chart" aria-label="Weight progress chart">{vitals.map((item) => <div className="client-vital-bar" key={item.id}><span style={{ height: `${Math.max(8, ((Number(item.weight_kg) || 0) / maxWeight) * 100)}%` }} /><small>{dateLabel(item.recorded_on)}</small></div>)}</div><div className="client-vitals-table-wrap"><table className="client-vitals-table"><thead><tr><th>Date</th><th>Weight</th><th>Height</th><th>Resting HR</th><th>Blood pressure</th><th>Notes</th></tr></thead><tbody>{vitals.map((item) => <tr key={item.id}><td>{dateLabel(item.recorded_on)}</td><td>{item.weight_kg ? `${item.weight_kg} kg` : "—"}</td><td>{item.height_cm ? `${item.height_cm} cm` : "—"}</td><td>{item.resting_heart_rate ? `${item.resting_heart_rate} bpm` : "—"}</td><td>{item.systolic && item.diastolic ? `${item.systolic}/${item.diastolic}` : "—"}</td><td>{item.notes || "—"}</td></tr>)}</tbody></table></div></> : <p className="client-empty">No measurements have been recorded yet.</p>}</section><section><div className="client-records-detail-heading"><div><p className="eyebrow">ATTENDANCE HISTORY</p><h3>All recorded sessions</h3></div><Activity size={18} /></div>{attendance.length ? <div className="client-attendance-list">{attendance.map((item) => <div className="client-attendance-row" key={item.session_id}><div><strong>{item.title}</strong><span>{dateLabel(item.starts_at)} · {item.location || "Camp session"}</span></div><span className={`client-attendance-badge client-attendance-${item.attendance_status}`}>{item.attendance_status}</span></div>)}</div> : <p className="client-empty">No attendance records have been recorded yet.</p>}</section></div>}</section>;
}

function ClientAuth({ client }: { client: NonNullable<ReturnType<typeof useSupabase>["client"]> }) {
  const [signUp, setSignUp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    const values = new FormData(event.currentTarget);
    const email = String(values.get("email")).trim();
    const password = String(values.get("password"));
    const result = signUp
      ? await client.auth.signUp({ email, password, options: { data: { account_type: "client" } } })
      : await client.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (result.error) { setError(result.error.message); return; }
    if (signUp && !result.data.session) setMessage("Account created. Confirm your email, then return here to sign in.");
  }

  return <main className="client-auth-screen"><section className="client-auth-card"><div className="client-brand"><span className="brand-mark"><Activity size={19} /></span><span>stride<span className="brand-light">camp</span></span></div><span className="client-auth-icon"><LockKeyhole size={18} /></span><p className="eyebrow">CLIENT PORTAL</p><h1>{signUp ? "Create your client login" : "Welcome back"}</h1><p>Use the email address registered with your camp.</p><form className="auth-form" onSubmit={submit}><label>Email address<span className="auth-input-wrap"><Mail size={16} /><input autoComplete="email" name="email" placeholder="you@example.com" required type="email" /></span></label><label>Password<span className="auth-input-wrap"><LockKeyhole size={16} /><input autoComplete={signUp ? "new-password" : "current-password"} minLength={8} name="password" placeholder="At least 8 characters" required type="password" /></span></label>{error && <p className="auth-error" role="alert">{error}</p>}{message && <p className="auth-message" role="status">{message}</p>}<button className="primary-button auth-submit" disabled={busy} type="submit">{busy ? "Please wait…" : signUp ? "Create account" : "Sign in"}<ArrowRight size={16} /></button></form><p className="auth-toggle">{signUp ? "Already have an account?" : "New to the camp?"}<button type="button" onClick={() => { setSignUp(!signUp); setError(""); setMessage(""); }}>{signUp ? "Sign in" : "Create a login"}</button></p><p className="client-auth-note">Only your own schedule, payment status, and personal details are shown.</p></section></main>;
}

function ClientIntakeForm({
  client, session, participant, existing, onSaved,
}: {
  client: NonNullable<ReturnType<typeof useSupabase>["client"]>;
  session: NonNullable<ReturnType<typeof useSupabase>["session"]>;
  participant: Participant;
  existing: ClientIntake | null;
  onSaved: (intake: ClientIntake | null) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [clearanceSaving, setClearanceSaving] = useState(false);
  const [signatureStarted, setSignatureStarted] = useState(false);
  const submitIntent = useRef(false);
  const signatureCanvas = useRef<HTMLCanvasElement>(null);
  const [values, setValues] = useState<Record<string, string>>(() => ({
    full_legal_name: existing?.full_legal_name || [participant.first_name, participant.last_name].filter(Boolean).join(" "),
    preferred_name: existing?.preferred_name || "", date_of_birth: existing?.date_of_birth || "",
    phone: existing?.phone || participant.phone || "", email: existing?.email || session.user.email || "",
    bootcamp_or_cohort: existing?.bootcamp_or_cohort || "", start_date: existing?.start_date || "",
    blood_type: existing?.blood_type || "", occupation: existing?.occupation || "",
    emergency_contact_1_name: existing?.emergency_contact_1_name || "", emergency_contact_1_phone: existing?.emergency_contact_1_phone || "",
    emergency_contact_1_relationship: existing?.emergency_contact_1_relationship || "", emergency_contact_2_name: existing?.emergency_contact_2_name || "",
    emergency_contact_2_phone: existing?.emergency_contact_2_phone || "", emergency_contact_2_relationship: existing?.emergency_contact_2_relationship || "",
    other_medical_conditions: existing?.other_medical_conditions || "", consent_accepted: existing?.consent_accepted ? "true" : "",
    ...Object.fromEntries(intakeHealthQuestions.flatMap(([key]) => [[`health_${key}`, existing?.health_answers?.[key] || ""], [`details_${key}`, existing?.health_answers?.[`${key}_details`] || ""]])),
  }));

  function setValue(name: string, value: string) { setValues((current) => ({ ...current, [name]: value })); }

  function drawSignature(event: ReactPointerEvent<HTMLCanvasElement>) {
    const canvas = signatureCanvas.current;
    if (!canvas) return;
    const bounds = canvas.getBoundingClientRect();
    const context = canvas.getContext("2d");
    if (!context) return;
    const scaleX = canvas.width / bounds.width;
    const scaleY = canvas.height / bounds.height;
    const x = (event.clientX - bounds.left) * scaleX;
    const y = (event.clientY - bounds.top) * scaleY;
    if (event.type === "pointerdown") { canvas.setPointerCapture(event.pointerId); context.beginPath(); context.moveTo(x, y); setSignatureStarted(true); }
    else if (event.type === "pointermove" && event.buttons === 1) { context.lineTo(x, y); context.stroke(); }
  }

  function clearSignature() {
    const canvas = signatureCanvas.current;
    const context = canvas?.getContext("2d");
    if (canvas && context) context.clearRect(0, 0, canvas.width, canvas.height);
    setSignatureStarted(false);
  }

  async function uploadConsentDocuments(form: FormData) {
    const canvas = signatureCanvas.current;
    const front = (form.get("id_card_front") as File) || null;
    const back = (form.get("id_card_back") as File) || null;
    if (!signatureStarted || !canvas || !front?.size || !back?.size) throw new Error("Draw your signature and attach both sides of your ID card before submitting.");
    if (front.size > 10 * 1024 * 1024 || back.size > 10 * 1024 * 1024) throw new Error("Each ID card image must be smaller than 10 MB.");
    const signatureBlob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Could not read the signature.")), "image/png"));
    const files = [
      { key: "signature", file: new File([signatureBlob], "digital-signature.png", { type: "image/png" }), max: 2 * 1024 * 1024 },
      { key: "id_card_front", file: front, max: 10 * 1024 * 1024 },
      { key: "id_card_back", file: back, max: 10 * 1024 * 1024 },
    ];
    const uploaded: string[] = [];
    const paths: Record<string, { path: string; file: File }> = {};
    for (const item of files) {
      if (item.file.size > item.max) throw new Error(`${item.key === "signature" ? "The signature" : "Each ID card image"} is too large.`);
      const path = `${session.user.id}/${participant.id}/${crypto.randomUUID()}-${item.file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
      const result = await client.storage.from("client-medical-documents").upload(path, item.file, { contentType: item.file.type, upsert: false });
      if (result.error) { await client.storage.from("client-medical-documents").remove(uploaded); throw new Error(result.error.message); }
      uploaded.push(path); paths[item.key] = { path, file: item.file };
    }
    return { paths, uploaded };
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true); setError(""); setNotice("");
    const form = new FormData(event.currentTarget);
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const action = form.get("action");
    const submit = submitIntent.current || submitter?.value === "submit" || submitter?.textContent?.includes("Submit") || action === "submit" || (submitter === null && action === null && form.get("consent_accepted") === "on");
    submitIntent.current = false;
    const healthAnswers = Object.fromEntries(intakeHealthQuestions.flatMap(([key]) => [
      [key, String(form.get(`health_${key}`) || "")],
      [`${key}_details`, String(form.get(`details_${key}`) || "")],
    ]));
    const payload = {
      full_legal_name: String(form.get("full_legal_name") || "").trim(), preferred_name: String(form.get("preferred_name") || "").trim(),
      date_of_birth: String(form.get("date_of_birth") || ""), phone: String(form.get("phone") || "").trim(), email: String(form.get("email") || "").trim(),
      bootcamp_or_cohort: String(form.get("bootcamp_or_cohort") || "").trim(), start_date: String(form.get("start_date") || ""), blood_type: String(form.get("blood_type") || ""), occupation: String(form.get("occupation") || "").trim(),
      emergency_contact_1_name: String(form.get("emergency_contact_1_name") || "").trim(), emergency_contact_1_phone: String(form.get("emergency_contact_1_phone") || "").trim(), emergency_contact_1_relationship: String(form.get("emergency_contact_1_relationship") || "").trim(),
      emergency_contact_2_name: String(form.get("emergency_contact_2_name") || "").trim(), emergency_contact_2_phone: String(form.get("emergency_contact_2_phone") || "").trim(), emergency_contact_2_relationship: String(form.get("emergency_contact_2_relationship") || "").trim(),
      health_answers: healthAnswers, other_medical_conditions: String(form.get("other_medical_conditions") || "").trim(), consent_accepted: form.get("consent_accepted") === "on",
    };
    if (submit) {
      const missing: string[] = [];
      if (!payload.full_legal_name) missing.push("Full legal name");
      if (!payload.emergency_contact_1_name) missing.push("Emergency contact 1 name");
      if (!payload.emergency_contact_1_phone) missing.push("Emergency contact 1 phone");
      if (!payload.consent_accepted) missing.push("Consent confirmation");
      if (payload.email && !/^\S+@\S+\.\S+$/.test(payload.email)) missing.push("a valid email address");
      if (missing.length) {
        setError(`Before submitting, complete: ${missing.join(", ")}.`);
        setSaving(false);
        return;
      }
    }
    let documentUpload: Awaited<ReturnType<typeof uploadConsentDocuments>> | null = null;
    if (submit) {
      try { documentUpload = await uploadConsentDocuments(form); }
      catch (uploadError) { setError(uploadError instanceof Error ? uploadError.message : "Attach the required consent documents."); setSaving(false); return; }
    }
    const result = await client.rpc("save_client_portal_medical_intake", { p_participant_id: participant.id, p_intake: payload, p_submit: submit });
    if (result.error) { if (documentUpload) await client.storage.from("client-medical-documents").remove(documentUpload.uploaded); setError(result.error.message); setSaving(false); return; }
    if (submit && documentUpload) {
      const documentResult = await client.rpc("submit_client_medical_documents", {
        p_participant_id: participant.id,
        p_signature_path: documentUpload.paths.signature.path, p_signature_name: documentUpload.paths.signature.file.name, p_signature_type: documentUpload.paths.signature.file.type, p_signature_size_bytes: documentUpload.paths.signature.file.size,
        p_id_card_front_path: documentUpload.paths.id_card_front.path, p_id_card_front_name: documentUpload.paths.id_card_front.file.name, p_id_card_front_type: documentUpload.paths.id_card_front.file.type, p_id_card_front_size_bytes: documentUpload.paths.id_card_front.file.size,
        p_id_card_back_path: documentUpload.paths.id_card_back.path, p_id_card_back_name: documentUpload.paths.id_card_back.file.name, p_id_card_back_type: documentUpload.paths.id_card_back.file.type, p_id_card_back_size_bytes: documentUpload.paths.id_card_back.file.size,
      });
      if (documentResult.error) { await client.storage.from("client-medical-documents").remove(documentUpload.uploaded); setError(documentResult.error.message); setSaving(false); return; }
    }
    setNotice(submit ? "Your medical intake was submitted successfully and is now available for staff review." : "Draft saved. You can return and finish it later.");
    setSaving(false);
    if (submit) {
      setSubmitted(true);
      void notifyTelegram(session, existing?.submitted_at ? "medical_updated" : "medical_submitted", { clientName: payload.full_legal_name || participant.first_name, changed: existing?.submitted_at ? "Medical details or consent documents" : undefined });
    } else if (existing?.submitted_at) {
      void notifyTelegram(session, "medical_updated", { clientName: payload.full_legal_name || participant.first_name, changed: "Medical details or consent documents" });
    }
  }

  async function uploadClearance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const file = (event.currentTarget.elements.namedItem("clearance_file") as HTMLInputElement)?.files?.[0];
    if (!file) { setError("Choose a doctor consent letter first."); return; }
    if (file.size > 10 * 1024 * 1024) { setError("The doctor letter must be smaller than 10 MB."); return; }
    setClearanceSaving(true); setError(""); setNotice("");
    const path = `${session.user.id}/${participant.id}/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    const upload = await client.storage.from("medical-clearance").upload(path, file, { contentType: file.type || "application/octet-stream", upsert: false });
    if (upload.error) { setError(upload.error.message); setClearanceSaving(false); return; }
    const result = await client.rpc("submit_client_medical_clearance", { p_participant_id: participant.id, p_file_path: path, p_file_name: file.name, p_file_type: file.type || "application/octet-stream", p_file_size_bytes: file.size });
    setClearanceSaving(false);
    if (result.error) { await client.storage.from("medical-clearance").remove([path]); setError(result.error.message); return; }
    setNotice("Your doctor letter was submitted for staff review.");
    window.setTimeout(() => onSaved(null), 500);
  }

  if (submitted) return <main className="client-portal client-intake-page"><header className="client-portal-header"><a aria-label="Go to client portal home" className="client-brand" href="/portal"><span className="brand-mark"><Activity size={19} /></span><span>stride<span className="brand-light">camp</span></span></a><button className="secondary-button" onClick={() => void client.auth.signOut()} type="button"><LogOut size={15} />Sign out</button></header><div className="client-portal-content"><section className="client-portal-panel client-intake-consent"><div className="client-panel-heading"><div><p className="eyebrow">SUBMISSION COMPLETE</p><h1>Medical intake submitted successfully</h1><p>Your medical form and consent documents have been sent to the camp staff for review.</p></div><CheckCircle2 size={30} /></div><p className="auth-message" role="status">Staff can now review your submitted medical information from the Approvals queue.</p><button className="primary-button" onClick={() => onSaved(null)} type="button">Continue to my portal</button></section></div></main>;

  return (
    <main className="client-portal client-intake-page">
      <header className="client-portal-header"><a aria-label="Go to client portal home" className="client-brand" href="/portal"><span className="brand-mark"><Activity size={19} /></span><span>stride<span className="brand-light">camp</span></span></a><button className="secondary-button" onClick={() => void client.auth.signOut()} type="button"><LogOut size={15} />Sign out</button></header>
      <div className="client-portal-content">
        <section className="client-intake-hero"><div><p className="eyebrow">WELCOME TO YOUR CLIENT PORTAL</p><h1>Complete your medical intake</h1><p>Before we show your schedule and payment details, please provide this information securely to the camp team.</p></div><FileText size={30} /></section>
        <form className="client-intake-form" noValidate onSubmit={save}>
          <section className="client-portal-panel"><div className="client-panel-heading"><div><p className="eyebrow">PERSONAL DETAILS</p><h2>About you</h2></div><UserRound size={18} /></div><div className="client-intake-grid">
            {[["full_legal_name", "Full legal name", "text", true], ["preferred_name", "Preferred name", "text", false], ["date_of_birth", "Date of birth", "date", false], ["phone", "Phone number", "tel", false], ["email", "Email", "email", false], ["bootcamp_or_cohort", "Bootcamp or cohort", "text", false], ["start_date", "Start date", "date", false], ["occupation", "Occupation", "text", false]].map(([name, label, type, required]) => <label key={name as string}>{label as string}{required ? " *" : ""}<input aria-required={Boolean(required)} name={name as string} type={type as string} value={values[name as string] || ""} onChange={(event) => setValue(name as string, event.target.value)} /></label>)}
            <label>Blood type<select name="blood_type" value={values.blood_type || ""} onChange={(event) => setValue("blood_type", event.target.value)}><option value="">Select</option>{["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((item) => <option key={item}>{item}</option>)}</select></label>
          </div></section>
          <section className="client-portal-panel"><div className="client-panel-heading"><div><p className="eyebrow">EMERGENCY CONTACTS</p><h2>Who should we contact?</h2><p>Contact 1 is required. Contact 2 is optional.</p></div><ShieldCheck size={18} /></div><div className="client-intake-grid">
            {[["emergency_contact_1_name", "Contact 1 name", true], ["emergency_contact_1_phone", "Contact 1 phone", true], ["emergency_contact_1_relationship", "Contact 1 relationship", false], ["emergency_contact_2_name", "Contact 2 name", false], ["emergency_contact_2_phone", "Contact 2 phone", false], ["emergency_contact_2_relationship", "Contact 2 relationship", false]].map(([name, label, required]) => <label key={name as string}>{label as string}{required ? " *" : ""}<input aria-required={Boolean(required)} name={name as string} type={(String(name).includes("phone") ? "tel" : "text")} value={values[name as string] || ""} onChange={(event) => setValue(name as string, event.target.value)} /></label>)}
          </div></section>
          <section className="client-portal-panel"><div className="client-panel-heading"><div><p className="eyebrow">HEALTH QUESTIONS</p><h2>Tell us about your health</h2><p>Choose Yes or No. If you answer Yes, add any useful details.</p></div><HeartPulse size={18} /></div><div className="client-health-question-list">
            {intakeHealthQuestions.map(([key, question]) => <fieldset key={key}><legend>{question}</legend><div className="client-health-options"><label><input checked={values[`health_${key}`] === "yes"} name={`health_${key}`} onChange={() => setValue(`health_${key}`, "yes")} type="radio" value="yes" />Yes</label><label><input checked={values[`health_${key}`] === "no"} name={`health_${key}`} onChange={() => setValue(`health_${key}`, "no")} type="radio" value="no" />No</label></div>{values[`health_${key}`] === "yes" && <textarea aria-label={`${question} details`} name={`details_${key}`} placeholder="Please provide details (optional)" value={values[`details_${key}`] || ""} onChange={(event) => setValue(`details_${key}`, event.target.value)} />}</fieldset>)}
          </div><label className="client-intake-wide">Please list any other medical conditions. If you have none, write: “I do not have any other medical conditions.”<textarea name="other_medical_conditions" value={values.other_medical_conditions || ""} onChange={(event) => setValue("other_medical_conditions", event.target.value)} /></label></section>
          <section className="client-portal-panel client-consent-documents"><div className="client-panel-heading"><div><p className="eyebrow">IDENTITY AND SIGNATURE</p><h2>Consent documents</h2><p>Your signature and both sides of your ID card are required for secure medical consent.</p></div><FileText size={18} /></div><div className="client-signature-field"><label htmlFor="client-signature">Digital signature</label><canvas aria-label="Draw your digital signature" className="client-signature-canvas" height={180} id="client-signature" onPointerDown={drawSignature} onPointerMove={drawSignature} ref={signatureCanvas} width={720} /><div className="client-signature-actions"><span>{signatureStarted ? "Signature captured" : "Use your finger, mouse, or stylus to sign."}</span><button className="secondary-button" onClick={clearSignature} type="button">Clear signature</button></div></div><div className="client-intake-grid client-document-grid"><label>ID card front<input accept="image/jpeg,image/png,application/pdf" name="id_card_front" type="file" /><small>JPG, PNG, or PDF up to 10 MB.</small></label><label>ID card back<input accept="image/jpeg,image/png,application/pdf" name="id_card_back" type="file" /><small>JPG, PNG, or PDF up to 10 MB.</small></label></div></section>
          <section className="client-portal-panel client-intake-consent"><div className="client-panel-heading"><div><p className="eyebrow">FINAL STEP</p><h2>Consent and submission</h2></div><ShieldCheck size={18} /></div><label className="client-consent-check"><input checked={values.consent_accepted === "true"} name="consent_accepted" onChange={(event) => setValue("consent_accepted", event.target.checked ? "true" : "")} type="checkbox" />I confirm that the information I provided is accurate and I consent to the camp storing and using it to support my participation and respond to emergencies. *</label>{error && <p className="auth-error" role="alert">{error}</p>}{notice && <p className="auth-message" role="status">{notice}</p>}<div className="client-profile-actions"><span>Medical details are visible only to you and the camp team.</span><button className="secondary-button" disabled={saving} name="action" value="draft" type="submit"><Save size={15} />{saving ? "Saving…" : "Save draft"}</button><button className="primary-button" disabled={saving} name="action" value="submit" type="submit"><CheckCircle2 size={15} />Submit and continue</button></div></section>
          <p className="client-consent-check">By checking the consent box above, I agree: {medicalConsentAgreement}</p></form>
        {existing && ["required", "rejected", "submitted"].includes(existing.medical_clearance_status) && <section className="client-portal-panel client-clearance-panel"><div className="client-panel-heading"><div><p className="eyebrow">MEDICAL CLEARANCE</p><h2>Doctor consent for HIIT</h2><p>{existing.medical_clearance_status === "required" || existing.medical_clearance_status === "rejected" ? "Staff require a doctor’s letter before you participate in HIIT workouts." : "Your doctor letter is with staff for review."}</p></div><ShieldCheck size={18} /></div>{existing.medical_clearance_status === "submitted" ? <p className="client-clearance-status">Submitted for staff review{existing.clearance_file_name ? ` · ${existing.clearance_file_name}` : ""}</p> : <form onSubmit={uploadClearance}><label className="client-file-field">Attach doctor consent letter<input accept="application/pdf,image/jpeg,image/png" name="clearance_file" required type="file" /><small>PDF, JPG, or PNG up to 10 MB.</small></label>{existing.medical_clearance_notes && <p className="auth-error">Staff note: {existing.medical_clearance_notes}</p>}<button className="primary-button" disabled={clearanceSaving} type="submit"><FileText size={15} />{clearanceSaving ? "Uploading…" : "Submit doctor letter"}</button></form>}</section>}
      </div>
    </main>
  );

}

export default function ClientPortalPage() {
  const { client, session, loading } = useSupabase();
  const [participant, setParticipant] = useState<Participant | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [camps, setCamps] = useState<Camp[]>([]);
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [vitals, setVitals] = useState<Vital[]>([]);
  const [attendance, setAttendance] = useState<Attendance[]>([]);
  const [portalRequest, setPortalRequest] = useState<PortalRequest | null>(null);
  const [intake, setIntake] = useState<ClientIntake | null>(null);
  const [editingIntake, setEditingIntake] = useState(false);
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function loadPortal() {
    if (!client || !session) return;
    setBusy(true); setError("");
    const claim = await client.rpc("claim_client_portal");
    if (claim.error) {
      const requestResult = await client.from("client_portal_requests").select("id, status, first_name, last_name, phone, created_at").eq("user_id", session.user.id).maybeSingle();
      if (requestResult.error) { setError(requestResult.error.message); setBusy(false); return; }
      setPortalRequest((requestResult.data as PortalRequest | null) ?? null);
      setError(claim.error.message); setBusy(false); return;
    }
    const participantId = claim.data as string;
    const [personResult, intakeResult] = await Promise.all([
      client.from("participants").select("id, first_name, last_name, email, phone").eq("id", participantId).single(),
      client.from("client_portal_medical_intakes").select("*").eq("participant_id", participantId).maybeSingle(),
    ]);
    if (personResult.error || intakeResult.error) { setError((personResult.error || intakeResult.error)?.message || "Unable to load your intake"); setBusy(false); return; }
    setParticipant(personResult.data as Participant);
    const nextIntake = (intakeResult.data as ClientIntake | null) ?? null;
    setIntake(nextIntake);
    if (nextIntake?.medical_clearance_status === "required" || nextIntake?.medical_clearance_status === "rejected") {
      setNotice("Action required: staff need a doctor’s clearance letter before you can participate in HIIT. Open your medical intake below to upload it.");
    } else if (nextIntake?.medical_clearance_status === "submitted") {
      setNotice("Your doctor’s clearance letter is submitted and waiting for staff review.");
    } else {
      setNotice("");
    }
    if (!intakeResult.data?.submitted_at || !intakeResult.data?.consent_accepted) { setBusy(false); return; }
    const [profileResult, registrationResult, paymentResult, vitalsResult, attendanceResult] = await Promise.all([
      client.from("client_portal_profiles").select("participant_id, user_id, phone, date_of_birth, blood_type, allergies, medical_conditions, medications, emergency_contact_name, emergency_contact_phone, medical_notes, updated_at").eq("user_id", session.user.id).single(),
      client.from("camp_registrations").select("id, camp_id, status, payment_status, amount, paid_at, expires_on").eq("participant_id", participantId).order("registered_at", { ascending: false }),
      client.from("monthly_payments").select("id, camp_id, billing_month, due_date, amount, status, paid_at").eq("participant_id", participantId).order("billing_month", { ascending: false }),
      client.from("participant_vitals").select("id, recorded_on, height_cm, weight_kg, bmi, body_fat_pct, waist_cm, hip_cm, chest_cm, arm_cm, thigh_cm, resting_heart_rate, systolic, diastolic, notes").eq("participant_id", participantId).order("recorded_on", { ascending: true }),
      client.rpc("list_my_client_attendance"),
    ]);
    const failed = [profileResult, registrationResult, paymentResult, vitalsResult, attendanceResult].find((result) => result.error);
    if (failed?.error) { setError(failed.error.message); setBusy(false); return; }
    const nextRegistrations = (registrationResult.data ?? []) as Registration[];
    const campIds = nextRegistrations.map((item) => item.camp_id);
    const [campResult, sessionResult] = await Promise.all([
      campIds.length ? client.from("camps").select("id, name, location, start_date, end_date").in("id", campIds) : Promise.resolve({ data: [], error: null }),
      campIds.length ? client.from("sessions").select("id, camp_id, title, starts_at, ends_at, location, status").in("camp_id", campIds).order("starts_at", { ascending: true }) : Promise.resolve({ data: [], error: null }),
    ]);
    if (campResult.error || sessionResult.error) { setError((campResult.error || sessionResult.error)?.message || "Unable to load your schedule"); setBusy(false); return; }
    const monthlyPayments = (paymentResult.data ?? []) as Payment[];
    const registrationPayments: Payment[] = nextRegistrations
      .filter((item) => item.amount > 0 || item.payment_status !== "unpaid")
      .map((item) => ({
        id: `registration-${item.id}`,
        camp_id: item.camp_id,
        billing_month: "Camp registration",
        due_date: item.expires_on ?? "",
        amount: item.amount,
        status: item.payment_status,
        paid_at: item.paid_at,
      }));
    setPortalRequest(null); setProfile(profileResult.data as Profile); setRegistrations(nextRegistrations); setPayments(monthlyPayments.length ? monthlyPayments : registrationPayments); setVitals((vitalsResult.data ?? []) as Vital[]); setAttendance((attendanceResult.data ?? []) as Attendance[]); setCamps((campResult.data ?? []) as Camp[]); setSessions((sessionResult.data ?? []) as Session[]); setBusy(false);
  }

  // The loader is intentionally triggered only when auth context changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { const timer = window.setTimeout(() => { void loadPortal(); }, 0); return () => window.clearTimeout(timer); }, [client, session]);

  useEffect(() => {
    const brands = Array.from(document.querySelectorAll<HTMLElement>(".client-brand:not(a)"));
    const goHome = () => { window.location.assign("/portal"); };
    brands.forEach((brand) => {
      brand.setAttribute("role", "link");
      brand.setAttribute("tabindex", "0");
      brand.setAttribute("aria-label", "Go to client portal home");
      brand.addEventListener("click", goHome);
    });
    const actions = document.querySelector<HTMLElement>(".client-portal-header-actions");
    const healthLink = actions && !actions.querySelector(".client-health-link") ? document.createElement("a") : null;
    if (healthLink && actions) {
      healthLink.className = "secondary-button client-health-link";
      healthLink.href = "/portal/health";
      healthLink.textContent = "Health records";
      actions.insertBefore(healthLink, actions.firstChild);
    }
    return () => {
      brands.forEach((brand) => brand.removeEventListener("click", goHome));
      healthLink?.remove();
    };
  }, []);

  useEffect(() => {
    const summary = document.querySelector<HTMLElement>(".client-summary-grid");
    if (!summary) return;
    const host = document.createElement("div");
    host.className = "client-records-preview-host";
    summary.insertAdjacentElement("afterend", host);
    const root: Root = createRoot(host);
    root.render(<ClientRecordsPreview intake={intake} registrations={registrations} payments={payments} vitals={vitals} attendance={attendance} onMedical={() => setEditingIntake(true)} onReport={() => void downloadMedicalReport()} />);
    return () => { root.unmount(); host.remove(); };
  }, [attendance, intake, payments, registrations, vitals]);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!client || !session || !profile) return;
    setSaving(true); setNotice(""); setError("");
    const values = new FormData(event.currentTarget);
    const payload = { phone: String(values.get("phone") || "").trim() || null, date_of_birth: String(values.get("date_of_birth") || "") || null, blood_type: String(values.get("blood_type") || "") || null, allergies: String(values.get("allergies") || "").trim() || null, medical_conditions: String(values.get("medical_conditions") || "").trim() || null, medications: String(values.get("medications") || "").trim() || null, emergency_contact_name: String(values.get("emergency_contact_name") || "").trim() || null, emergency_contact_phone: String(values.get("emergency_contact_phone") || "").trim() || null, medical_notes: String(values.get("medical_notes") || "").trim() || null };
    const result = await client.from("client_portal_profiles").update(payload).eq("user_id", session.user.id);
    setSaving(false); if (result.error) { setError(result.error.message); return; } setProfile({ ...profile, ...payload }); setNotice("Your details were saved.");
  }

  async function downloadMedicalReport() {
    if (!client || !intake || !participant) return;
    const reportWindow = window.open("", "_blank");
    if (!reportWindow) { setError("Allow pop-ups to download the medical report."); return; }
    let signatureUrl = "";
    if (intake.signature_file_path) {
      const result = await client.storage.from("client-medical-documents").createSignedUrl(intake.signature_file_path, 600);
      if (!result.error) signatureUrl = result.data.signedUrl;
    }
    const answers = intakeHealthQuestions.map(([key, question]) => `<tr><td>${escapeReportHtml(question)}</td><td>${escapeReportHtml(intake.health_answers?.[key] || "Not answered")}${intake.health_answers?.[`${key}_details`] ? `<br><small>${escapeReportHtml(intake.health_answers[`${key}_details`])}</small>` : ""}</td></tr>`).join("");
    const report = `<!doctype html><html><head><meta charset="utf-8"><title>Stride Medical Report</title><style>@page{size:A4;margin:18mm}body{font-family:Arial,sans-serif;color:#202020;line-height:1.45;font-size:12px}h1{font-size:24px;margin:0 0 4px}h2{font-size:15px;border-bottom:1px solid #bbb;padding-bottom:5px;margin:22px 0 10px}.brand{font-weight:700;color:#a47a00;letter-spacing:.08em;text-transform:uppercase}.meta{color:#555;margin-bottom:18px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:8px 24px}.field{border-bottom:1px solid #ddd;padding:5px 0}.field b{display:block;font-size:10px;color:#666;text-transform:uppercase}.status{padding:8px;background:#f3f0e7;border:1px solid #d5bf70}table{width:100%;border-collapse:collapse}td{border-bottom:1px solid #ddd;padding:7px;vertical-align:top}td:first-child{width:68%;font-weight:600}.signature{max-width:280px;max-height:110px;border:1px solid #aaa;margin-top:8px}.footer{margin-top:30px;font-size:10px;color:#666;border-top:1px solid #ccc;padding-top:8px}.no-print{margin-top:20px;padding:10px 16px}@media print{.no-print{display:none}}</style></head><body><div class="brand">Stride Camp Manager</div><h1>Medical Intake Report</h1><div class="meta">Generated ${escapeReportHtml(new Date().toLocaleString())}</div><div class="grid"><div class="field"><b>Full legal name</b>${escapeReportHtml(intake.full_legal_name)}</div><div class="field"><b>Preferred name</b>${escapeReportHtml(intake.preferred_name || "—")}</div><div class="field"><b>Date of birth</b>${escapeReportHtml(intake.date_of_birth || "—")}</div><div class="field"><b>Phone</b>${escapeReportHtml(intake.phone || participant.phone || "—")}</div><div class="field"><b>Email</b>${escapeReportHtml(intake.email || participant.email || "—")}</div><div class="field"><b>Blood type</b>${escapeReportHtml(intake.blood_type || "—")}</div><div class="field"><b>Occupation</b>${escapeReportHtml(intake.occupation || "—")}</div><div class="field"><b>Camp / cohort</b>${escapeReportHtml(intake.bootcamp_or_cohort || "—")}</div></div><h2>Emergency contacts</h2><div class="grid"><div class="field"><b>Primary contact</b>${escapeReportHtml(intake.emergency_contact_1_name)} · ${escapeReportHtml(intake.emergency_contact_1_phone)}</div><div class="field"><b>Secondary contact</b>${escapeReportHtml(intake.emergency_contact_2_name || "—")} · ${escapeReportHtml(intake.emergency_contact_2_phone || "—")}</div></div><h2>Medical information</h2><table>${answers}</table><div class="field"><b>Other medical conditions</b>${escapeReportHtml(intake.other_medical_conditions || "None recorded")}</div><h2>Consent and review</h2><div class="status"><b>Consent accepted:</b> ${intake.consent_accepted ? "Yes" : "No"}<br><b>Submitted:</b> ${escapeReportHtml(intake.submitted_at || "Not submitted")}<br><b>Medical clearance:</b> ${escapeReportHtml(intake.medical_clearance_status)}${intake.medical_clearance_notes ? `<br><b>Review note:</b> ${escapeReportHtml(intake.medical_clearance_notes)}` : ""}</div><h2>Digital signature</h2>${signatureUrl ? `<img class="signature" src="${escapeReportHtml(signatureUrl)}" alt="Client digital signature">` : "<p>Signature image is not available.</p>"}<p><b>Consent documents:</b> ${intake.documents_submitted_at ? `Submitted ${escapeReportHtml(intake.documents_submitted_at)}. Signature and ID documents are retained securely by Stride Camp Manager.` : "Not submitted."}</p><div class="footer">Confidential personal and medical information. Handle securely.</div><button class="no-print" onclick="window.print()">Print / Save as PDF</button></body></html>`;
    reportWindow.document.write(enhanceMedicalReportHtml(report.replace("</div><h2>Digital signature</h2>", `<br><br><b>Client medical information agreement:</b><br>${escapeReportHtml(medicalConsentAgreement)}</div><h2>Digital signature</h2>`)));
    reportWindow.document.close();
  }

  async function submitPortalRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!client || !session) return;
    setSaving(true); setError(""); setNotice("");
    const values = new FormData(event.currentTarget);
    const result = await client.rpc("submit_client_portal_request", {
      p_first_name: String(values.get("first_name") || "").trim(), p_last_name: String(values.get("last_name") || "").trim() || null,
      p_phone: String(values.get("phone") || "").trim(), p_date_of_birth: String(values.get("date_of_birth") || "") || null,
      p_blood_type: String(values.get("blood_type") || "") || null, p_allergies: String(values.get("allergies") || "").trim() || null,
      p_medical_conditions: String(values.get("medical_conditions") || "").trim() || null, p_medications: String(values.get("medications") || "").trim() || null,
      p_emergency_contact_name: String(values.get("emergency_contact_name") || "").trim() || null, p_emergency_contact_phone: String(values.get("emergency_contact_phone") || "").trim() || null,
    });
    setSaving(false); if (result.error) { setError(result.error.message); return; }
    setNotice("Your request was sent. Camp staff will review the possible matches before linking your account.");
    setPortalRequest({ id: String(result.data), status: "pending", first_name: String(values.get("first_name")), last_name: String(values.get("last_name") || "") || null, phone: String(values.get("phone")), created_at: new Date().toISOString() });
  }

  const campById = useMemo(() => new Map(camps.map((camp) => [camp.id, camp])), [camps]);
  const upcoming = useMemo(() => sessions.filter((item) => item.status !== "cancelled" && new Date(item.starts_at) >= new Date()).slice(0, 8), [sessions]);
  const nextSession = upcoming[0];
  const latestVital = vitals[vitals.length - 1];
  const maxWeight = Math.max(...vitals.map((item) => Number(item.weight_kg) || 0), 1);
  const submittedAnswers = intake ? intakeHealthQuestions
    .map(([key]) => ({ key, answer: intake.health_answers?.[key], details: intake.health_answers?.[`${key}_details`] }))
    .filter((item) => item.answer) : [];

  if (loading) return <main className="client-auth-screen"><div className="auth-loading"><Activity size={22} />Loading your portal…</div></main>;
  if (!client) return <main className="client-auth-screen"><section className="client-auth-card"><h1>Client portal unavailable</h1><p>Supabase authentication is not configured.</p></section></main>;
  if (!session) return <ClientAuth client={client} />;
  if (busy) return <main className="client-auth-screen"><div className="auth-loading"><Activity size={22} />Loading your details…</div></main>;
   if (participant && (editingIntake || !intake?.submitted_at || !intake.consent_accepted || intake.medical_clearance_status === "required" || intake.medical_clearance_status === "rejected")) return <ClientIntakeForm client={client} session={session} participant={participant} existing={intake} onSaved={() => { setEditingIntake(false); void loadPortal(); }} />;
  if (error && !participant) return <main className="client-auth-screen"><section className="client-auth-card"><div className="client-brand"><span className="brand-mark"><Activity size={19} /></span><span>stride<span className="brand-light">camp</span></span></div><h1>{portalRequest?.status === "pending" ? "Your profile is awaiting approval" : "Create your client profile"}</h1>{portalRequest?.status === "pending" ? <><p>Your request was submitted for review. Staff will confirm the correct client record before your schedule and payment details appear.</p><p className="client-auth-note">Submitted mobile: {portalRequest.phone}</p></> : <><p>Enter your details so staff can safely identify the correct existing client record. Your account will not be linked automatically.</p><form className="auth-form" onSubmit={submitPortalRequest}><label>First name<input autoFocus name="first_name" required /></label><label>Last name <span className="optional-label">Optional</span><input name="last_name" /></label><label>Mobile number<input name="phone" required type="tel" placeholder="Your camp phone number" /></label><label>Date of birth <span className="optional-label">Optional</span><input name="date_of_birth" type="date" /></label><label>Blood type <span className="optional-label">Optional</span><select defaultValue="" name="blood_type"><option value="">Select</option>{["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((item) => <option key={item}>{item}</option>)}</select></label><label>Medical notes <span className="optional-label">Optional</span><textarea name="medical_conditions" placeholder="Anything the camp team should know" /></label><label>Emergency contact <span className="optional-label">Optional</span><input name="emergency_contact_name" /></label><label>Emergency phone <span className="optional-label">Optional</span><input name="emergency_contact_phone" type="tel" /></label>{error && <p className="auth-error" role="alert">{error}</p>}{notice && <p className="auth-message" role="status">{notice}</p>}<button className="primary-button auth-submit" disabled={saving} type="submit">{saving ? "Sending…" : "Send for staff approval"}<ArrowRight size={16} /></button></form></>}<button className="secondary-button" onClick={() => void client.auth.signOut()} type="button"><LogOut size={15} />Sign out</button></section></main>;
  if (!participant || !profile) return null;

  return <main className="client-portal"><header className="client-portal-header"><div className="client-brand"><span className="brand-mark"><Activity size={19} /></span><span>stride<span className="brand-light">camp</span></span></div><div className="client-portal-header-actions"><button className="secondary-button" onClick={() => setEditingIntake(true)} type="button"><FileText size={15} />Update medical intake</button><button className="secondary-button" onClick={() => void client.auth.signOut()} type="button"><LogOut size={15} />Sign out</button></div></header><div className="client-portal-content"><div className="client-welcome"><div><p className="eyebrow">YOUR CLIENT PORTAL</p><h1>Hi, {participant.first_name}</h1><p>Here’s your upcoming camp information.</p></div><span className="client-avatar"><UserRound size={22} /></span></div>{error && <p className="camp-alert camp-alert-error" role="alert">{error}</p>}{notice && <p className="camp-alert camp-alert-success" role="status">{notice}</p>}<section className="client-summary-grid"><article className="client-summary-card"><span className="client-summary-icon"><CalendarDays size={18} /></span><div><small>NEXT SESSION</small><strong>{nextSession ? dateLabel(nextSession.starts_at) : "No upcoming session"}</strong><span>{nextSession ? nextSession.title : "Check back for updates"}</span></div></article><article className="client-summary-card"><span className="client-summary-icon"><Clock3 size={18} /></span><div><small>TIME</small><strong>{nextSession ? timeLabel(nextSession.starts_at) : "—"}</strong><span>{nextSession?.location || (nextSession ? campById.get(nextSession.camp_id)?.location : "") || ""}</span></div></article><article className="client-summary-card"><span className="client-summary-icon"><CheckCircle2 size={18} /></span><div><small>PAYMENT STATUS</small><strong>{registrations.some((item) => item.payment_status === "paid") ? "Paid" : "Payment due"}</strong><span>{registrations.length ? `${registrations.length} enrollment${registrations.length === 1 ? "" : "s"}` : "No active enrollment"}</span></div></article></section><div className="client-portal-grid"><section className="client-portal-panel"><div className="client-panel-heading"><div><p className="eyebrow">SCHEDULE</p><h2>Your sessions</h2></div><CalendarDays size={18} /></div>{upcoming.length ? <div className="client-session-list">{upcoming.map((item) => <article className="client-session-row" key={item.id}><div className="client-session-date"><strong>{new Date(item.starts_at).getDate()}</strong><span>{new Intl.DateTimeFormat(undefined, { month: "short" }).format(new Date(item.starts_at))}</span></div><div><strong>{item.title}</strong><span>{dateLabel(item.starts_at)} · {timeLabel(item.starts_at)}–{timeLabel(item.ends_at)}</span><small>{item.location || campById.get(item.camp_id)?.name || "Camp session"}</small></div></article>)}</div> : <p className="client-empty">No upcoming sessions are scheduled for you.</p>}</section><section className="client-portal-panel"><div className="client-panel-heading"><div><p className="eyebrow">PAYMENTS</p><h2>Your payment status</h2></div></div>{payments.length ? <div className="client-payment-list">{payments.slice(0, 6).map((payment) => <div className="client-payment-row" key={payment.id}><div><strong>{campById.get(payment.camp_id)?.name || "Camp payment"}</strong><span>{payment.billing_month}</span></div><div><strong>{money(payment.amount)}</strong><span className={`client-payment-status client-payment-${payment.status}`}>{payment.status}</span></div></div>)}</div> : <p className="client-empty">No monthly payment records are available.</p>}</section></div><section className="client-portal-panel client-profile-panel"><div className="client-panel-heading"><div><p className="eyebrow">YOUR DETAILS</p><h2>Personal and medical information</h2><p>Keep your information current for the camp team.</p></div><UserRound size={18} /></div><form className="client-profile-form" onSubmit={saveProfile}><label>Phone<input defaultValue={profile.phone ?? participant.phone ?? ""} name="phone" type="tel" /></label><label>Date of birth<input defaultValue={profile.date_of_birth ?? ""} name="date_of_birth" type="date" /></label><label>Blood type<select defaultValue={profile.blood_type ?? ""} name="blood_type"><option value="">Select</option>{["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((item) => <option key={item}>{item}</option>)}</select></label><label>Allergies<textarea defaultValue={profile.allergies ?? ""} name="allergies" /></label><label>Medical conditions<textarea defaultValue={profile.medical_conditions ?? ""} name="medical_conditions" /></label><label>Medications<textarea defaultValue={profile.medications ?? ""} name="medications" /></label><label>Emergency contact name<input defaultValue={profile.emergency_contact_name ?? ""} name="emergency_contact_name" /></label><label>Emergency contact phone<input defaultValue={profile.emergency_contact_phone ?? ""} name="emergency_contact_phone" type="tel" /></label><label className="client-profile-wide">Additional medical notes<textarea defaultValue={profile.medical_notes ?? ""} name="medical_notes" /></label><div className="client-profile-actions"><span>{profile.updated_at ? `Last updated ${dateLabel(profile.updated_at)}` : "Only you and the camp team can see these details."}</span><button className="primary-button" disabled={saving} type="submit"><Save size={15} />{saving ? "Saving…" : "Save details"}</button></div></form></section></div></main>;
}
