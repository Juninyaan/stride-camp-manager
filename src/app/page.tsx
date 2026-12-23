"use client";

import { Suspense, useEffect, useState, type FormEvent, type MouseEvent as ReactMouseEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useSupabase } from "@/lib/supabase-context";
import { AppShell } from "@/components/app-shell";
import { ModuleHeading } from "@/components/module-heading";
import { TelegramTestButton } from "@/components/telegram-test-button";
import { notifyTelegram } from "@/lib/telegram-notifications";
import {
  Activity,
  ArrowRight,
  CalendarDays,
  Check,
  CreditCard,
  Clock3,
  Dumbbell,
  Plus,
  ShieldCheck,
  UserRound,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import {
  addDays,
  avatarFor,
  campColors,
  createRegistration,
  emptyHealth,
  formatDate,
  formatMoney,
  formatTime,
  fullName,
  initialsOf,
  isAssignedToCampOnDate,
  loadCampData,
  localDate,
  seedData,
  sortCamps,
  sortSessions,
  startOfWeek,
  toIso,
  withExpiry,
  type AttendanceRecord,
  type AttendanceStatus,
  type Camp,
  type CampColor,
  type CampSession,
  type CampTransfer,
  type MonthlyPayment,
  type Participant,
  type Registration,
  type Trainer,
} from "@/lib/camp-model";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

type Modal =
  | { type: "camp" }
  | { type: "participant" }
  | { type: "session" }
  | { type: "attendance"; sessionId: string }
  | null;

const sessionColors: Record<CampColor, string> = { mint: "session-mint", peach: "session-peach", lavender: "session-lavender" };
const attendanceOptions: { value: AttendanceStatus; label: string }[] = [
  { value: "present", label: "Present" },
  { value: "absent", label: "Absent" },
  { value: "excused", label: "Excused" },
];

const analyticsPalette = ["#d9ad35", "#7fd0a4", "#e98c82", "#9d8be8", "#6bb7d6", "#d68ab8"];
const monthLabel = (month: string) => new Date(`${month}-01T12:00:00`).toLocaleDateString(undefined, { month: "short", year: "2-digit" });

function DashboardAnalytics({ camps, registrations, monthlyPayments, sessions, attendance }: { camps: Camp[]; registrations: Registration[]; monthlyPayments: MonthlyPayment[]; sessions: CampSession[]; attendance: AttendanceRecord[] }) {
  const campNames = new Map(camps.map((camp) => [camp.id, camp.name]));
  const monthKeys = new Set<string>();
  registrations.forEach((item) => item.registeredAt && monthKeys.add(item.registeredAt.slice(0, 7)));
  monthlyPayments.forEach((item) => item.billingMonth && monthKeys.add(item.billingMonth.slice(0, 7)));
  const currentMonth = localDate().slice(0, 7);
  monthKeys.add(currentMonth);
  const months = Array.from(monthKeys).sort().slice(-12);
  const campIds = camps.filter((camp) => !camp.archivedAt).map((camp) => camp.id);
  const clientGrowth = months.map((month) => {
    const row: Record<string, string | number> = { month: monthLabel(month), newClients: 0, totalClients: 0 };
    const eligible = registrations.filter((item) => item.status !== "withdrawn" && item.registeredAt.slice(0, 7) <= month);
    row.newClients = new Set(registrations.filter((item) => item.status !== "withdrawn" && item.registeredAt.slice(0, 7) === month).map((item) => item.participantId)).size;
    row.totalClients = new Set(eligible.map((item) => item.participantId)).size;
    campIds.forEach((campId) => {
      row[`camp_${campId}`] = new Set(registrations.filter((item) => item.campId === campId && item.status !== "withdrawn" && item.registeredAt.slice(0, 7) === month).map((item) => item.participantId)).size;
    });
    return row;
  });
  const revenueByMonth = months.map((month) => {
    const row: Record<string, string | number> = { month: monthLabel(month), revenue: 0 };
    const paidRegistrations = registrations.filter((item) => item.paymentStatus === "paid" && item.paidOn?.slice(0, 7) === month);
    const paidMonthly = monthlyPayments.filter((item) => item.status === "paid" && item.paidAt?.slice(0, 7) === month);
    row.revenue = paidRegistrations.reduce((sum, item) => sum + item.amount, 0) + paidMonthly.reduce((sum, item) => sum + item.amount, 0);
    campIds.forEach((campId) => {
      row[`camp_${campId}`] = paidRegistrations.filter((item) => item.campId === campId).reduce((sum, item) => sum + item.amount, 0) + paidMonthly.filter((item) => item.campId === campId).reduce((sum, item) => sum + item.amount, 0);
    });
    return row;
  });
  const classAttendance = Array.from(new Set(sessions.map((session) => session.title))).map((title) => {
    const sessionIds = new Set(sessions.filter((session) => session.title === title).map((session) => session.id));
    const records = attendance.filter((item) => sessionIds.has(item.sessionId));
    const present = records.filter((item) => item.status === "present").length;
    return { title, sessions: sessionIds.size, present, rate: records.length ? Math.round((present / records.length) * 100) : 0 };
  }).sort((a, b) => b.rate - a.rate);
  const campLines = campIds.slice(0, 6);

  return <section className="dashboard-analytics" aria-label="Workspace analytics">
    <div className="section-title-row"><div><p className="module-eyebrow">INSIGHTS</p><h2>Growth, revenue & attendance</h2><p>Track how each camp is growing and where participation is strongest.</p></div></div>
    <div className="dashboard-analytics-grid">
      <article className="panel analytics-card analytics-card-wide"><div className="panel-heading"><div><h2>Client growth</h2><p>New registrations and total clients over the last 12 months.</p></div><Users size={18} /></div><div className="analytics-chart"><ResponsiveContainer width="100%" height={270}><LineChart data={clientGrowth} margin={{ top: 8, right: 12, left: -18, bottom: 4 }}><CartesianGrid stroke="#303033" strokeDasharray="3 3" /><XAxis dataKey="month" stroke="#89847a" tick={{ fontSize: 11 }} /><YAxis stroke="#89847a" allowDecimals={false} tick={{ fontSize: 11 }} /><Tooltip contentStyle={{ background: "#1b1b1b", border: "1px solid #51441f", borderRadius: 8, color: "#f4efe2" }} /><Legend /><Line type="monotone" dataKey="newClients" name="New clients" stroke="#7fd0a4" strokeWidth={2} dot={false} /><Line type="monotone" dataKey="totalClients" name="Total clients" stroke="#d9ad35" strokeWidth={2.5} dot={false} /></LineChart></ResponsiveContainer></div></article>
      <article className="panel analytics-card"><div className="panel-heading"><div><h2>Monthly revenue</h2><p>Collected registration and monthly payment revenue.</p></div><CreditCard size={18} /></div><div className="analytics-chart"><ResponsiveContainer width="100%" height={270}><BarChart data={revenueByMonth} margin={{ top: 8, right: 12, left: -8, bottom: 4 }}><CartesianGrid stroke="#303033" strokeDasharray="3 3" /><XAxis dataKey="month" stroke="#89847a" tick={{ fontSize: 11 }} /><YAxis stroke="#89847a" tick={{ fontSize: 11 }} /><Tooltip formatter={(value) => formatMoney(Number(value))} contentStyle={{ background: "#1b1b1b", border: "1px solid #51441f", borderRadius: 8, color: "#f4efe2" }} /><Bar dataKey="revenue" name="Revenue" fill="#d9ad35" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer></div></article>
      <article className="panel analytics-card analytics-card-wide"><div className="panel-heading"><div><h2>Growth by camp</h2><p>New clients added to each active camp by month.</p></div><CalendarDays size={18} /></div><div className="analytics-chart"><ResponsiveContainer width="100%" height={270}><LineChart data={clientGrowth} margin={{ top: 8, right: 12, left: -18, bottom: 4 }}><CartesianGrid stroke="#303033" strokeDasharray="3 3" /><XAxis dataKey="month" stroke="#89847a" tick={{ fontSize: 11 }} /><YAxis stroke="#89847a" allowDecimals={false} tick={{ fontSize: 11 }} /><Tooltip contentStyle={{ background: "#1b1b1b", border: "1px solid #51441f", borderRadius: 8, color: "#f4efe2" }} /><Legend />{campLines.map((campId, index) => <Line key={campId} type="monotone" dataKey={`camp_${campId}`} name={campNames.get(campId) || "Camp"} stroke={analyticsPalette[index % analyticsPalette.length]} strokeWidth={2} dot={false} />)}</LineChart></ResponsiveContainer></div></article>
      <article className="panel analytics-card"><div className="panel-heading"><div><h2>Attendance by class</h2><p>Present rate across each session class.</p></div><Activity size={18} /></div>{classAttendance.length ? <div className="analytics-class-list">{classAttendance.slice(0, 8).map((item) => <div className="analytics-class-row" key={item.title}><div><strong>{item.title}</strong><span>{item.sessions} {item.sessions === 1 ? "session" : "sessions"} · {item.present} present records</span></div><strong>{item.rate}%</strong><div className="analytics-progress"><span style={{ width: `${item.rate}%` }} /></div></div>)}</div> : <div className="empty-state">Attendance by class will appear after sessions are marked.</div>}</article>
    </div>
  </section>;
}

function PublicLandingPage() {
  return <main className="public-site">
    <header className="public-header">
      <Link className="public-brand" href="/" aria-label="Stride Camp home"><span className="brand-mark"><Activity size={19} /></span><span>stride<span>camp</span></span></Link>
      <nav className="public-nav" aria-label="Public navigation"><a href="#program">What we offer</a><a href="#process">How it works</a><a href="#safety">Safety first</a></nav>
      <div className="public-header-actions"><Link className="public-signin" href="/portal">Client sign in</Link><Link className="public-button public-button-dark" href="/staff">Staff sign in</Link></div>
    </header>
    <section className="public-hero" aria-labelledby="public-hero-title">
      <div className="public-hero-copy"><p className="public-eyebrow"><span className="public-eyebrow-dot" />STRIDE ATHLETICS</p><h1 id="public-hero-title">Stronger starts with <span>showing up.</span></h1><p className="public-hero-lede">Train outdoors. Build momentum. Create the body, energy, and habits that make your next level feel possible.</p><div className="public-hero-actions"><Link className="public-button public-button-gold" href="/portal">Start your transformation</Link><a className="public-button public-button-quiet" href="#program">See the Stride method</a></div><p className="public-hero-note">Your goal is personal. Your progress is built together.</p></div>
      <div className="public-hero-visual" role="img" aria-label="Stride athletes training outdoors at sunrise"><div className="public-hero-photo" /><div className="public-hero-photo-shade" /><div className="public-hero-photo-badge"><span>01</span><div><strong>SHOW UP</strong><small>then keep going</small></div></div><div className="public-float-card public-float-top"><span className="public-float-icon"><Check size={14} /></span><span><strong>Momentum built</strong><small>One session at a time</small></span></div><div className="public-float-card public-float-bottom"><span className="public-float-icon public-float-icon-gold"><Dumbbell size={14} /></span><span><strong>Train with purpose</strong><small>Feel the difference</small></span></div></div>
    </section>
    <section className="public-trust-strip" aria-label="Stride principles"><span>Structured camps</span><span>Human coaching</span><span>Progress you can see</span><span>Safety-led participation</span></section>
    <section className="public-transformation" aria-labelledby="transformation-title"><div className="public-transformation-stamp"><span>THE</span><strong>STRIDE</strong><span>METHOD</span></div><div><p className="public-eyebrow">BUILT FOR REAL CHANGE</p><h2 id="transformation-title">A stronger body is built <span>one choice at a time.</span></h2><p>Weight loss, better fitness, and a body you feel proud of do not come from a perfect week. They come from a plan you can return to, coaching that keeps you accountable, and a community that notices when you show up.</p></div><div className="public-transformation-rhythm"><span><b>MOVE</b><small>Train with intent</small></span><span><b>FUEL</b><small>Support your goal</small></span><span><b>REPEAT</b><small>Let progress compound</small></span></div></section>
    <section className="public-section public-offer" id="program"><div className="public-section-heading"><p className="public-eyebrow">THE STRIDE METHOD</p><h2>Everything you need to make progress feel <span>possible.</span></h2><p>From the first registration to the final session, Stride keeps the experience clear for clients and manageable for the team behind every camp.</p></div><div className="public-offer-grid"><article className="public-offer-card public-offer-card-featured"><span className="public-card-number">01</span><CalendarDays size={23} /><h3>Focused camp programs</h3><p>Turn a goal into a schedule with organized camps, sessions, locations, and capacity all in one place.</p><Link href="/portal">Find your next camp</Link></article><article className="public-offer-card"><span className="public-card-number">02</span><Users size={23} /><h3>Accountability that travels</h3><p>Clients know what is next. Staff know who is showing up. Everyone works from the same clear record.</p></article><article className="public-offer-card"><span className="public-card-number">03</span><CreditCard size={23} /><h3>Less admin, more coaching</h3><p>Keep registrations, payments, attendance, and progress connected so the team can focus on the people.</p></article></div></section>
    <section className="public-section public-process" id="process"><div className="public-process-intro"><p className="public-eyebrow">A SIMPLE START</p><h2>One place from “I’m interested” to “I’m in.”</h2><p>Stride gives each person the right next step without making them learn the whole system first.</p></div><div className="public-steps"><article><span>01</span><div><h3>Choose your path</h3><p>Join as a client or apply to support Stride as staff.</p></div></article><article><span>02</span><div><h3>Complete your profile</h3><p>Share the details needed to plan a safe, useful camp experience.</p></div></article><article><span>03</span><div><h3>Get approved</h3><p>Stride reviews your application and opens the correct portal for you.</p></div></article></div></section>
    <section className="public-section public-role-section"><div className="public-role-card public-role-client"><div><p className="public-eyebrow">FOR CLIENTS</p><h2>Your camp, your progress, your portal.</h2><p>View your schedule, keep your medical information current, check your attendance, and stay connected to your Stride journey.</p></div><Link className="public-button public-button-gold" href="/portal">Join as a client</Link></div><div className="public-role-card public-role-staff"><div><p className="public-eyebrow">FOR STAFF</p><h2>Run the camp behind the scenes.</h2><p>Manage camps, clients, sessions, payments, attendance, and reviews from one focused workspace.</p></div><Link className="public-button public-button-light" href="/staff">Apply for staff access</Link></div></section>
    <section className="public-safety" id="safety"><div className="public-safety-icon"><ShieldCheck size={25} /></div><div><p className="public-eyebrow">SAFETY FIRST</p><h2>Good training starts with good information.</h2><p>Stride gives clients a clear medical-intake process and gives authorized staff the context they need to prepare responsibly. Access stays role-based and personal.</p></div><Link className="public-text-link public-text-link-light" href="/portal">See the client portal</Link></section>
    <footer className="public-footer"><Link className="public-brand" href="/"><span className="brand-mark"><Activity size={17} /></span><span>stride<span>camp</span></span></Link><span>Structured training. Stronger habits.</span><div><Link href="/portal">Client sign in</Link><Link href="/staff">Staff sign in</Link></div></footer>
  </main>;
}

function HomeWorkspace() {
  const { client, session } = useSupabase();
  const searchParams = useSearchParams();
  const liveClient = client && session ? client : null;

  const [camps, setCamps] = useState<Camp[]>(() => (client ? [] : seedData().camps));
  const [participants, setParticipants] = useState<Participant[]>(() => (client ? [] : seedData().participants));
  const [registrations, setRegistrations] = useState<Registration[]>(() => (client ? [] : seedData().registrations));
  const [monthlyPayments, setMonthlyPayments] = useState<MonthlyPayment[]>(() => (client ? [] : seedData().monthlyPayments));
  const [transfers, setTransfers] = useState<CampTransfer[]>(() => (client ? [] : seedData().transfers));
  const [sessions, setSessions] = useState<CampSession[]>(() => (client ? [] : seedData().sessions));
  const [trainers, setTrainers] = useState<Trainer[]>(() => (client ? [] : seedData().trainers));
  const [attendance, setAttendance] = useState<AttendanceRecord[]>(() => (client ? [] : seedData().attendance));

  const [dataLoading, setDataLoading] = useState(Boolean(client));
  const [saving, setSaving] = useState(false);
  const [pageError, setPageError] = useState("");
  const [formError, setFormError] = useState("");
  const [localModal, setModal] = useState<Modal>(null);
  const [attendanceDraft, setAttendanceDraft] = useState<Record<string, AttendanceStatus>>({});

  const action = searchParams.get("new");
  const editCampId = searchParams.get("editCamp");
  const editingCamp = camps.find((camp) => camp.id === editCampId) ?? null;
  const requestedModal: Modal = editingCamp
    ? { type: "camp" }
    : action === "camp"
      ? { type: "camp" }
      : action === "athlete"
        ? { type: "participant" }
        : action === "session"
          ? { type: "session" }
          : null;
  const hasRequestedModal = Boolean(requestedModal);
  const modal = requestedModal ?? localModal;
  const modalOpen = Boolean(modal);

  useEffect(() => {
    if (!client || !session) return;

    let current = true;
    loadCampData(client)
      .then((data) => {
        if (!current) return;
        setPageError("");
        setCamps(data.camps);
        setParticipants(data.participants);
        setRegistrations(data.registrations);
        setMonthlyPayments(data.monthlyPayments);
        setTransfers(data.transfers);
        setSessions(data.sessions);
        setTrainers(data.trainers);
        setAttendance(data.attendance);
        setDataLoading(false);
      })
      .catch((error: unknown) => {
        if (!current) return;
        setPageError(`Could not load your data: ${error instanceof Error ? error.message : "Unknown error"}`);
        setDataLoading(false);
      });

    return () => { current = false; };
  }, [client, session]);

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (hasRequestedModal) window.history.replaceState(null, "", "/");
        setModal(null);
        setFormError("");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [modalOpen, hasRequestedModal]);

  function closeModal() {
    if (requestedModal) window.history.replaceState(null, "", "/");
    setModal(null);
    setFormError("");
  }

  function openModal(next: NonNullable<Modal>) {
    setFormError("");
    setModal(next);
  }

  function backdropClose(event: ReactMouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) closeModal();
  }

  const today = localDate();
  const weekStart = startOfWeek(today);
  const weekEnd = addDays(weekStart, 6);

  const regs = registrations.map((registration) => withExpiry(registration, today));

  const registeredByCamp = new Map<string, number>();
  const waitlistedByCamp = new Map<string, number>();
  regs.forEach((registration) => {
    const target = registration.status === "registered" ? registeredByCamp : registration.status === "waitlisted" ? waitlistedByCamp : null;
    target?.set(registration.campId, (target.get(registration.campId) ?? 0) + 1);
  });

  const visibleCamps = camps.filter((camp) => !camp.archivedAt);
  const activeParticipants = participants.filter((participant) => !participant.archivedAt);
  const campViews = visibleCamps.map((camp, index) => {
    const enrolled = registeredByCamp.get(camp.id) ?? 0;
    const waitlisted = waitlistedByCamp.get(camp.id) ?? 0;
    const status = camp.endDate < today ? "Completed" : enrolled >= camp.capacity ? "Full" : enrolled / camp.capacity >= 0.85 ? "Almost full" : "Open";
    return { ...camp, enrolled, waitlisted, status, color: campColors[index % campColors.length] };
  });
  const campById = new Map(campViews.map((camp) => [camp.id, camp]));
  const openCamps = campViews.filter((camp) => camp.status !== "Completed");

  const activeCampCount = visibleCamps.filter((camp) => camp.endDate >= today).length;
  const activeAthletes = new Set(regs.filter((item) =>
    item.status === "registered" && item.membershipStatus === "active" && activeParticipants.some((participant) => participant.id === item.participantId),
  ).map((item) => item.participantId)).size;
  const activeTrainerCount = trainers.filter((trainer) => trainer.active).length;
  const awaitingPayment = regs.filter((item) => item.status === "registered" && item.paymentStatus !== "paid").length;
  const waitlistedCount = regs.filter((item) => item.status === "waitlisted").length;

  const heldSessions = sessions.filter((item) => item.status !== "cancelled");
  const sortedSessions = sortSessions(heldSessions);
  const upcomingSessions = sortedSessions.filter((item) => item.date >= today && item.status !== "completed");
  const dashboardSessions = upcomingSessions.slice(0, 5);
  const sessionsThisWeek = heldSessions.filter((item) => item.date >= weekStart && item.date <= weekEnd).length;
  const sessionsToday = heldSessions.filter((item) => item.date === today).length;

  const presentTotal = attendance.filter((item) => item.status === "present").length;
  const overallRate = attendance.length ? Math.round((presentTotal / attendance.length) * 100) : null;

  const attendanceSession = modal?.type === "attendance" ? sessions.find((item) => item.id === modal.sessionId) : undefined;
  const attendanceRoster = attendanceSession
    ? participants
        .filter((participant) => attendance.some((item) => item.sessionId === attendanceSession.id && item.participantId === participant.id) ||
          (!participant.archivedAt && isAssignedToCampOnDate(
            participant.id, attendanceSession.campId, attendanceSession.date, regs, transfers,
          )))
        .sort((a, b) => a.lastName.localeCompare(b.lastName))
    : [];

  async function saveCamp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const values = {
      name: String(form.get("name")).trim(),
      location: String(form.get("location")).trim(),
      startDate: String(form.get("startDate")),
      endDate: String(form.get("endDate")),
      ageGroup: String(form.get("ageGroup")).trim(),
      capacity: Number(form.get("capacity")),
      price: Number(form.get("price") || 0),
      regularDays: form.getAll("regularDays").map(Number),
      regularStartTime: String(form.get("regularStartTime") ?? ""),
      regularEndTime: String(form.get("regularEndTime") ?? ""),
    };

    if (values.endDate < values.startDate) {
      setFormError("The camp end date must be on or after its start date.");
      return;
    }
    if (!Number.isInteger(values.capacity) || values.capacity < 1 || values.capacity > 40) {
      setFormError("Camp capacity must be between 1 and 40 participants.");
      return;
    }
    if (Boolean(values.regularStartTime) !== Boolean(values.regularEndTime) ||
      (values.regularStartTime && values.regularEndTime <= values.regularStartTime)) {
      setFormError("Enter both regular session times, with the end time after the start time.");
      return;
    }
    const stranded = editingCamp
      ? sessions.filter((item) => item.campId === editingCamp.id && (item.date < values.startDate || item.date > values.endDate)).length
      : 0;
    if (stranded > 0) {
      setFormError(`${stranded} ${stranded === 1 ? "session falls" : "sessions fall"} outside these dates. Move or delete ${stranded === 1 ? "it" : "them"} on the camp page first.`);
      return;
    }

    setSaving(true);
    setFormError("");
    let id = editingCamp?.id ?? crypto.randomUUID();
    if (liveClient) {
      const row = {
        name: values.name, location: values.location, start_date: values.startDate, end_date: values.endDate,
        age_group: values.ageGroup, capacity: values.capacity, price: values.price,
        regular_days: values.regularDays, regular_start_time: values.regularStartTime || null,
        regular_end_time: values.regularEndTime || null,
      };
      const result = editingCamp
        ? await liveClient.from("camps").update(row).eq("id", editingCamp.id).select("id").single()
        : await liveClient.from("camps").insert(row).select("id").single();
      if (result.error) {
        setFormError(`Could not save camp: ${result.error.message}`);
        setSaving(false);
        return;
      }
      id = result.data.id;
    }

    setCamps((current) => sortCamps([...current.filter((camp) => camp.id !== id), {
      ...(editingCamp ?? { archivedAt: "", regularDays: [], regularStartTime: "", regularEndTime: "" }),
      id, ...values,
    }]));
    setSaving(false);
    closeModal();
  }

  async function saveParticipant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const values = {
      firstName: String(form.get("firstName")).trim(),
      lastName: String(form.get("lastName")).trim(),
      email: String(form.get("email")).trim(),
      phone: String(form.get("phone")).trim(),
      guardianName: String(form.get("guardianName")).trim(),
      guardianEmail: String(form.get("guardianEmail")).trim(),
    };
    if (!values.firstName) {
      setFormError("A first name is required.");
      return;
    }
    const targetCamp = campViews.find((camp) => camp.id === String(form.get("campId") ?? ""));

    setSaving(true);
    setFormError("");
    let id = crypto.randomUUID();
    if (liveClient) {
      const inserted = await liveClient.from("participants").insert({
        first_name: values.firstName, last_name: values.lastName, email: values.email || null, phone: values.phone || null,
        guardian_name: values.guardianName || null, guardian_email: values.guardianEmail || null,
      }).select("id").single();
      if (inserted.error) {
        setFormError(`Could not add athlete: ${inserted.error.message}`);
        setSaving(false);
        return;
      }
      id = inserted.data.id;
    }

    setParticipants((current) => [{ id, ...values, ...emptyHealth, monthlyFeeOverride: null, monthlyFeeReason: "", archivedAt: "" }, ...current]);
    if (targetCamp) {
      const result = await createRegistration(liveClient, targetCamp, targetCamp.enrolled, id, true);
      if (result.registration) {
        setRegistrations((current) => [...current, result.registration!]);
        void notifyTelegram(session, "registration_created", { clientName: `${values.firstName} ${values.lastName}`.trim(), campName: targetCamp.name, status: result.registration.status });
      }
      else setPageError(`The athlete was added, but camp registration failed: ${result.error}`);
    }
    setSaving(false);
    closeModal();
  }

  async function saveSession(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const values = {
      campId: String(form.get("campId")),
      title: String(form.get("title")).trim(),
      date: String(form.get("date")),
      startTime: String(form.get("startTime")),
      endTime: String(form.get("endTime")),
    };
    const camp = camps.find((item) => item.id === values.campId);

    if (!camp) {
      setFormError("Choose a camp for this session.");
      return;
    }
    if (values.date < camp.startDate || values.date > camp.endDate) {
      setFormError(`The session date must fall within the camp dates (${formatDate(camp.startDate)} – ${formatDate(camp.endDate)}).`);
      return;
    }
    if (values.endTime <= values.startTime) {
      setFormError("The end time must be after the start time.");
      return;
    }

    setSaving(true);
    setFormError("");
    let id = crypto.randomUUID();
    if (liveClient) {
      const inserted = await liveClient.from("sessions").insert({
        camp_id: values.campId, title: values.title,
        starts_at: toIso(values.date, values.startTime), ends_at: toIso(values.date, values.endTime),
      }).select("id").single();
      if (inserted.error) {
        setFormError(`Could not add session: ${inserted.error.message}`);
        setSaving(false);
        return;
      }
      id = inserted.data.id;
    }

    setSessions((current) => [...current, { id, ...values, status: "scheduled", cancelReason: "" }]);
    setSaving(false);
    closeModal();
  }

  async function cancelSession(target: CampSession) {
    if (!window.confirm(`Cancel the session “${target.title}”? Attendance history will be retained.`)) return;
    setFormError("");
    if (liveClient) {
      const { error } = await liveClient.from("sessions").update({
        status: "cancelled",
        cancel_reason: "Cancelled from dashboard",
      }).eq("id", target.id);
      if (error) {
        setFormError(`Could not cancel session: ${error.message}`);
        return;
      }
    }
    setSessions((current) => current.map((item) => item.id === target.id
      ? { ...item, status: "cancelled", cancelReason: "Cancelled from dashboard" }
      : item));
    closeModal();
  }

  function openAttendance(sessionId: string) {
    const draft: Record<string, AttendanceStatus> = {};
    attendance.filter((item) => item.sessionId === sessionId).forEach((item) => { draft[item.participantId] = item.status; });
    setAttendanceDraft(draft);
    openModal({ type: "attendance", sessionId });
  }

  function setDraftStatus(participantId: string, status: AttendanceStatus) {
    setAttendanceDraft((current) => {
      const next = { ...current };
      if (next[participantId] === status) delete next[participantId];
      else next[participantId] = status;
      return next;
    });
  }

  async function saveAttendance() {
    if (!attendanceSession) return;
    const sessionId = attendanceSession.id;
    if (attendanceSession.status === "cancelled") {
      setFormError("Attendance cannot be finalized for a cancelled session.");
      return;
    }
    const entries = Object.entries(attendanceDraft) as [string, AttendanceStatus][];
    const markedIds = entries.map(([participantId]) => participantId);
    const clearedIds = attendance
      .filter((item) => item.sessionId === sessionId && !markedIds.includes(item.participantId))
      .map((item) => item.participantId);

    setSaving(true);
    setFormError("");
    if (liveClient) {
      if (entries.length) {
        const { error } = await liveClient.from("attendance").upsert(
          entries.map(([participantId, status]) => ({ session_id: sessionId, participant_id: participantId, status })),
          { onConflict: "session_id,participant_id" },
        );
        if (error) {
          setFormError(`Could not save attendance: ${error.message}`);
          setSaving(false);
          return;
        }
      }
      if (clearedIds.length) {
        const { error } = await liveClient.from("attendance").delete().eq("session_id", sessionId).in("participant_id", clearedIds);
        if (error) {
          setFormError(`Could not save attendance: ${error.message}`);
          setSaving(false);
          return;
        }
      }
    }

    setAttendance((current) => [
      ...current.filter((item) => item.sessionId !== sessionId),
      ...entries.map(([participantId, status]) => ({ sessionId, participantId, status })),
    ]);
    void notifyTelegram(session, "attendance_saved", {
      sessionTitle: attendanceSession.title,
      sessionDate: attendanceSession.date,
      present: entries.filter(([, status]) => status === "present").length,
      absent: entries.filter(([, status]) => status === "absent").length,
      excused: entries.filter(([, status]) => status === "excused").length,
      presentNames: entries.filter(([, status]) => status === "present").map(([id]) => { const person = participants.find((item) => item.id === id); return person ? fullName(person) : "Client"; }),
      absentNames: entries.filter(([, status]) => status === "absent").map(([id]) => { const person = participants.find((item) => item.id === id); return person ? fullName(person) : "Client"; }),
      excusedNames: entries.filter(([, status]) => status === "excused").map(([id]) => { const person = participants.find((item) => item.id === id); return person ? fullName(person) : "Client"; }),
      unmarkedNames: attendanceRoster.filter((person) => !attendanceDraft[person.id]).map((person) => fullName(person)),
    });
    setSaving(false);
    closeModal();
  }

  return (
    <AppShell active="dashboard" breadcrumb="Dashboard" campCount={visibleCamps.length} athleteCount={activeParticipants.length}>
      <div className="dashboard-content overview-page">
        <ModuleHeading
          eyebrow="WORKSPACE"
          title="Dashboard"
          description="A clear view of your camps, sessions, athletes, and the work that needs attention."
          actions={<><TelegramTestButton /><Link className="secondary-button" href="/schedule/monthly">Open calendar <ArrowRight size={15} /></Link></>}
        />

        {pageError && <p className="camp-alert" role="alert">{pageError}</p>}
        {dataLoading && <p className="camp-alert camp-alert-info" role="status">Loading your workspace…</p>}

        <section className="stats-grid overview-stats" aria-label="Workspace snapshot">
          <article className="stat-card">
            <div className="stat-top"><span>Active camps</span><span className="stat-icon stat-icon-mint"><CalendarDays size={17} /></span></div>
            <div className="stat-value">{activeCampCount}</div>
            <p className="stat-foot">{camps.length - activeCampCount} completed</p>
          </article>
          <article className="stat-card">
            <div className="stat-top"><span>Enrolled athletes</span><span className="stat-icon stat-icon-lavender"><Users size={17} /></span></div>
            <div className="stat-value">{activeAthletes}</div>
            <p className="stat-foot">{activeParticipants.length} client records</p>
          </article>
          <article className="stat-card">
            <div className="stat-top"><span>Sessions this week</span><span className="stat-icon stat-icon-peach"><Clock3 size={17} /></span></div>
            <div className="stat-value">{sessionsThisWeek}</div>
            <p className="stat-foot">{sessionsToday} scheduled today</p>
          </article>
          <article className="stat-card">
            <div className="stat-top"><span>Payment follow-up</span><span className="stat-icon stat-icon-yellow"><CreditCard size={17} /></span></div>
            <div className="stat-value">{awaitingPayment}</div>
            <p className="stat-foot">Registered athletes with a balance due</p>
          </article>
        </section>

        <DashboardAnalytics camps={visibleCamps} registrations={registrations} monthlyPayments={monthlyPayments} sessions={sessions} attendance={attendance} />

        <section className="overview-primary-grid" aria-label="Today's work">
          <article className="panel overview-agenda">
            <div className="panel-heading">
              <div><h2>Coming up</h2><p>{upcomingSessions.length ? `${upcomingSessions.length} upcoming sessions across your camps` : "Your next sessions will appear here"}</p></div>
              <Link className="text-link" href="/schedule/monthly">Full calendar <ArrowRight size={15} /></Link>
            </div>
            <div className="overview-session-list">
              {dashboardSessions.length === 0 ? (
                <div className="empty-state">
                  {dataLoading ? "Loading sessions…" : openCamps.length === 0 ? "Create a camp before scheduling sessions." : "No upcoming sessions yet."}
                  {!dataLoading && <Link className="text-link" href={openCamps.length === 0 ? "/?new=camp" : "/?new=session"}>{openCamps.length === 0 ? "Create a camp" : "Add a session"} <ArrowRight size={15} /></Link>}
                </div>
              ) : dashboardSessions.map((item) => {
                const camp = campById.get(item.campId);
                const start = formatTime(item.startTime);
                const marked = attendance.filter((record) => record.sessionId === item.id).length;
                const rosterSize = registeredByCamp.get(item.campId) ?? 0;
                return (
                  <article className="overview-session-row" key={item.id}>
                    <div className="overview-session-date"><strong>{formatDate(item.date)}</strong><span>{start.time} {start.period}</span></div>
                    <span className={`session-marker ${sessionColors[camp?.color ?? "mint"]}`} />
                    <div className="overview-session-copy"><strong>{item.title}</strong><span>{camp?.name ?? "Camp"}</span></div>
                    <button className="session-action" type="button" onClick={() => openAttendance(item.id)} aria-label={`Take attendance for ${item.title}`}><Check size={13} />{marked}/{rosterSize}</button>
                  </article>
                );
              })}
            </div>
          </article>

          <aside className="panel overview-attention">
            <div className="panel-heading"><div><h2>Needs attention</h2><p>Shortcuts to common follow-up</p></div></div>
            <div className="attention-list">
              <Link className="attention-link" href="/payments">
                <span className="attention-icon attention-icon-payment"><CreditCard size={17} /></span>
                <span><strong>Payments to review</strong><small>{awaitingPayment} awaiting payment</small></span>
                <ArrowRight size={16} />
              </Link>
              <Link className="attention-link" href="/camps">
                <span className="attention-icon attention-icon-camp"><Users size={17} /></span>
                <span><strong>Waitlist</strong><small>{waitlistedCount} athletes waiting for a place</small></span>
                <ArrowRight size={16} />
              </Link>
              <Link className="attention-link" href="/schedule/monthly">
                <span className="attention-icon attention-icon-schedule"><Activity size={17} /></span>
                <span><strong>Attendance</strong><small>{overallRate === null ? "No attendance recorded yet" : `${overallRate}% average present rate`}</small></span>
                <ArrowRight size={16} />
              </Link>
            </div>
          </aside>
        </section>

        <section className="overview-modules">
          <div className="section-title-row">
            <div><p className="module-eyebrow">WORKSPACE</p><h2>Manage your workspace</h2><p>Open a module to continue where you left off.</p></div>
          </div>
          <div className="module-launch-grid">
            <Link className="module-launch-card" href="/camps">
              <span className="module-launch-icon stat-icon-mint"><CalendarDays size={19} /></span>
              <span className="module-launch-copy"><strong>Camps</strong><span>Programs, rosters, and camp schedules</span></span>
              <span className="module-launch-meta">{camps.length} camps <ArrowRight size={15} /></span>
            </Link>
            <Link className="module-launch-card" href="/schedule/monthly">
              <span className="module-launch-icon stat-icon-peach"><Clock3 size={19} /></span>
              <span className="module-launch-copy"><strong>Calendar</strong><span>Sessions, trainer assignments, and attendance</span></span>
              <span className="module-launch-meta">{upcomingSessions.length} upcoming <ArrowRight size={15} /></span>
            </Link>
            <Link className="module-launch-card" href="/participants">
              <span className="module-launch-icon stat-icon-lavender"><Users size={19} /></span>
              <span className="module-launch-copy"><strong>Athletes</strong><span>Profiles, health, measurements, and imports</span></span>
              <span className="module-launch-meta">{activeParticipants.length} records <ArrowRight size={15} /></span>
            </Link>
            <Link className="module-launch-card" href="/trainers">
              <span className="module-launch-icon stat-icon-mint"><UserRound size={19} /></span>
              <span className="module-launch-copy"><strong>Trainers</strong><span>Manage coaches and staffing availability</span></span>
              <span className="module-launch-meta">{activeTrainerCount} active <ArrowRight size={15} /></span>
            </Link>
            <Link className="module-launch-card" href="/payments">
              <span className="module-launch-icon stat-icon-yellow"><CreditCard size={19} /></span>
              <span className="module-launch-copy"><strong>Payments</strong><span>Registration and payment follow-up</span></span>
              <span className="module-launch-meta">{awaitingPayment} due <ArrowRight size={15} /></span>
            </Link>
          </div>
        </section>

        <footer className="dashboard-footer"><span>© 2026 Stride Camp Manager</span><span><span className="footer-dot" />{client ? "Supabase connected" : "Demo mode"}</span><span>{client ? "Your data is private to your account" : "Sample data · Not saved"}</span></footer>
      </div>

      {modal?.type === "camp" && (
        <div className="modal-backdrop" onMouseDown={backdropClose}>
          <section aria-labelledby="camp-title" aria-modal="true" className="camp-modal" role="dialog">
            <div className="modal-heading"><div><span className="modal-icon"><CalendarDays size={18} /></span><h2 id="camp-title">{editingCamp ? "Edit camp" : "Create a camp"}</h2><p>{editingCamp ? "Update this camp's details." : "Add a new program to your workspace."}</p></div><button className="icon-button" aria-label="Close dialog" onClick={closeModal} type="button"><X size={19} /></button></div>
            <form className="camp-form" onSubmit={saveCamp}>
              <label>Camp name<input autoFocus defaultValue={editingCamp?.name} name="name" placeholder="e.g. Summer Skills Camp" required maxLength={120} /></label>
              <label>Location
                <select defaultValue={editingCamp?.location ?? ""} name="location" required>
                  <option value="" disabled>Select a location</option>
                  <option value="Malé">Malé</option>
                  <option value="Hulhumalé">Hulhumalé</option>
                  {editingCamp && !["Malé", "Hulhumalé"].includes(editingCamp.location) && <option value={editingCamp.location}>{editingCamp.location}</option>}
                </select>
              </label>
              <div className="form-row"><label>Start date<input defaultValue={editingCamp?.startDate} name="startDate" type="date" required /></label><label>End date<input defaultValue={editingCamp?.endDate} name="endDate" type="date" required /></label></div>
              <div className="form-row"><label>Age group<input defaultValue={editingCamp?.ageGroup} name="ageGroup" placeholder="e.g. Ages 8–12" required maxLength={60} /></label><label>Capacity<input defaultValue={editingCamp?.capacity} min="1" name="capacity" type="number" placeholder="30" required /></label></div>
              <label>Price per athlete<input defaultValue={editingCamp?.price ?? 0} min="0" name="price" step="0.01" type="number" placeholder="0 for a free camp" required /></label>
              <fieldset className="planner-fieldset">
                <legend>Regular class days <span className="optional-label">Optional</span></legend>
                <div className="monthly-weekday-options">{[
                  { value: 1, label: "Mon" }, { value: 2, label: "Tue" }, { value: 3, label: "Wed" },
                  { value: 4, label: "Thu" }, { value: 5, label: "Fri" }, { value: 6, label: "Sat" },
                  { value: 0, label: "Sun" },
                ].map((day) => <label className="planner-weekday" key={day.value}><input defaultChecked={editingCamp?.regularDays.includes(day.value)} name="regularDays" type="checkbox" value={day.value} />{day.label}</label>)}</div>
              </fieldset>
              <div className="form-row"><label>Regular start time<input defaultValue={editingCamp?.regularStartTime} name="regularStartTime" type="time" /></label><label>Regular end time<input defaultValue={editingCamp?.regularEndTime} name="regularEndTime" type="time" /></label></div>
              {formError && <p className="camp-alert" role="alert">{formError}</p>}
              <div className="modal-actions"><button className="secondary-button" onClick={closeModal} type="button">Cancel</button><button className="primary-button" disabled={saving} type="submit">{saving ? "Saving…" : editingCamp ? "Save changes" : <><Plus size={17} />Create camp</>}</button></div>
              <p className="demo-note">{client ? "Saved to your private Supabase account." : "Demo only: changes are not saved after a refresh."}</p>
            </form>
          </section>
        </div>
      )}

      {modal?.type === "participant" && (
        <div className="modal-backdrop" onMouseDown={backdropClose}>
          <section aria-labelledby="participant-title" aria-modal="true" className="camp-modal" role="dialog">
            <div className="modal-heading"><div><span className="modal-icon"><UserPlus size={18} /></span><h2 id="participant-title">Add an athlete</h2><p>Register a participant. Payment is tracked separately from enrollment.</p></div><button className="icon-button" aria-label="Close dialog" onClick={closeModal} type="button"><X size={19} /></button></div>
            <form className="camp-form" onSubmit={saveParticipant}>
              <div className="form-row"><label>First name<input autoFocus name="firstName" required maxLength={80} /></label><label>Last name <span className="optional-label">Optional</span><input name="lastName" maxLength={80} /></label></div>
              <label>Athlete email (optional)<input name="email" type="email" placeholder="name@example.com" /></label>
              <label>Athlete phone (optional)<input name="phone" type="tel" /></label>
              <div className="form-row"><label>Guardian name (optional)<input name="guardianName" /></label><label>Guardian email (optional)<input name="guardianEmail" type="email" /></label></div>
              <label>Join a camp
                <select defaultValue="" name="campId">
                  <option value="">Register later</option>
                  {openCamps.map((camp) => (
                    <option key={camp.id} value={camp.id}>{camp.name} — {camp.price > 0 ? formatMoney(camp.price) : "Free"}{camp.enrolled >= camp.capacity ? " (full — waitlist)" : ""}</option>
                  ))}
                </select>
              </label>
              {formError && <p className="camp-alert" role="alert">{formError}</p>}
              <div className="modal-actions"><button className="secondary-button" onClick={closeModal} type="button">Cancel</button><button className="primary-button" disabled={saving} type="submit">{saving ? "Saving…" : <><Plus size={17} />Add athlete</>}</button></div>
              <p className="demo-note">{client ? "Saved to your private Supabase account." : "Demo only: changes are not saved after a refresh."}</p>
            </form>
          </section>
        </div>
      )}

      {modal?.type === "session" && (
        <div className="modal-backdrop" onMouseDown={backdropClose}>
          <section aria-labelledby="session-title" aria-modal="true" className="camp-modal" role="dialog">
            <div className="modal-heading"><div><span className="modal-icon"><Clock3 size={18} /></span><h2 id="session-title">Add a session</h2><p>Schedule a training session within a camp.</p></div><button className="icon-button" aria-label="Close dialog" onClick={closeModal} type="button"><X size={19} /></button></div>
            {openCamps.length === 0 ? (
              <div className="empty-state">You need an active camp before you can add a session.</div>
            ) : (
              <form className="camp-form" onSubmit={saveSession}>
                <label>Camp
                  <select name="campId" required defaultValue={openCamps[0].id}>
                    {openCamps.map((camp) => <option key={camp.id} value={camp.id}>{camp.name} ({formatDate(camp.startDate)} – {formatDate(camp.endDate)})</option>)}
                  </select>
                </label>
                <label>Session title<input autoFocus name="title" placeholder="e.g. Ball control & footwork" required maxLength={120} /></label>
                <label>Date<input name="date" type="date" required /></label>
                <div className="form-row"><label>Start time<input name="startTime" type="time" required /></label><label>End time<input name="endTime" type="time" required /></label></div>
                {formError && <p className="camp-alert" role="alert">{formError}</p>}
                <div className="modal-actions"><button className="secondary-button" onClick={closeModal} type="button">Cancel</button><button className="primary-button" disabled={saving} type="submit">{saving ? "Saving…" : <><Plus size={17} />Add session</>}</button></div>
                <p className="demo-note">{client ? "Saved to your private Supabase account." : "Demo only: changes are not saved after a refresh."}</p>
              </form>
            )}
          </section>
        </div>
      )}

      {modal?.type === "attendance" && attendanceSession && (
        <div className="modal-backdrop" onMouseDown={backdropClose}>
          <section aria-labelledby="attendance-title" aria-modal="true" className="camp-modal attendance-modal" role="dialog">
            <div className="modal-heading"><div><span className="modal-icon"><Check size={18} /></span><h2 id="attendance-title">Take attendance</h2><p>{attendanceSession.title} · {formatDate(attendanceSession.date)} · {campById.get(attendanceSession.campId)?.name}</p></div><button className="icon-button" aria-label="Close dialog" onClick={closeModal} type="button"><X size={19} /></button></div>
            {attendanceRoster.length === 0 ? (
              <div className="empty-state">No active athletes are registered in this camp yet.</div>
            ) : (
              <>
                <div className="attendance-tools">
                  <button className="text-link" type="button" onClick={() => setAttendanceDraft(Object.fromEntries(attendanceRoster.map((athlete) => [athlete.id, "present" as AttendanceStatus])))}>Mark all present</button>
                  <button className="text-link" type="button" onClick={() => setAttendanceDraft({})}>Clear all</button>
                </div>
                <div className="attendance-list">
                  {attendanceRoster.map((athlete) => (
                    <div className="attendance-row" key={athlete.id}>
                      <div className="athlete-cell"><span className={`athlete-avatar ${avatarFor(fullName(athlete))}`}>{initialsOf(athlete)}</span><strong>{fullName(athlete)}</strong></div>
                      <div className="segmented" role="group" aria-label={`Attendance for ${fullName(athlete)}`}>
                        {attendanceOptions.map((option) => (
                          <button key={option.value} aria-pressed={attendanceDraft[athlete.id] === option.value} className={`segment segment-${option.value} ${attendanceDraft[athlete.id] === option.value ? "segment-active" : ""}`} onClick={() => setDraftStatus(athlete.id, option.value)} type="button">{option.label}</button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
            {formError && <p className="camp-alert" role="alert">{formError}</p>}
            <div className="modal-actions attendance-actions">
              <button className="camp-delete" onClick={() => cancelSession(attendanceSession)} type="button">Cancel session</button>
              <span className="modal-actions-spacer" />
              <button className="secondary-button" onClick={closeModal} type="button">Cancel</button>
              <button className="primary-button" disabled={saving || attendanceRoster.length === 0 || attendanceSession.status === "cancelled"} onClick={saveAttendance} type="button">{saving ? "Saving…" : attendanceSession.status === "completed" ? "Update attendance" : "Save & complete"}</button>
            </div>
          </section>
        </div>
      )}
    </AppShell>
  );
}

function HomeWorkspaceRoute() {
  return (
    <Suspense fallback={<main className="main-content"><div className="dashboard-content"><p className="camp-alert camp-alert-info" role="status">Loading your workspace…</p></div></main>}>
      <HomeWorkspace />
    </Suspense>
  );
}

function HomeRouter() {
  const { session, portalOnly } = useSupabase();
  if (!session || portalOnly) return <PublicLandingPage />;
  return <HomeWorkspaceRoute />;
}

export default function Home() {
  return <HomeRouter />;
}
