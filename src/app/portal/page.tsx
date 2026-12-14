"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Activity, ArrowRight, CalendarDays, CheckCircle2, Clock3, LogOut, LockKeyhole, Mail, Save, UserRound } from "lucide-react";
import { useSupabase } from "@/lib/supabase-context";

type Participant = { id: string; first_name: string; last_name: string; email: string | null; phone: string | null };
type Camp = { id: string; name: string; location: string | null; start_date: string; end_date: string };
type Registration = { id: string; camp_id: string; status: string; payment_status: string; amount: number; paid_at: string | null; expires_on: string | null };
type Session = { id: string; camp_id: string; title: string; starts_at: string; ends_at: string; location: string | null; status: string };
type Payment = { id: string; camp_id: string; billing_month: string; due_date: string; amount: number; status: string; paid_at: string | null };
type Profile = { participant_id: string; user_id: string; phone: string | null; date_of_birth: string | null; blood_type: string | null; allergies: string | null; medical_conditions: string | null; medications: string | null; emergency_contact_name: string | null; emergency_contact_phone: string | null; medical_notes: string | null; updated_at?: string | null };
type PortalRequest = { id: string; status: "pending" | "approved" | "rejected"; first_name: string; last_name: string | null; phone: string; created_at: string };

const money = (value: number) => new Intl.NumberFormat(undefined, { style: "currency", currency: process.env.NEXT_PUBLIC_CURRENCY || "MVR" }).format(value);
const dateLabel = (value: string) => new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" }).format(new Date(`${value.slice(0, 10)}T12:00:00`));
const timeLabel = (value: string) => new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(value));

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

export default function ClientPortalPage() {
  const { client, session, loading } = useSupabase();
  const [participant, setParticipant] = useState<Participant | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [camps, setCamps] = useState<Camp[]>([]);
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [portalRequest, setPortalRequest] = useState<PortalRequest | null>(null);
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
    const [personResult, profileResult, registrationResult, paymentResult] = await Promise.all([
      client.from("participants").select("id, first_name, last_name, email, phone").eq("id", participantId).single(),
      client.from("client_portal_profiles").select("participant_id, user_id, phone, date_of_birth, blood_type, allergies, medical_conditions, medications, emergency_contact_name, emergency_contact_phone, medical_notes, updated_at").eq("user_id", session.user.id).single(),
      client.from("camp_registrations").select("id, camp_id, status, payment_status, amount, paid_at, expires_on").eq("participant_id", participantId).order("registered_at", { ascending: false }),
      client.from("monthly_payments").select("id, camp_id, billing_month, due_date, amount, status, paid_at").eq("participant_id", participantId).order("billing_month", { ascending: false }),
    ]);
    const failed = [personResult, profileResult, registrationResult, paymentResult].find((result) => result.error);
    if (failed?.error) { setError(failed.error.message); setBusy(false); return; }
    const nextRegistrations = (registrationResult.data ?? []) as Registration[];
    const campIds = nextRegistrations.map((item) => item.camp_id);
    const [campResult, sessionResult] = await Promise.all([
      campIds.length ? client.from("camps").select("id, name, location, start_date, end_date").in("id", campIds) : Promise.resolve({ data: [], error: null }),
      campIds.length ? client.from("sessions").select("id, camp_id, title, starts_at, ends_at, location, status").in("camp_id", campIds).order("starts_at", { ascending: true }) : Promise.resolve({ data: [], error: null }),
    ]);
    if (campResult.error || sessionResult.error) { setError((campResult.error || sessionResult.error)?.message || "Unable to load your schedule"); setBusy(false); return; }
    setPortalRequest(null); setParticipant(personResult.data as Participant); setProfile(profileResult.data as Profile); setRegistrations(nextRegistrations); setPayments((paymentResult.data ?? []) as Payment[]); setCamps((campResult.data ?? []) as Camp[]); setSessions((sessionResult.data ?? []) as Session[]); setBusy(false);
  }

  // The loader is intentionally triggered only when auth context changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { const timer = window.setTimeout(() => { void loadPortal(); }, 0); return () => window.clearTimeout(timer); }, [client, session]);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!client || !session || !profile) return;
    setSaving(true); setNotice(""); setError("");
    const values = new FormData(event.currentTarget);
    const payload = { phone: String(values.get("phone") || "").trim() || null, date_of_birth: String(values.get("date_of_birth") || "") || null, blood_type: String(values.get("blood_type") || "") || null, allergies: String(values.get("allergies") || "").trim() || null, medical_conditions: String(values.get("medical_conditions") || "").trim() || null, medications: String(values.get("medications") || "").trim() || null, emergency_contact_name: String(values.get("emergency_contact_name") || "").trim() || null, emergency_contact_phone: String(values.get("emergency_contact_phone") || "").trim() || null, medical_notes: String(values.get("medical_notes") || "").trim() || null };
    const result = await client.from("client_portal_profiles").update(payload).eq("user_id", session.user.id);
    setSaving(false); if (result.error) { setError(result.error.message); return; } setProfile({ ...profile, ...payload }); setNotice("Your details were saved.");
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

  if (loading) return <main className="client-auth-screen"><div className="auth-loading"><Activity size={22} />Loading your portal…</div></main>;
  if (!client) return <main className="client-auth-screen"><section className="client-auth-card"><h1>Client portal unavailable</h1><p>Supabase authentication is not configured.</p></section></main>;
  if (!session) return <ClientAuth client={client} />;
  if (busy) return <main className="client-auth-screen"><div className="auth-loading"><Activity size={22} />Loading your details…</div></main>;
  if (error && !participant) return <main className="client-auth-screen"><section className="client-auth-card"><div className="client-brand"><span className="brand-mark"><Activity size={19} /></span><span>stride<span className="brand-light">camp</span></span></div><h1>{portalRequest?.status === "pending" ? "Your profile is awaiting approval" : "Create your client profile"}</h1>{portalRequest?.status === "pending" ? <><p>Your request was submitted for review. Staff will confirm the correct client record before your schedule and payment details appear.</p><p className="client-auth-note">Submitted mobile: {portalRequest.phone}</p></> : <><p>Enter your details so staff can safely identify the correct existing client record. Your account will not be linked automatically.</p><form className="auth-form" onSubmit={submitPortalRequest}><label>First name<input autoFocus name="first_name" required /></label><label>Last name <span className="optional-label">Optional</span><input name="last_name" /></label><label>Mobile number<input name="phone" required type="tel" placeholder="Your camp phone number" /></label><label>Date of birth <span className="optional-label">Optional</span><input name="date_of_birth" type="date" /></label><label>Blood type <span className="optional-label">Optional</span><select defaultValue="" name="blood_type"><option value="">Select</option>{["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((item) => <option key={item}>{item}</option>)}</select></label><label>Medical notes <span className="optional-label">Optional</span><textarea name="medical_conditions" placeholder="Anything the camp team should know" /></label><label>Emergency contact <span className="optional-label">Optional</span><input name="emergency_contact_name" /></label><label>Emergency phone <span className="optional-label">Optional</span><input name="emergency_contact_phone" type="tel" /></label>{error && <p className="auth-error" role="alert">{error}</p>}{notice && <p className="auth-message" role="status">{notice}</p>}<button className="primary-button auth-submit" disabled={saving} type="submit">{saving ? "Sending…" : "Send for staff approval"}<ArrowRight size={16} /></button></form></>}<button className="secondary-button" onClick={() => void client.auth.signOut()} type="button"><LogOut size={15} />Sign out</button></section></main>;
  if (!participant || !profile) return null;

  return <main className="client-portal"><header className="client-portal-header"><div className="client-brand"><span className="brand-mark"><Activity size={19} /></span><span>stride<span className="brand-light">camp</span></span></div><button className="secondary-button" onClick={() => void client.auth.signOut()} type="button"><LogOut size={15} />Sign out</button></header><div className="client-portal-content"><div className="client-welcome"><div><p className="eyebrow">YOUR CLIENT PORTAL</p><h1>Hi, {participant.first_name}</h1><p>Here’s your upcoming camp information.</p></div><span className="client-avatar"><UserRound size={22} /></span></div>{error && <p className="camp-alert camp-alert-error" role="alert">{error}</p>}{notice && <p className="camp-alert camp-alert-success" role="status">{notice}</p>}<section className="client-summary-grid"><article className="client-summary-card"><span className="client-summary-icon"><CalendarDays size={18} /></span><div><small>NEXT SESSION</small><strong>{nextSession ? dateLabel(nextSession.starts_at) : "No upcoming session"}</strong><span>{nextSession ? nextSession.title : "Check back for updates"}</span></div></article><article className="client-summary-card"><span className="client-summary-icon"><Clock3 size={18} /></span><div><small>TIME</small><strong>{nextSession ? timeLabel(nextSession.starts_at) : "—"}</strong><span>{nextSession?.location || (nextSession ? campById.get(nextSession.camp_id)?.location : "") || ""}</span></div></article><article className="client-summary-card"><span className="client-summary-icon"><CheckCircle2 size={18} /></span><div><small>PAYMENT STATUS</small><strong>{registrations.some((item) => item.payment_status === "paid") ? "Paid" : "Payment due"}</strong><span>{registrations.length ? `${registrations.length} enrollment${registrations.length === 1 ? "" : "s"}` : "No active enrollment"}</span></div></article></section><div className="client-portal-grid"><section className="client-portal-panel"><div className="client-panel-heading"><div><p className="eyebrow">SCHEDULE</p><h2>Your sessions</h2></div><CalendarDays size={18} /></div>{upcoming.length ? <div className="client-session-list">{upcoming.map((item) => <article className="client-session-row" key={item.id}><div className="client-session-date"><strong>{new Date(item.starts_at).getDate()}</strong><span>{new Intl.DateTimeFormat(undefined, { month: "short" }).format(new Date(item.starts_at))}</span></div><div><strong>{item.title}</strong><span>{dateLabel(item.starts_at)} · {timeLabel(item.starts_at)}–{timeLabel(item.ends_at)}</span><small>{item.location || campById.get(item.camp_id)?.name || "Camp session"}</small></div></article>)}</div> : <p className="client-empty">No upcoming sessions are scheduled for you.</p>}</section><section className="client-portal-panel"><div className="client-panel-heading"><div><p className="eyebrow">PAYMENTS</p><h2>Your payment status</h2></div></div>{payments.length ? <div className="client-payment-list">{payments.slice(0, 6).map((payment) => <div className="client-payment-row" key={payment.id}><div><strong>{campById.get(payment.camp_id)?.name || "Camp payment"}</strong><span>{payment.billing_month}</span></div><div><strong>{money(payment.amount)}</strong><span className={`client-payment-status client-payment-${payment.status}`}>{payment.status}</span></div></div>)}</div> : <p className="client-empty">No monthly payment records are available.</p>}</section></div><section className="client-portal-panel client-profile-panel"><div className="client-panel-heading"><div><p className="eyebrow">YOUR DETAILS</p><h2>Personal and medical information</h2><p>Keep your information current for the camp team.</p></div><UserRound size={18} /></div><form className="client-profile-form" onSubmit={saveProfile}><label>Phone<input defaultValue={profile.phone ?? participant.phone ?? ""} name="phone" type="tel" /></label><label>Date of birth<input defaultValue={profile.date_of_birth ?? ""} name="date_of_birth" type="date" /></label><label>Blood type<select defaultValue={profile.blood_type ?? ""} name="blood_type"><option value="">Select</option>{["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((item) => <option key={item}>{item}</option>)}</select></label><label>Allergies<textarea defaultValue={profile.allergies ?? ""} name="allergies" /></label><label>Medical conditions<textarea defaultValue={profile.medical_conditions ?? ""} name="medical_conditions" /></label><label>Medications<textarea defaultValue={profile.medications ?? ""} name="medications" /></label><label>Emergency contact name<input defaultValue={profile.emergency_contact_name ?? ""} name="emergency_contact_name" /></label><label>Emergency contact phone<input defaultValue={profile.emergency_contact_phone ?? ""} name="emergency_contact_phone" type="tel" /></label><label className="client-profile-wide">Additional medical notes<textarea defaultValue={profile.medical_notes ?? ""} name="medical_notes" /></label><div className="client-profile-actions"><span>{profile.updated_at ? `Last updated ${dateLabel(profile.updated_at)}` : "Only you and the camp team can see these details."}</span><button className="primary-button" disabled={saving} type="submit"><Save size={15} />{saving ? "Saving…" : "Save details"}</button></div></form></section></div></main>;
}
