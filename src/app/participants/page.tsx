"use client";

import { Suspense, useEffect, useState, type FormEvent, type MouseEvent as ReactMouseEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useSupabase } from "@/lib/supabase-context";
import { notifyTelegram } from "@/lib/telegram-notifications";
import { medicalConsentAgreement } from "@/lib/medical-consent";
import { buildMedicalReportHtml } from "@/lib/medical-report";
import { AppShell } from "@/components/app-shell";
import { ModuleHeading } from "@/components/module-heading";
import { ParticipantImport } from "@/components/participant-import";
import { Activity, ArrowRight, BarChart3, CalendarDays, Check, FileText, HeartPulse, Plus, Printer, Search, Tag, UserPlus, X } from "lucide-react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  addDays,
  ageFrom,
  avatarFor,
  bloodTypes,
  bmiCategory,
  computeBmi,
  createRegistration,
  formatDate,
  formatDateYear,
  formatMoney,
  fullName,
  initialsOf,
  isCompletedRegistration,
  loadCampData,
  localDate,
  paymentMethods,
  regularity,
  registrationView,
  seedData,
  withExpiry,
  type AttendanceRecord,
  type Camp,
  type CampTransfer,
  type CampSession,
  type MonthlyPayment,
  type Participant,
  type Registration,
  type VitalRecord,
} from "@/lib/camp-model";

type Modal =
  | { type: "profile" }
  | { type: "billing" }
  | { type: "bulk-transfer" }
  | { type: "bulk-membership" }
  | { type: "medical" }
  | { type: "vital" }
  | { type: "payment"; registrationId: string }
  | null;

type MembershipAuditEntry = {
  id: string;
  participantId: string;
  previousStatus: string;
  newStatus: string;
  reason: string;
  createdAt: string;
};
type MeasurementMetric = "weight" | "bmi" | "bodyFat" | "waist" | "hip" | "chest" | "arm" | "thigh" | "heartRate" | "systolic" | "diastolic";
type PortalMedicalIntake = {
  id: string;
  full_legal_name: string; preferred_name: string | null; date_of_birth: string | null; phone: string | null; email: string | null;
  bootcamp_or_cohort: string | null; start_date: string | null; blood_type: string | null; occupation: string | null;
  emergency_contact_1_name: string; emergency_contact_1_phone: string; emergency_contact_1_relationship: string | null;
  emergency_contact_2_name: string | null; emergency_contact_2_phone: string | null; emergency_contact_2_relationship: string | null;
  health_answers: Record<string, string>; other_medical_conditions: string | null; consent_accepted: boolean; submitted_at: string | null; updated_at: string;
  medical_clearance_status: "not_required" | "required" | "submitted" | "approved" | "rejected"; medical_clearance_notes: string | null; clearance_file_path: string | null; clearance_file_name: string | null; clearance_file_type: string | null; clearance_file_size_bytes: number | null; medically_fit_for_exercise: boolean;
  signature_file_path: string | null; signature_file_name: string | null; id_card_front_path: string | null; id_card_front_name: string | null; id_card_back_path: string | null; id_card_back_name: string | null; documents_submitted_at: string | null;
};
const portalHealthQuestionLabels: Record<string, string> = {
  chest_pain: "Chest pain or pressure during exercise", dizziness: "Unexplained dizziness, fainting, or blackout during exercise",
  breathing: "Breathing problems or asthma", surgery: "Surgery or major injury in the past six months",
  conditions: "Blood pressure, cholesterol, diabetes, or heart-related condition", family_history: "Family history of heart disease or chronic disease", allergies: "Allergies or allergic reactions",
};

const escapeReportHtml = (value: unknown) => String(value ?? "—")
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;")
  .replaceAll("'", "&#039;");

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

const optionalNumber = (value: FormDataEntryValue | null) => {
  const text = String(value ?? "").trim();
  return text ? Number(text) : null;
};

function AthleteRecords() {
  const { client, session } = useSupabase();
  const liveClient = client && session ? client : null;
  const searchParams = useSearchParams();

  const [camps, setCamps] = useState<Camp[]>(() => (client ? [] : seedData().camps));
  const [participants, setParticipants] = useState<Participant[]>(() => (client ? [] : seedData().participants));
  const [registrations, setRegistrations] = useState<Registration[]>(() => (client ? [] : seedData().registrations));
  const [monthlyPayments, setMonthlyPayments] = useState<MonthlyPayment[]>(() => (client ? [] : seedData().monthlyPayments));
  const [transfers, setTransfers] = useState<CampTransfer[]>(() => (client ? [] : seedData().transfers));
  const [membershipHistory, setMembershipHistory] = useState<MembershipAuditEntry[]>([]);
  const [sessions, setSessions] = useState<CampSession[]>(() => (client ? [] : seedData().sessions));
  const [attendance, setAttendance] = useState<AttendanceRecord[]>(() => (client ? [] : seedData().attendance));
  const [vitals, setVitals] = useState<VitalRecord[]>(() => (client ? [] : seedData().vitals));

  const [dataLoading, setDataLoading] = useState(Boolean(client));
  const [saving, setSaving] = useState(false);
  const [pageError, setPageError] = useState("");
  const [actionNotice, setActionNotice] = useState("");
  const [formError, setFormError] = useState("");
  const [modal, setModal] = useState<Modal>(null);
  const [selectedId, setSelectedId] = useState(searchParams.get("id") ?? "");
  const [query, setQuery] = useState("");
  const [campFilter, setCampFilter] = useState(searchParams.get("camp") ?? "");
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [selectedParticipantIds, setSelectedParticipantIds] = useState<string[]>([]);
  const [measurementMetric, setMeasurementMetric] = useState<MeasurementMetric>("weight");
  const [portalIntake, setPortalIntake] = useState<PortalMedicalIntake | null>(null);
  const [portalIntakeLoading, setPortalIntakeLoading] = useState(false);
  const [portalMedicalBusy, setPortalMedicalBusy] = useState(false);

  useEffect(() => {
    if (!client || !session) return;

    let current = true;
    Promise.all([
      loadCampData(client),
      client.from("participant_membership_audit")
        .select("id, participant_id, previous_status, new_status, reason, created_at")
        .order("created_at", { ascending: false }).limit(1000),
    ])
      .then(([data, historyResult]) => {
        if (!current) return;
        if (historyResult.error) throw new Error(historyResult.error.message);
        setPageError("");
        setCamps(data.camps);
        setParticipants(data.participants);
        setRegistrations(data.registrations);
        setMonthlyPayments(data.monthlyPayments);
        setTransfers(data.transfers);
        setMembershipHistory((historyResult.data ?? []).map((row) => ({
          id: row.id, participantId: row.participant_id, previousStatus: row.previous_status,
          newStatus: row.new_status, reason: row.reason, createdAt: row.created_at,
        })));
        setSessions(data.sessions);
        setAttendance(data.attendance);
        setVitals(data.vitals);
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
    // Reset the portal intake before loading the newly selected client.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!liveClient || !selectedId) { setPortalIntake(null); return; }
    let current = true;
    setPortalIntakeLoading(true);
    liveClient.from("client_portal_medical_intakes").select("id, full_legal_name, preferred_name, date_of_birth, phone, email, bootcamp_or_cohort, start_date, blood_type, occupation, emergency_contact_1_name, emergency_contact_1_phone, emergency_contact_1_relationship, emergency_contact_2_name, emergency_contact_2_phone, emergency_contact_2_relationship, health_answers, other_medical_conditions, consent_accepted, submitted_at, updated_at, medical_clearance_status, medical_clearance_notes, clearance_file_path, clearance_file_name, clearance_file_type, clearance_file_size_bytes, medically_fit_for_exercise, signature_file_path, signature_file_name, id_card_front_path, id_card_front_name, id_card_back_path, id_card_back_name, documents_submitted_at").eq("participant_id", selectedId).maybeSingle()
      .then(({ data, error }) => { if (!current) return; if (error) setPageError(`Could not load portal intake: ${error.message}`); setPortalIntake((data as PortalMedicalIntake | null) ?? null); setPortalIntakeLoading(false); });
    return () => { current = false; };
  }, [liveClient, selectedId]);

  async function reviewPortalMedical(status: "required" | "approved" | "rejected") {
    if (!liveClient || !portalIntake || !selected) return;
    const note = status === "required" ? "Please upload a doctor consent letter for HIIT exercise." : status === "rejected" ? "Please upload a clearer or updated doctor consent letter." : null;
    setPortalMedicalBusy(true); setPageError("");
    const result = await liveClient.rpc("review_client_medical_clearance", { p_intake_id: portalIntake.id, p_status: status, p_notes: note });
    if (result.error) { setPageError(`Could not update medical clearance: ${result.error.message}`); setPortalMedicalBusy(false); return; }
    setPortalMedicalBusy(false);
    setPortalIntake((current) => current ? { ...current, medical_clearance_status: status, medical_clearance_notes: note, medically_fit_for_exercise: status === "approved" } : current);
    void notifyTelegram(session, "medical_reviewed", { clientName: [selected.firstName, selected.lastName].filter(Boolean).join(" "), decision: status, notes: note || "No additional notes" });
  }

  async function viewClearanceLetter() {
    if (!liveClient || !portalIntake?.clearance_file_path) return;
    const result = await liveClient.storage.from("medical-clearance").createSignedUrl(portalIntake.clearance_file_path, 300);
    if (result.error) { setPageError(`Could not open the doctor letter: ${result.error.message}`); return; }
    window.open(result.data.signedUrl, "_blank", "noopener,noreferrer");
  }

  async function viewMedicalDocument(path: string | null, label: string) {
    if (!liveClient || !path) return;
    const result = await liveClient.storage.from("client-medical-documents").createSignedUrl(path, 300);
    if (result.error) { setPageError(`Could not open ${label}: ${result.error.message}`); return; }
    window.open(result.data.signedUrl, "_blank", "noopener,noreferrer");
  }

  async function downloadMedicalReport() {
    if (!liveClient || !portalIntake || !selected) return;
    const reportWindow = window.open("", "_blank");
    if (!reportWindow) { setPageError("Allow pop-ups to open the medical report."); return; }

    let signatureUrl = "";
    let clearanceUrl = "";
    if (portalIntake.signature_file_path) {
      const result = await liveClient.storage.from("client-medical-documents").createSignedUrl(portalIntake.signature_file_path, 600);
      if (!result.error) signatureUrl = result.data.signedUrl;
    }
    if (portalIntake.clearance_file_path) {
      const result = await liveClient.storage.from("medical-clearance").createSignedUrl(portalIntake.clearance_file_path, 600);
      if (!result.error) clearanceUrl = result.data.signedUrl;
    }

    const answers = Object.entries(portalHealthQuestionLabels).map(([key, label]) => {
      const answer = portalIntake.health_answers?.[key] === "yes" ? "Yes" : portalIntake.health_answers?.[key] === "no" ? "No" : "Not answered";
      const details = portalIntake.health_answers?.[`${key}_details`];
      return `<tr><td>${escapeReportHtml(label)}</td><td><b>${answer}</b>${details ? `<br><small>${escapeReportHtml(details)}</small>` : ""}</td></tr>`;
    }).join("");
    const report = `<!doctype html><html><head><meta charset="utf-8"><title>Stride Medical Report - ${escapeReportHtml(fullName(selected))}</title><style>@page{size:A4;margin:18mm}body{font-family:Arial,sans-serif;color:#202020;line-height:1.45;font-size:12px}h1{font-size:24px;margin:0 0 4px}h2{font-size:15px;border-bottom:1px solid #bbb;padding-bottom:5px;margin:22px 0 10px}.brand{font-weight:700;color:#a47a00;letter-spacing:.08em;text-transform:uppercase}.meta{color:#555;margin-bottom:18px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:8px 24px}.field{border-bottom:1px solid #ddd;padding:5px 0}.field b{display:block;font-size:10px;color:#666;text-transform:uppercase}table{width:100%;border-collapse:collapse}td{border-bottom:1px solid #ddd;padding:7px;vertical-align:top}td:first-child{width:68%;font-weight:600}.status{padding:8px;background:#f3f0e7;border:1px solid #d5bf70}.signature{max-width:280px;max-height:110px;border:1px solid #aaa;margin-top:8px}.footer{margin-top:30px;font-size:10px;color:#666;border-top:1px solid #ccc;padding-top:8px}.no-print{margin-top:20px;padding:10px 16px}@media print{.no-print{display:none}}</style></head><body><div class="brand">Stride Camp Manager</div><h1>Medical Intake Report</h1><div class="meta">Prepared for official use · Generated ${escapeReportHtml(new Date().toLocaleString())}</div><div class="grid"><div class="field"><b>Full legal name</b>${escapeReportHtml(portalIntake.full_legal_name)}</div><div class="field"><b>Preferred name</b>${escapeReportHtml(portalIntake.preferred_name)}</div><div class="field"><b>Date of birth</b>${escapeReportHtml(portalIntake.date_of_birth)}</div><div class="field"><b>Phone</b>${escapeReportHtml(portalIntake.phone || selected.phone)}</div><div class="field"><b>Email</b>${escapeReportHtml(portalIntake.email || selected.email)}</div><div class="field"><b>Blood type</b>${escapeReportHtml(portalIntake.blood_type)}</div><div class="field"><b>Occupation</b>${escapeReportHtml(portalIntake.occupation)}</div><div class="field"><b>Camp / cohort</b>${escapeReportHtml(portalIntake.bootcamp_or_cohort)}</div></div><h2>Emergency contacts</h2><div class="grid"><div class="field"><b>Primary contact</b>${escapeReportHtml([portalIntake.emergency_contact_1_name, portalIntake.emergency_contact_1_phone, portalIntake.emergency_contact_1_relationship].filter(Boolean).join(" · "))}</div><div class="field"><b>Secondary contact</b>${escapeReportHtml([portalIntake.emergency_contact_2_name, portalIntake.emergency_contact_2_phone, portalIntake.emergency_contact_2_relationship].filter(Boolean).join(" · "))}</div></div><h2>Medical information</h2><table>${answers}</table><div class="field"><b>Other medical conditions</b>${escapeReportHtml(portalIntake.other_medical_conditions || "None recorded")}</div><h2>Consent and staff review</h2><div class="status"><b>Consent accepted:</b> ${portalIntake.consent_accepted ? "Yes" : "No"}<br><b>Submitted:</b> ${escapeReportHtml(portalIntake.submitted_at)}<br><b>Medical clearance:</b> ${escapeReportHtml(portalIntake.medical_clearance_status)}<br><b>Medically fit for exercise:</b> ${portalIntake.medically_fit_for_exercise ? "Yes" : "No"}${portalIntake.medical_clearance_notes ? `<br><b>Review note:</b> ${escapeReportHtml(portalIntake.medical_clearance_notes)}` : ""}</div><h2>Digital signature</h2>${signatureUrl ? `<img class="signature" src="${escapeReportHtml(signatureUrl)}" alt="Client digital signature">` : "<p>Signature image is not available.</p>"}<p><b>Consent documents:</b> ${portalIntake.documents_submitted_at ? `Submitted ${escapeReportHtml(portalIntake.documents_submitted_at)}. ID documents are retained securely by Stride Camp Manager.` : "Not submitted."}</p>${clearanceUrl ? `<p><b>Doctor clearance letter:</b> <a href="${escapeReportHtml(clearanceUrl)}">Open attached letter</a></p>` : ""}<div class="footer">Confidential personal and medical information. Handle securely.</div><button class="no-print" onclick="window.print()">Print / Save as PDF</button></body></html>`;
    reportWindow.document.write(buildMedicalReportHtml(portalIntake, selected, signatureUrl, clearanceUrl));
    reportWindow.document.close();
  }

  useEffect(() => {
    if (!modal) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setModal(null);
        setFormError("");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [modal]);

  function closeModal() {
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

  function syncUrl(id: string, camp: string) {
    const params = new URLSearchParams();
    if (id) params.set("id", id);
    if (camp) params.set("camp", camp);
    const text = params.toString();
    window.history.replaceState(null, "", `/participants${text ? `?${text}` : ""}`);
  }

  function selectAthlete(id: string) {
    setSelectedId(id);
    setShowAllHistory(false);
    syncUrl(id, campFilter);
  }

  function selectSummaryAthlete(id: string) {
    setSelectedId(id);
    setShowAllHistory(false);
  }

  function toggleParticipantSelection(id: string) {
    setSelectedParticipantIds((current) => current.includes(id)
      ? current.filter((participantId) => participantId !== id)
      : [...current, id]);
  }

  function changeCampFilter(camp: string) {
    setCampFilter(camp);
    setSelectedParticipantIds([]);
    syncUrl(selected?.id ?? "", camp);
  }

  async function toggleParticipantArchive(athlete: Participant) {
    const shouldArchive = !athlete.archivedAt;
    const action = shouldArchive ? "archive" : "restore";
    if (!window.confirm(`${action === "archive" ? "Archive" : "Restore"} ${fullName(athlete)}? Their history will be retained.`)) return;
    setPageError("");
    if (liveClient) {
      const { data, error } = await liveClient.rpc("set_participant_archived", {
        p_participant_id: athlete.id,
        p_archived: shouldArchive,
      });
      if (error) {
        setPageError(`Could not ${action} client: ${error.message}`);
        return;
      }
      const archivedAt = shouldArchive ? String(data ?? new Date().toISOString()) : "";
      setParticipants((current) => current.map((item) => item.id === athlete.id ? { ...item, archivedAt } : item));
    } else {
      const archivedAt = shouldArchive ? new Date().toISOString() : "";
      setParticipants((current) => current.map((item) => item.id === athlete.id ? { ...item, archivedAt } : item));
    }
    if (shouldArchive) {
      setSelectedParticipantIds((current) => current.filter((id) => id !== athlete.id));
      setRegistrations((current) => current.map((item) => item.participantId === athlete.id
        ? { ...item, status: "withdrawn", membershipStatus: "inactive", isPrimary: false }
        : item));
      setSelectedId("");
      setShowAllHistory(false);
      syncUrl("", campFilter);
    }
  }

  const today = localDate();
  const regs = registrations.map((registration) => withExpiry(registration, today));
  const campById = new Map(camps.map((camp) => [camp.id, camp]));
  const sessionById = new Map(sessions.map((item) => [item.id, item]));
  const enrolledByCamp = new Map<string, number>();
  regs.forEach((item) => {
    if (item.status === "registered") enrolledByCamp.set(item.campId, (enrolledByCamp.get(item.campId) ?? 0) + 1);
  });

  const statusOf = (participantId: string) => {
    if (participants.find((item) => item.id === participantId)?.archivedAt) return "Archived";
    const own = regs.filter((item) => item.participantId === participantId);
    const primary = own.find((item) => item.isPrimary);
    if (primary?.membershipStatus === "paused") return "Paused";
    if (primary?.membershipStatus === "inactive") return "Inactive";
    if (primary?.membershipStatus === "active") return "Active";
    return own.some((item) => item.status === "registered") ? "Active"
      : own.some((item) => item.status === "pending") ? "Payment due"
      : own.some((item) => item.status === "waitlisted") ? "Waitlisted"
      : own.some((item) => item.status === "expired") ? "Expired" : "Not enrolled";
  };

  const term = query.trim().toLowerCase();
  const campMembers = campFilter
    ? new Set(regs.filter((item) => item.campId === campFilter && item.status !== "withdrawn").map((item) => item.participantId))
    : null;
  const listed = participants.filter((item) =>
    Boolean(item.archivedAt) === showArchived &&
    (!campMembers || campMembers.has(item.id)) &&
    (!term || fullName(item).toLowerCase().includes(term)));
  const selectableListed = listed.filter((person) => !person.archivedAt && (!campFilter || regs.some((item) =>
    item.participantId === person.id && item.campId === campFilter && item.isPrimary && item.status !== "withdrawn")));
  const selectableListedIds = selectableListed.map((person) => person.id);
  const allSelectableListedSelected = selectableListedIds.length > 0 &&
    selectableListedIds.every((id) => selectedParticipantIds.includes(id));
  const selectedOutsideVisible = selectedParticipantIds.filter((id) => !selectableListedIds.includes(id)).length;
  const canSelectAllListed = allSelectableListedSelected || selectedOutsideVisible + selectableListedIds.length <= 100;
  const hasExplicitClient = Boolean(searchParams.get("id"));
  const selected = participants.find((item) => item.id === selectedId) ?? (hasExplicitClient ? listed[0] ?? participants[0] : undefined);
  const filterCamp = campFilter ? campById.get(campFilter) : undefined;
  const visibleCamps = camps.filter((camp) => !camp.archivedAt);
  const registeredClientIds = new Set(regs.filter((item) => item.status === "registered").map((item) => item.participantId));
  const activeClientIds = new Set(regs.filter((item) => item.status === "registered" && item.membershipStatus === "active").map((item) => item.participantId));
  const paidClientIds = new Set(regs.filter((item) => item.status !== "withdrawn" && item.paymentStatus === "paid").map((item) => item.participantId));
  const activeParticipantCount = activeClientIds.size;
  const registeredParticipantCount = registeredClientIds.size;
  const paidParticipantCount = paidClientIds.size;
  const inactiveParticipantCount = participants.filter((item) => !item.archivedAt && !activeClientIds.has(item.id)).length;
  const paymentDueParticipantCount = participants.filter((item) => !item.archivedAt && registeredClientIds.has(item.id) && !paidClientIds.has(item.id)).length;
  const campSummary = visibleCamps.map((camp) => {
    const campRegs = regs.filter((item) => item.campId === camp.id && item.status !== "withdrawn");
    return {
      camp,
      participants: new Set(campRegs.map((item) => item.participantId)).size,
      active: new Set(campRegs.filter((item) => item.status === "registered" && item.membershipStatus === "active").map((item) => item.participantId)).size,
      paid: new Set(campRegs.filter((item) => item.paymentStatus === "paid").map((item) => item.participantId)).size,
      due: new Set(campRegs.filter((item) => item.paymentStatus !== "paid").map((item) => item.participantId)).size,
    };
  });
  const selectedHasPrimary = selectedParticipantIds.every((id) => regs.some((item) => item.participantId === id && item.isPrimary));
  const selectedCampPrimary = !campFilter || selectedParticipantIds.every((id) => regs.some((item) =>
    item.participantId === id && item.campId === campFilter && item.isPrimary && item.status !== "withdrawn"));

  const athleteRegs = selected
    ? regs.filter((item) => item.participantId === selected.id)
        .sort((a, b) => (campById.get(b.campId)?.startDate ?? "").localeCompare(campById.get(a.campId)?.startDate ?? ""))
    : [];
  const athleteMonthlyPayments = selected
    ? monthlyPayments.filter((payment) => payment.participantId === selected.id)
        .sort((a, b) => b.billingMonth.localeCompare(a.billingMonth))
    : [];
  const paidMonthlyPayments = athleteMonthlyPayments.filter((payment) => payment.status === "paid");
  const dueMonthlyPayments = athleteMonthlyPayments.filter((payment) => payment.status === "unpaid" || payment.status === "expired");
  const monthlyPaidTotal = paidMonthlyPayments.reduce((sum, payment) => sum + payment.amount, 0);
  const monthlyDueTotal = dueMonthlyPayments.reduce((sum, payment) => sum + payment.amount, 0);
  const primaryRegistration = athleteRegs.find((registration) => registration.isPrimary && registration.status !== "withdrawn");
  const primaryCamp = primaryRegistration ? campById.get(primaryRegistration.campId) : undefined;
  const athleteTransfers = selected
    ? transfers.filter((transfer) => transfer.participantId === selected.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    : [];
  const athleteMembershipHistory = selected
    ? membershipHistory.filter((entry) => entry.participantId === selected.id)
    : [];
  const isCompleted = (registration: Registration) => isCompletedRegistration(registration, campById.get(registration.campId), today);
  const campsCompleted = new Set(athleteRegs.filter(isCompleted).map((item) => item.campId)).size;
  const activeCamps = athleteRegs.filter((item) => item.status === "registered" && (campById.get(item.campId)?.endDate ?? "") >= today).length;
  const totalPaid = athleteRegs.filter((item) => item.paidOn).reduce((sum, item) => sum + item.amount, 0);
  const outstanding = athleteRegs.filter((item) => item.status !== "withdrawn" && item.paymentStatus !== "paid").reduce((sum, item) => sum + item.amount, 0);

  const history = selected
    ? attendance
        .filter((item) => item.participantId === selected.id && sessionById.has(item.sessionId))
        .map((item) => ({ ...item, session: sessionById.get(item.sessionId)! }))
        .sort((a, b) => `${b.session.date}${b.session.startTime}`.localeCompare(`${a.session.date}${a.session.startTime}`))
    : [];
  const presentCount = history.filter((item) => item.status === "present").length;
  const absentCount = history.filter((item) => item.status === "absent").length;
  const excusedCount = history.filter((item) => item.status === "excused").length;
  const rate = history.length ? Math.round((presentCount / history.length) * 100) : null;
  const lastAttended = history.find((item) => item.status === "present")?.session.date;
  const recentAttended = history.filter((item) => item.status === "present" && item.session.date >= addDays(today, -30)).length;
  const shownHistory = showAllHistory ? history : history.slice(0, 8);

  const athleteVitals = selected ? vitals.filter((item) => item.participantId === selected.id).sort((a, b) => b.recordedOn.localeCompare(a.recordedOn)) : [];
  const knownHeight = athleteVitals.find((item) => item.heightCm !== null)?.heightCm ?? null;
  const bmiOf = (record: VitalRecord) => record.bmi ?? computeBmi(record.weightKg, record.heightCm ?? knownHeight);
  const trend = (pick: (record: VitalRecord) => number | null, unit: string) => {
    const values = athleteVitals.map(pick).filter((value): value is number => value !== null);
    if (values.length === 0) return { latest: null as number | null, note: "No measurement yet" };
    if (values.length === 1) return { latest: values[0], note: "First measurement" };
    const change = Math.round((values[0] - values[1]) * 10) / 10;
    return { latest: values[0], note: `${change > 0 ? "+" : ""}${change}${unit} since previous` };
  };
  const bmiTrend = trend(bmiOf, "");
  const fatTrend = trend((record) => record.bodyFatPct, " pts");
  const weightTrend = trend((record) => record.weightKg, " kg");
  const measurementOptions: { key: MeasurementMetric; label: string; unit: string; value: (record: VitalRecord) => number | null }[] = [
    { key: "weight", label: "Weight", unit: "kg", value: (record) => record.weightKg },
    { key: "bmi", label: "BMI", unit: "", value: bmiOf },
    { key: "bodyFat", label: "Body fat", unit: "%", value: (record) => record.bodyFatPct },
    { key: "waist", label: "Waist", unit: "cm", value: (record) => record.waistCm },
    { key: "hip", label: "Hip", unit: "cm", value: (record) => record.hipCm },
    { key: "chest", label: "Chest", unit: "cm", value: (record) => record.chestCm },
    { key: "arm", label: "Arm", unit: "cm", value: (record) => record.armCm },
    { key: "thigh", label: "Thigh", unit: "cm", value: (record) => record.thighCm },
    { key: "heartRate", label: "Resting heart rate", unit: "bpm", value: (record) => record.restingHeartRate },
    { key: "systolic", label: "Systolic pressure", unit: "mmHg", value: (record) => record.systolic },
    { key: "diastolic", label: "Diastolic pressure", unit: "mmHg", value: (record) => record.diastolic },
  ];
  const selectedMeasurement = measurementOptions.find((option) => option.key === measurementMetric) ?? measurementOptions[0];
  const measurementChartData = athleteVitals
    .map((record) => ({ date: record.recordedOn, value: selectedMeasurement.value(record) }))
    .filter((record): record is { date: string; value: number } => record.value !== null)
    .sort((a, b) => a.date.localeCompare(b.date));
  const attendanceMonths = new Map<string, { present: number; absent: number; excused: number }>();
  history.forEach(({ session, status }) => {
    const month = session.date.slice(0, 7);
    const counts = attendanceMonths.get(month) ?? { present: 0, absent: 0, excused: 0 };
    counts[status] += 1;
    attendanceMonths.set(month, counts);
  });
  const attendanceChartData = Array.from(attendanceMonths.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([month, counts]) => {
    const total = counts.present + counts.absent + counts.excused;
    return {
      month: new Date(`${month}-01T12:00:00`).toLocaleDateString("en-US", { month: "short", year: "2-digit" }),
      rate: total ? Math.round((counts.present / total) * 100) : 0,
    };
  });
  const measurementProgress = (pick: (record: VitalRecord) => number | null, unit: string, changeUnit = unit) => {
    const latestRecord = athleteVitals.find((record) => pick(record) !== null);
    if (!latestRecord) return "No measurement recorded";
    const latestValue = pick(latestRecord);
    if (latestValue === null) return "No measurement recorded";
    let firstRecord: VitalRecord | undefined;
    for (let index = athleteVitals.length - 1; index >= 0; index -= 1) {
      if (pick(athleteVitals[index]) !== null) {
        firstRecord = athleteVitals[index];
        break;
      }
    }
    if (!firstRecord || firstRecord.id === latestRecord.id) {
      return `${latestValue}${unit} · first recorded ${formatDateYear(latestRecord.recordedOn)}`;
    }
    const firstValue = pick(firstRecord);
    if (firstValue === null) return `${latestValue}${unit}`;
    const change = Math.round((latestValue - firstValue) * 10) / 10;
    return `${latestValue}${unit} · ${change > 0 ? "+" : ""}${change}${changeUnit} since ${formatDateYear(firstRecord.recordedOn)}`;
  };

  const registerableCamps = selected
    ? camps.filter((camp) => !camp.archivedAt && camp.endDate >= today && !registrations.some((item) => item.participantId === selected.id && item.campId === camp.id && item.status !== "withdrawn"))
    : [];
  const paymentRegistration = modal?.type === "payment" ? athleteRegs.find((item) => item.id === modal.registrationId) : undefined;
  const paymentCamp = paymentRegistration ? campById.get(paymentRegistration.campId) : undefined;

  async function updateRegistration(registration: Registration, row: Record<string, unknown>) {
    if (!liveClient) return "";
    const { error } = await liveClient.from("camp_registrations").update(row).eq("id", registration.id);
    return error ? error.message : "";
  }

  async function reloadWorkspace() {
    if (!liveClient) throw new Error("Sign in to update client records.");
    const [data, historyResult] = await Promise.all([
      loadCampData(liveClient),
      liveClient.from("participant_membership_audit")
        .select("id, participant_id, previous_status, new_status, reason, created_at")
        .order("created_at", { ascending: false }).limit(1000),
    ]);
    if (historyResult.error) throw new Error(historyResult.error.message);
    setCamps(data.camps);
    setParticipants(data.participants);
    setRegistrations(data.registrations);
    setMonthlyPayments(data.monthlyPayments);
    setTransfers(data.transfers);
    setMembershipHistory((historyResult.data ?? []).map((row) => ({
      id: row.id, participantId: row.participant_id, previousStatus: row.previous_status,
      newStatus: row.new_status, reason: row.reason, createdAt: row.created_at,
    })));
    setSessions(data.sessions);
    setAttendance(data.attendance);
    setVitals(data.vitals);
  }

  async function saveBulkMembership(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!liveClient || !selectedParticipantIds.length) return;
    const form = new FormData(event.currentTarget);
    const status = String(form.get("status"));
    const reason = String(form.get("reason") ?? "").trim();
    if (!window.confirm(`Set ${selectedParticipantIds.length} client(s) to ${status}? This will update their primary camp membership.`)) return;
    setSaving(true);
    setFormError("");
    setPageError("");
    setActionNotice("");
    const { data, error } = await liveClient.rpc("update_membership_status", {
      p_participant_ids: selectedParticipantIds,
      p_status: status,
      p_reason: reason || null,
    });
    if (error) {
      setFormError(`Could not update membership: ${error.message}`);
      setSaving(false);
      return;
    }
    try {
      await reloadWorkspace();
      setActionNotice(`Updated membership for ${Number(data)} client(s).`);
      setSelectedParticipantIds([]);
      closeModal();
    } catch (error: unknown) {
      setPageError(`Membership was updated, but refreshed data could not be loaded: ${error instanceof Error ? error.message : "Unknown error"}`);
    } finally {
      setSaving(false);
    }
  }

  async function saveBulkTransfer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!liveClient || !selectedParticipantIds.length) return;
    if (!selectedCampPrimary) {
      setFormError(`Select clients whose primary camp is ${filterCamp?.name ?? "the selected camp"} before moving this batch.`);
      return;
    }
    const form = new FormData(event.currentTarget);
    const campId = String(form.get("campId"));
    const effectiveOn = String(form.get("effectiveOn"));
    const reason = String(form.get("reason") ?? "").trim();
    const targetCamp = camps.find((camp) => camp.id === campId);
    if (!targetCamp) { setFormError("Choose a destination camp."); return; }
    if (!window.confirm(`${effectiveOn > today ? "Schedule" : "Transfer"} ${selectedParticipantIds.length} client(s) to ${targetCamp.name}?`)) return;
    setSaving(true);
    setFormError("");
    setPageError("");
    setActionNotice("");
    const { data, error } = await liveClient.rpc("transfer_participants", {
      p_participant_ids: selectedParticipantIds,
      p_to_camp_id: campId,
      p_effective_on: effectiveOn,
      p_reason: reason || null,
    });
    if (error) {
      setFormError(`Could not transfer clients: ${error.message}`);
      setSaving(false);
      return;
    }
    try {
      await reloadWorkspace();
      setActionNotice(effectiveOn > today
        ? `Scheduled ${Number(data)} camp transfer(s) for ${formatDateYear(effectiveOn)}.`
        : `Transferred ${Number(data)} client(s) to ${targetCamp.name}.`);
      setSelectedParticipantIds([]);
      closeModal();
    } catch (error: unknown) {
      setPageError(`Transfers were saved, but refreshed data could not be loaded: ${error instanceof Error ? error.message : "Unknown error"}`);
    } finally {
      setSaving(false);
    }
  }

  async function cancelScheduledTransfer(transfer: CampTransfer) {
    if (transfer.status !== "scheduled" || !liveClient) return;
    if (!window.confirm(`Cancel the transfer to ${campById.get(transfer.toCampId)?.name ?? "the selected camp"}?`)) return;
    setPageError("");
    const { error } = await liveClient.from("participant_camp_transfers")
      .update({ status: "cancelled" })
      .eq("id", transfer.id)
      .eq("status", "scheduled");
    if (error) {
      setPageError(`Could not cancel scheduled transfer: ${error.message}`);
      return;
    }
    setTransfers((current) => current.map((item) => item.id === transfer.id ? { ...item, status: "cancelled" } : item));
  }

  async function registerForCamp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const camp = camps.find((item) => item.id === String(new FormData(event.currentTarget).get("campId")));
    if (!camp) return;

    setSaving(true);
    setPageError("");
    const previous = registrations.find((item) => item.participantId === selected.id && item.campId === camp.id && item.status === "withdrawn");
    if (previous) {
      const status = (enrolledByCamp.get(camp.id) ?? 0) >= camp.capacity ? "waitlisted" : "registered";
      const failure = await updateRegistration(previous, { status });
      if (failure) setPageError(`Could not register athlete: ${failure}`);
      else setRegistrations((current) => current.map((item) => item.id === previous.id ? { ...item, status } : item));
    } else {
      const hasPrimary = registrations.some((item) => item.participantId === selected.id && item.isPrimary);
      const result = await createRegistration(liveClient, camp, enrolledByCamp.get(camp.id) ?? 0, selected.id, !hasPrimary);
      if (result.registration) setRegistrations((current) => [...current, result.registration!]);
      else setPageError(`Could not register athlete: ${result.error}`);
    }
    setSaving(false);
  }

  async function removeFromCamp(registration: Registration) {
    const campName = campById.get(registration.campId)?.name ?? "this camp";
    if (!window.confirm(`Mark this athlete inactive in “${campName}”? Payment and attendance history will be retained.`)) return;
    setPageError("");
    const failure = await updateRegistration(registration, { status: "withdrawn" });
    if (failure) { setPageError(`Could not remove athlete from camp: ${failure}`); return; }
    setRegistrations((current) => current.map((item) => item.id === registration.id ? { ...item, status: "withdrawn" } : item));
  }

  async function savePayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!paymentRegistration || !paymentCamp) return;
    const form = new FormData(event.currentTarget);
    const values = {
      amount: Number(form.get("amount")),
      paidOn: String(form.get("paidOn")),
      expiresOn: String(form.get("expiresOn")),
      paymentMethod: String(form.get("paymentMethod")),
      paymentReference: String(form.get("paymentReference")).trim(),
    };

    if (values.expiresOn < values.paidOn) {
      setFormError("The valid-until date must be on or after the payment date.");
      return;
    }
    if (values.expiresOn < today) {
      setFormError("The valid-until date has already passed, so the registration would expire immediately.");
      return;
    }
    if (paymentRegistration.status !== "registered" && paymentRegistration.status !== "waitlisted" && (enrolledByCamp.get(paymentCamp.id) ?? 0) >= paymentCamp.capacity) {
      setFormError("This camp is full. Free up a place or increase the camp capacity before recording this payment.");
      return;
    }

    setSaving(true);
    setFormError("");
    const failure = await updateRegistration(paymentRegistration, {
      status: paymentRegistration.status === "waitlisted" ? "waitlisted" : "registered", payment_status: "paid", amount: values.amount,
      paid_at: new Date(`${values.paidOn}T12:00:00`).toISOString(), expires_on: values.expiresOn,
      payment_method: values.paymentMethod || null, payment_reference: values.paymentReference || null,
    });
    if (failure) {
      setFormError(`Could not record payment: ${failure}`);
      setSaving(false);
      return;
    }
    setRegistrations((current) => current.map((item) => item.id === paymentRegistration.id
      ? { ...item, status: item.status === "waitlisted" ? "waitlisted" : "registered", paymentStatus: "paid", ...values }
      : item));
    void notifyTelegram(session, "payment_updated", { clientName: selected ? fullName(selected) : undefined, campName: paymentCamp.name, period: "Camp registration", status: "paid" });
    setSaving(false);
    closeModal();
  }

  async function undoPayment(registration: Registration) {
    if (!window.confirm("Mark this registration as not paid? The athlete's enrollment will remain unchanged.")) return;
    setPageError("");
    const failure = await updateRegistration(registration, {
      payment_status: "unpaid", paid_at: null, expires_on: null, payment_method: null, payment_reference: null,
    });
    if (failure) {
      setPageError(`Could not update payment: ${failure}`);
      return;
    }
    setRegistrations((current) => current.map((item) => item.id === registration.id
      ? { ...item, paymentStatus: "unpaid", paidOn: "", expiresOn: "", paymentMethod: "", paymentReference: "" }
      : item));
    void notifyTelegram(session, "payment_updated", { clientName: selected ? fullName(selected) : undefined, campName: campById.get(registration.campId)?.name, period: "Camp registration", status: "unpaid" });
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const form = new FormData(event.currentTarget);
    const values = {
      firstName: String(form.get("firstName")).trim(),
      lastName: String(form.get("lastName")).trim(),
      email: String(form.get("email")).trim(),
      phone: String(form.get("phone")).trim(),
      guardianName: String(form.get("guardianName")).trim(),
      guardianEmail: String(form.get("guardianEmail")).trim(),
      dateOfBirth: String(form.get("dateOfBirth")),
    };
    if (!values.firstName) {
      setFormError("A first name is required.");
      return;
    }

    setSaving(true);
    setFormError("");
    if (liveClient) {
      const { error } = await liveClient.from("participants").update({
        first_name: values.firstName, last_name: values.lastName, email: values.email || null, phone: values.phone || null,
        guardian_name: values.guardianName || null, guardian_email: values.guardianEmail || null,
        date_of_birth: values.dateOfBirth || null,
      }).eq("id", selected.id);
      if (error) {
        setFormError(`Could not save details: ${error.message}`);
        setSaving(false);
        return;
      }
    }
    setParticipants((current) => current.map((item) => item.id === selected.id ? { ...item, ...values } : item));
    setSaving(false);
    closeModal();
  }

  async function saveBillingRate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const form = new FormData(event.currentTarget);
    const rateText = String(form.get("monthlyFeeOverride") ?? "").trim();
    const monthlyFeeOverride = rateText ? Number(rateText) : null;
    const monthlyFeeReason = String(form.get("monthlyFeeReason") ?? "").trim();
    if (monthlyFeeOverride !== null && (!Number.isFinite(monthlyFeeOverride) || monthlyFeeOverride < 0)) {
      setFormError("Enter a valid monthly amount of zero or greater.");
      return;
    }
    if (monthlyFeeOverride !== null && !monthlyFeeReason) {
      setFormError("Add a reason for the recurring fee override.");
      return;
    }

    setSaving(true);
    setFormError("");
    if (liveClient) {
      const { error } = await liveClient.from("participants").update({
        monthly_fee_override: monthlyFeeOverride,
        monthly_fee_reason: monthlyFeeOverride === null ? null : monthlyFeeReason,
      }).eq("id", selected.id);
      if (error) {
        setFormError(`Could not save monthly rate: ${error.message}`);
        setSaving(false);
        return;
      }
    }
    setParticipants((current) => current.map((item) => item.id === selected.id
      ? { ...item, monthlyFeeOverride, monthlyFeeReason: monthlyFeeOverride === null ? "" : monthlyFeeReason }
      : item));
    setSaving(false);
    closeModal();
  }

  async function saveMedical(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim();
    const values = {
      bloodType: text("bloodType"), allergies: text("allergies"), conditions: text("conditions"),
      medications: text("medications"), emergencyName: text("emergencyName"),
      emergencyPhone: text("emergencyPhone"), medicalNotes: text("medicalNotes"),
    };

    setSaving(true);
    setFormError("");
    if (liveClient) {
      const { error } = await liveClient.from("participants").update({
        blood_type: values.bloodType || null, allergies: values.allergies || null,
        medical_conditions: values.conditions || null, medications: values.medications || null,
        emergency_contact_name: values.emergencyName || null, emergency_contact_phone: values.emergencyPhone || null,
        medical_notes: values.medicalNotes || null,
      }).eq("id", selected.id);
      if (error) {
        setFormError(`Could not save medical profile: ${error.message}`);
        setSaving(false);
        return;
      }
    }
    setParticipants((current) => current.map((item) => item.id === selected.id ? { ...item, ...values } : item));
    setSaving(false);
    closeModal();
  }

  async function saveVital(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const form = new FormData(event.currentTarget);
    const values = {
      recordedOn: String(form.get("recordedOn")),
      heightCm: optionalNumber(form.get("heightCm")),
      weightKg: optionalNumber(form.get("weightKg")),
      bodyFatPct: optionalNumber(form.get("bodyFatPct")),
      waistCm: optionalNumber(form.get("waistCm")),
      hipCm: optionalNumber(form.get("hipCm")),
      chestCm: optionalNumber(form.get("chestCm")),
      armCm: optionalNumber(form.get("armCm")),
      thighCm: optionalNumber(form.get("thighCm")),
      restingHeartRate: optionalNumber(form.get("restingHeartRate")),
      systolic: optionalNumber(form.get("systolic")),
      diastolic: optionalNumber(form.get("diastolic")),
      notes: String(form.get("notes") ?? "").trim(),
    };
    const enteredBmi = optionalNumber(form.get("bmi"));
    const bmi = enteredBmi ?? computeBmi(values.weightKg, values.heightCm ?? knownHeight);
    const measured = [values.heightCm, values.weightKg, enteredBmi, values.bodyFatPct, values.waistCm, values.hipCm, values.chestCm, values.armCm, values.thighCm, values.restingHeartRate, values.systolic, values.diastolic];

    if (measured.every((value) => value === null)) {
      setFormError("Enter at least one measurement.");
      return;
    }
    if ((values.systolic === null) !== (values.diastolic === null)) {
      setFormError("Enter both blood pressure numbers (systolic and diastolic), or neither.");
      return;
    }

    setSaving(true);
    setFormError("");
    let id = crypto.randomUUID();
    if (liveClient) {
      const inserted = await liveClient.from("participant_vitals").insert({
        participant_id: selected.id, recorded_on: values.recordedOn, height_cm: values.heightCm,
        weight_kg: values.weightKg, bmi, body_fat_pct: values.bodyFatPct, waist_cm: values.waistCm,
        hip_cm: values.hipCm, chest_cm: values.chestCm, arm_cm: values.armCm, thigh_cm: values.thighCm,
        resting_heart_rate: values.restingHeartRate, systolic: values.systolic, diastolic: values.diastolic,
        notes: values.notes || null,
      }).select("id").single();
      if (inserted.error) {
        setFormError(`Could not save record: ${inserted.error.message}`);
        setSaving(false);
        return;
      }
      id = inserted.data.id;
    }
    setVitals((current) => [{ id, participantId: selected.id, bmi, ...values }, ...current]);
    setSaving(false);
    closeModal();
  }

  async function deleteVital(record: VitalRecord) {
    if (!window.confirm(`Delete the health record from ${formatDateYear(record.recordedOn)}?`)) return;
    setPageError("");
    if (liveClient) {
      const { error } = await liveClient.from("participant_vitals").delete().eq("id", record.id);
      if (error) {
        setPageError(`Could not delete record: ${error.message}`);
        return;
      }
    }
    setVitals((current) => current.filter((item) => item.id !== record.id));
  }

  const paymentView = (registration: Registration) => registrationView(registration, campById.get(registration.campId), today);

  function printClientReport() {
    document.body.classList.add("print-client-report");
    window.addEventListener("afterprint", () => document.body.classList.remove("print-client-report"), { once: true });
    window.print();
  }

  function toggleListedSelection() {
    const visibleIds = new Set(selectableListedIds);
    if (allSelectableListedSelected) {
      setSelectedParticipantIds((current) => current.filter((id) => !visibleIds.has(id)));
      return;
    }
    if (!canSelectAllListed) {
      setPageError("Bulk actions support up to 100 clients at a time. Clear some selected clients first.");
      return;
    }
    setSelectedParticipantIds((current) => [...new Set([...current, ...selectableListedIds])]);
  }

  const age = selected ? ageFrom(selected.dateOfBirth, today) : null;
  const attentionNotes = selected ? [selected.allergies && `Allergies: ${selected.allergies}`, selected.conditions && `Conditions: ${selected.conditions}`].filter(Boolean) : [];

  return (
    <AppShell
      active="clients"
      breadcrumb="Clients"
      campCount={camps.filter((camp) => !camp.archivedAt).length}
      athleteCount={participants.filter((item) => !item.archivedAt).length}
      tabs={[
        { label: "General information", href: hasExplicitClient && selected ? `/participants?id=${selected.id}` : "/participants", active: true },
        { label: "Roster & camps", href: hasExplicitClient && selected ? `/participants/roster?id=${selected.id}` : "/participants/roster" },
        { label: "Payments", href: hasExplicitClient && selected ? `/payments?participant=${selected.id}` : "/payments" },
        { label: "Attendance", href: hasExplicitClient && selected ? `/participants/attendance?id=${selected.id}` : "/camps/attendance" },
        { label: "Measurements", href: hasExplicitClient && selected ? `/participants/measurements?id=${selected.id}` : "/reports" },
        { label: "Medical & consent", href: hasExplicitClient && selected ? `/participants/medical?id=${selected.id}` : "/portal/approvals" },
      ]}
    >
      <div className={`dashboard-content ${hasExplicitClient ? "client-general-page" : "client-summary-page"}`}>
        <ModuleHeading
          eyebrow="PEOPLE"
          title="Clients"
          description="See the client portfolio at a glance, then open a dedicated workspace when you need detailed records."
          actions={
            <>
              {filterCamp && <Link className="secondary-button" href={`/camps?id=${filterCamp.id}`}>Back to {filterCamp.name}</Link>}
              <Link className="primary-button" href="/?new=athlete"><UserPlus size={16} />Add client</Link>
            </>
          }
        />

        {pageError && <p className="camp-alert" role="alert">{pageError}</p>}
        {actionNotice && <p className="camp-alert camp-alert-info" role="status">{actionNotice}</p>}
        {dataLoading && <p className="camp-alert camp-alert-info" role="status">Loading your data…</p>}

        <ParticipantImport client={liveClient} camps={camps} participants={participants} registrations={registrations} onImported={async () => {
          await reloadWorkspace();
        }} />

        {!hasExplicitClient && (
          <section className="client-summary-dashboard" aria-label="Client portfolio summary">
            <section className="panel client-record-entry-panel" aria-label="Add client record">
              <div className="panel-heading"><div><p className="eyebrow">CLIENT RECORDS</p><h2>Add details for a client</h2><p>Choose a camp and client, then open the record you want to update.</p></div><Plus size={18} /></div>
              <div className="client-record-entry-controls">
                <label className="filter-select"><span>Camp</span><select value={campFilter} onChange={(event) => changeCampFilter(event.target.value)}><option value="">All camps</option>{visibleCamps.map((camp) => <option key={camp.id} value={camp.id}>{camp.name}</option>)}</select></label>
                <label className="participant-search"><Search size={14} /><input aria-label="Search clients" placeholder="Search clients..." value={query} onChange={(event) => setQuery(event.target.value)} /></label>
                <label className="filter-select"><span>Client</span><select value={selected?.id ?? ""} onChange={(event) => selectSummaryAthlete(event.target.value)}><option value="">Select a client</option>{listed.map((person) => <option key={person.id} value={person.id}>{fullName(person)} · {statusOf(person.id)}</option>)}</select></label>
              </div>
              <div className="client-record-entry-actions">
                <button className="secondary-button" disabled={!selected} type="button" onClick={() => selected && openModal({ type: "medical" })}><HeartPulse size={15} />Medical & consent</button>
                <button className="secondary-button" disabled={!selected} type="button" onClick={() => selected && openModal({ type: "vital" })}><Activity size={15} />Measurement</button>
                <button className="secondary-button" disabled={!selected} type="button" onClick={() => { const registration = selected ? regs.find((item) => item.participantId === selected.id && item.status !== "withdrawn" && item.paymentStatus !== "paid") : undefined; if (registration) openModal({ type: "payment", registrationId: registration.id }); else setActionNotice("This client has no unpaid registration to record."); }}><Tag size={15} />Payment</button>
                <button className="secondary-button" disabled={!selected} type="button" onClick={() => selected && openModal({ type: "profile" })}><UserPlus size={15} />Client details</button>
              </div>
            </section>
            <section className="stats-grid module-stats client-summary-stats">
              <article className="stat-card"><div className="stat-top"><span>Active clients</span><span className="stat-icon stat-icon-green"><Activity size={17} /></span></div><div className="stat-value">{activeParticipantCount}</div><p className="stat-foot">Currently active in a camp</p></article>
              <article className="stat-card"><div className="stat-top"><span>Registered</span><span className="stat-icon stat-icon-yellow"><CalendarDays size={17} /></span></div><div className="stat-value">{registeredParticipantCount}</div><p className="stat-foot">Clients with a camp registration</p></article>
              <article className="stat-card"><div className="stat-top"><span>Paid</span><span className="stat-icon stat-icon-lavender"><Tag size={17} /></span></div><div className="stat-value">{paidParticipantCount}</div><p className="stat-foot">Clients with payment recorded</p></article>
              <article className="stat-card"><div className="stat-top"><span>Inactive</span><span className="stat-icon stat-icon-peach"><HeartPulse size={17} /></span></div><div className="stat-value">{inactiveParticipantCount}</div><p className="stat-foot">Not currently active</p></article>
              <article className="stat-card"><div className="stat-top"><span>Payment due</span><span className="stat-icon stat-icon-peach"><Tag size={17} /></span></div><div className="stat-value">{paymentDueParticipantCount}</div><p className="stat-foot">Registered clients to follow up</p></article>
            </section>

            <section className="panel client-camp-summary-panel">
              <div className="panel-heading"><div><p className="eyebrow">CAMP PARTICIPATION</p><h2>Clients by camp</h2><p>See the current participant mix without opening every client profile.</p></div><Link className="secondary-button" href="/camps">Open camps</Link></div>
              {campSummary.length === 0 ? <div className="empty-state">No active camps yet.</div> : (
                <div className="participant-table-wrap">
                  <table className="participant-table client-camp-summary-table">
                    <thead><tr><th>CAMP</th><th>PARTICIPANTS</th><th>ACTIVE</th><th>PAID</th><th>PAYMENT DUE</th></tr></thead>
                    <tbody>{campSummary.map(({ camp, participants: count, active, paid, due }) => (
                      <tr key={camp.id}>
                        <td><Link className="inline-link" href={`/camps?id=${camp.id}`}>{camp.name}</Link><span className="cell-sub">{formatDate(camp.startDate)} – {formatDate(camp.endDate)}</span></td>
                        <td><strong>{count}</strong></td><td>{active}</td><td>{paid}</td><td>{due}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="panel client-overview-actions" aria-label="Client workspace shortcuts">
              <div className="panel-heading"><div><p className="eyebrow">QUICK NAVIGATION</p><h2>Client workspace</h2><p>Open the detailed area you need without scanning a client list first.</p></div></div>
              <div className="client-overview-action-grid">
                <Link className="client-overview-action-card" href="/participants/roster"><CalendarDays size={18} /><span><strong>Roster & camps</strong><small>Review registrations and camp membership.</small></span><span className="client-overview-action-link">Open</span></Link>
                <Link className="client-overview-action-card" href="/payments"><Tag size={18} /><span><strong>Payments</strong><small>Track collected payments and balances due.</small></span><span className="client-overview-action-link">Open</span></Link>
                <Link className="client-overview-action-card" href="/camps/attendance"><Activity size={18} /><span><strong>Attendance</strong><small>Open session attendance and follow-up.</small></span><span className="client-overview-action-link">Open</span></Link>
                <Link className="client-overview-action-card" href="/reports"><BarChart3 size={18} /><span><strong>Reports</strong><small>Compare participation and progress.</small></span><span className="client-overview-action-link">Open</span></Link>
                <Link className="client-overview-action-card" href="/portal/approvals"><HeartPulse size={18} /><span><strong>Medical & consent</strong><small>Review submitted health and consent records.</small></span><span className="client-overview-action-link">Open</span></Link>
              </div>
            </section>
          </section>
        )}

        <div className="athlete-layout">
          <aside className="panel athlete-list-panel" aria-label="Athletes">
            <label className="filter-select">Filter by camp
              <select value={campFilter} onChange={(event) => changeCampFilter(event.target.value)}>
                <option value="">All camps</option>
                {camps.map((camp) => <option key={camp.id} value={camp.id}>{camp.name}</option>)}
              </select>
            </label>
            <label className="participant-search athlete-search"><Search size={14} /><input aria-label="Search athletes" placeholder="Search athletes..." value={query} onChange={(event) => setQuery(event.target.value)} /></label>
            <button className="secondary-button" type="button" onClick={() => {
              setShowArchived((current) => !current);
              setSelectedParticipantIds([]);
            }}>
              {showArchived ? "Show active clients" : "Show archived clients"}
            </button>
            {listed.length > 0 && (
              <div className="client-bulk-actions">
                <span>{campFilter ? `${campMembers?.size ?? 0} assigned` : `${listed.length} shown`} · {selectedParticipantIds.length} selected</span>
                <button className="text-link" disabled={!selectableListed.length || (!allSelectableListedSelected && !canSelectAllListed)} type="button" onClick={toggleListedSelection}>
                  {allSelectableListedSelected ? "Deselect shown" : "Select all shown"}
                </button>
                {selectedParticipantIds.length > 0 && <>
                  <button className="text-link" disabled={!selectedCampPrimary} type="button" onClick={() => openModal({ type: "bulk-transfer" })}>Move to another camp</button>
                  <button className="text-link" disabled={!selectedHasPrimary} type="button" onClick={() => openModal({ type: "bulk-membership" })}>Membership status</button>
                  <button className="text-link" type="button" onClick={() => setSelectedParticipantIds([])}>Clear selection</button>
                </>}
                {campFilter && <span className="cell-sub">Only clients primarily assigned to this camp can be moved from here.</span>}
              </div>
            )}
            <div className="athlete-list">
              {listed.length === 0 && <div className="empty-state">{dataLoading ? "Loading…" : participants.length === 0 ? "No clients yet. Add one from the overview page." : showArchived ? "No archived clients match." : campFilter ? "No clients in this camp match." : "No clients match that search."}</div>}
              {listed.map((athlete) => {
                const membership = campFilter ? regs.find((item) => item.participantId === athlete.id && item.campId === campFilter && item.status !== "withdrawn") : undefined;
                const membershipView = membership ? registrationView(membership, filterCamp, today) : undefined;
                return (
                  <div className={`athlete-item ${selected?.id === athlete.id ? "athlete-item-active" : ""}`} key={athlete.id}>
                    <input
                      aria-label={`Select ${fullName(athlete)}`}
                      checked={selectedParticipantIds.includes(athlete.id)}
                      disabled={Boolean(athlete.archivedAt) || (!selectedParticipantIds.includes(athlete.id) && selectedParticipantIds.length >= 100)}
                      onChange={() => toggleParticipantSelection(athlete.id)}
                      type="checkbox"
                    />
                    <button className="athlete-item-select" aria-pressed={selected?.id === athlete.id} onClick={() => selectAthlete(athlete.id)} type="button">
                      <span className={`athlete-avatar ${avatarFor(fullName(athlete))}`}>{initialsOf(athlete)}</span>
                      <span className="athlete-item-copy"><strong>{fullName(athlete)}</strong>{membershipView ? <span className={`pay-badge ${membershipView.cls}`}>{membershipView.label}</span> : <span>{statusOf(athlete.id)}</span>}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </aside>

          <div className="athlete-detail">
            {!selected ? (
              <div className="panel"><div className="empty-state">Add an athlete on the overview page to start building their record.</div></div>
            ) : (
              <>
                <section className="panel athlete-header">
                  <span className={`athlete-avatar athlete-avatar-large ${avatarFor(fullName(selected))}`}>{initialsOf(selected)}</span>
                  <div className="athlete-header-copy">
                    <h2>{fullName(selected)}</h2>
                    <p>{selected.archivedAt ? "Archived client · " : ""}{[age !== null ? `${age} years old` : "", selected.email, selected.phone, selected.guardianName ? `Guardian: ${selected.guardianName}${selected.guardianEmail ? ` (${selected.guardianEmail})` : ""}` : ""].filter(Boolean).join(" · ") || "No contact details yet"}</p>
                  </div>
                  <div className="athlete-header-actions">
                    <button className="primary-button small-button" type="button" onClick={() => openModal({ type: "vital" })}><Plus size={14} />Add measurement</button>
                    {athleteRegs.find((registration) => registration.status !== "withdrawn" && registration.paymentStatus !== "paid") && <button className="secondary-button small-button" type="button" onClick={() => { const registration = athleteRegs.find((item) => item.status !== "withdrawn" && item.paymentStatus !== "paid"); if (registration) openModal({ type: "payment", registrationId: registration.id }); }}>Record payment</button>}
                    <button className="secondary-button" type="button" onClick={() => openModal({ type: "profile" })}>Edit details</button>
                    <button className="secondary-button" type="button" onClick={() => toggleParticipantArchive(selected)}>{selected.archivedAt ? "Restore client" : "Archive client"}</button>
                  </div>
                </section>

                <section className="panel portal-intake-staff-panel">
                  <div className="panel-heading">
                    <div><p className="eyebrow">CLIENT PORTAL INTAKE</p><h2>Medical intake</h2><p>Submitted by the client and visible only to authorized workspace staff.</p></div>
                    <div className="panel-heading-actions"><HeartPulse size={18} />{portalIntake && <button className="secondary-button small-button" onClick={() => void downloadMedicalReport()} type="button"><Printer size={14} />Download medical report</button>}</div>
                  </div>
                  {portalIntakeLoading ? <div className="empty-state">Loading submitted intake…</div> : !portalIntake ? <div className="empty-state">This client has not submitted the portal intake yet.</div> : <div className="portal-intake-staff-content">
                    <div className="portal-intake-staff-grid"><div><span>Legal name</span><strong>{portalIntake.full_legal_name || "—"}</strong></div><div><span>Preferred name</span><strong>{portalIntake.preferred_name || "—"}</strong></div><div><span>Date of birth</span><strong>{portalIntake.date_of_birth || "—"}</strong></div><div><span>Phone / email</span><strong>{[portalIntake.phone, portalIntake.email].filter(Boolean).join(" · ") || "—"}</strong></div><div><span>Bootcamp / cohort</span><strong>{portalIntake.bootcamp_or_cohort || "—"}</strong></div><div><span>Start date</span><strong>{portalIntake.start_date || "—"}</strong></div><div><span>Blood type</span><strong>{portalIntake.blood_type || "—"}</strong></div><div><span>Occupation</span><strong>{portalIntake.occupation || "—"}</strong></div></div>
                    <div className="portal-intake-staff-contacts"><div><h3>Emergency contact 1</h3><p>{[portalIntake.emergency_contact_1_name, portalIntake.emergency_contact_1_phone, portalIntake.emergency_contact_1_relationship].filter(Boolean).join(" · ") || "—"}</p></div><div><h3>Emergency contact 2</h3><p>{[portalIntake.emergency_contact_2_name, portalIntake.emergency_contact_2_phone, portalIntake.emergency_contact_2_relationship].filter(Boolean).join(" · ") || "Not provided"}</p></div></div>
                    <div className="portal-intake-health-review"><h3>Health questions</h3>{Object.entries(portalHealthQuestionLabels).map(([key, label]) => <div key={key}><span>{label}</span><strong>{portalIntake.health_answers?.[key] === "yes" ? "Yes" : portalIntake.health_answers?.[key] === "no" ? "No" : "Not answered"}</strong>{portalIntake.health_answers?.[`${key}_details`] && <p>{portalIntake.health_answers[`${key}_details`]}</p>}</div>)}</div>
                    <div className="portal-intake-other"><h3>Other medical conditions</h3><p>{portalIntake.other_medical_conditions || "—"}</p><small>{portalIntake.consent_accepted ? `Consent accepted · submitted ${portalIntake.submitted_at ? formatDateYear(portalIntake.submitted_at) : "—"}` : "Consent not accepted"}</small></div>
                   </div>}{portalIntake && <p className="portal-intake-consent-copy">Client agreement: {medicalConsentAgreement}</p>}
                </section>

                {portalIntake && <section className="panel portal-medical-clearance-review"><div className="panel-heading"><div><p className="eyebrow">HIIT MEDICAL CLEARANCE</p><h2>{portalIntake.medically_fit_for_exercise ? "Medically fit for exercise" : portalIntake.medical_clearance_status === "required" ? "Waiting for doctor letter" : portalIntake.medical_clearance_status === "submitted" ? "Doctor letter ready for review" : portalIntake.medical_clearance_status === "rejected" ? "Letter needs replacement" : "No clearance requested"}</h2><p>{portalIntake.medical_clearance_notes || "Request and review a doctor’s consent letter before allowing HIIT workouts."}</p></div><HeartPulse size={18} /></div><div className="portal-medical-clearance-actions">{portalIntake.clearance_file_path && <button className="secondary-button small-button" disabled={portalMedicalBusy} onClick={() => void viewClearanceLetter()} type="button"><FileText size={14} />View doctor letter</button>}{!portalIntake.medically_fit_for_exercise && <button className="secondary-button small-button" disabled={portalMedicalBusy} onClick={() => void reviewPortalMedical("required")} type="button">Request doctor clearance</button>}{portalIntake.medical_clearance_status === "submitted" && <><button className="primary-button small-button" disabled={portalMedicalBusy} onClick={() => void reviewPortalMedical("approved")} type="button"><Check size={14} />Approve medically fit</button><button className="secondary-button small-button" disabled={portalMedicalBusy} onClick={() => void reviewPortalMedical("rejected")} type="button"><X size={14} />Reject letter</button></>}</div></section>}{portalIntake && <section className="panel portal-medical-documents-review"><div className="panel-heading"><div><p className="eyebrow">CONSENT DOCUMENTS</p><h2>Signature and ID documents</h2><p>Private documents submitted with the client’s medical consent.</p></div><FileText size={18} /></div><div className="portal-medical-document-actions">{portalIntake.signature_file_path && <button className="secondary-button small-button" onClick={() => void viewMedicalDocument(portalIntake.signature_file_path, "the digital signature")} type="button"><FileText size={14} />View signature</button>}{portalIntake.id_card_front_path && <button className="secondary-button small-button" onClick={() => void viewMedicalDocument(portalIntake.id_card_front_path, "the ID card front")} type="button">View ID front</button>}{portalIntake.id_card_back_path && <button className="secondary-button small-button" onClick={() => void viewMedicalDocument(portalIntake.id_card_back_path, "the ID card back")} type="button">View ID back</button>}</div><small className="field-hint">{portalIntake.documents_submitted_at ? `Submitted ${formatDateYear(portalIntake.documents_submitted_at)}` : "Documents not submitted"}</small></section>}

                <section className="stats-grid" aria-label="Athlete summary">
                  <article className="stat-card">
                    <div className="stat-top"><span>Camps completed</span><span className="stat-icon stat-icon-mint"><CalendarDays size={17} /></span></div>
                    <div className="stat-value">{campsCompleted}</div>
                    <p className="stat-foot">with Stride · {activeCamps} active now</p>
                  </article>
                  <article className="stat-card">
                    <div className="stat-top"><span>Attendance rate</span><span className="stat-icon stat-icon-peach"><Activity size={17} /></span></div>
                    <div className="stat-value">{rate === null ? "—" : <>{rate}<span className="stat-unit">%</span></>}</div>
                    <p className="stat-foot">{regularity(rate)}</p>
                  </article>
                  <article className="stat-card">
                    <div className="stat-top"><span>Total paid</span><span className="stat-icon stat-icon-lavender"><Tag size={17} /></span></div>
                    <div className="stat-value stat-value-small">{formatMoney(totalPaid)}</div>
                    <p className="stat-foot">{outstanding > 0 ? `${formatMoney(outstanding)} outstanding` : "Nothing outstanding"}</p>
                  </article>
                  <article className="stat-card">
                    <div className="stat-top"><span>Last attended</span><span className="stat-icon stat-icon-yellow"><Check size={17} /></span></div>
                    <div className="stat-value stat-value-small">{lastAttended ? formatDateYear(lastAttended) : "—"}</div>
                    <p className="stat-foot">{recentAttended} {recentAttended === 1 ? "session" : "sessions"} in the last 30 days</p>
                  </article>
                </section>

                <section className="panel client-overview-actions" aria-label="Client workspace shortcuts">
                  <div className="panel-heading"><div><p className="eyebrow">QUICK NAVIGATION</p><h2>Client workspace</h2><p>Open a dedicated tab when you need detailed records.</p></div></div>
                  <div className="client-overview-action-grid">
                    <Link className="client-overview-action-card" href={`/participants/roster?id=${selected.id}`}><CalendarDays size={18} /><span><strong>Roster & camps</strong><small>Camp memberships, registration status, and fees.</small></span><span className="client-overview-action-link">Open</span></Link>
                    <Link className="client-overview-action-card" href={`/payments?participant=${selected.id}`}><Tag size={18} /><span><strong>Payments</strong><small>Charges, receipts, and outstanding balances.</small></span><span className="client-overview-action-link">Open</span></Link>
                    <Link className="client-overview-action-card" href={`/participants/attendance?id=${selected.id}`}><Activity size={18} /><span><strong>Attendance</strong><small>Attendance history and regularity.</small></span><span className="client-overview-action-link">Open</span></Link>
                    <Link className="client-overview-action-card" href={`/participants/measurements?id=${selected.id}`}><BarChart3 size={18} /><span><strong>Measurements</strong><small>Fitness progress and vital records.</small></span><span className="client-overview-action-link">Open</span></Link>
                    <Link className="client-overview-action-card" href={`/participants/medical?id=${selected.id}`}><HeartPulse size={18} /><span><strong>Medical & consent</strong><small>Safety information and submitted consent.</small></span><span className="client-overview-action-link">Open</span></Link>
                  </div>
                </section>

                <section className="panel detail-panel client-report-panel" id="client-report">
                  <div className="panel-heading">
                    <div><h2>Client report</h2><p>Payment, attendance, and measured progress for {fullName(selected)}.</p></div>
                    <button className="secondary-button small-button" type="button" onClick={printClientReport}><Printer size={15} />Print / Save PDF</button>
                  </div>
                  <div className="client-report-metrics">
                    <article><span>Attendance rate</span><strong>{rate === null ? "—" : `${rate}%`}</strong><small>{presentCount} present · {absentCount} absent · {excusedCount} excused</small></article>
                    <article><span>Monthly paid</span><strong>{formatMoney(monthlyPaidTotal)}</strong><small>{paidMonthlyPayments.length} payment records</small></article>
                    <article><span>Monthly due</span><strong>{formatMoney(monthlyDueTotal)}</strong><small>{dueMonthlyPayments.length} unpaid or expired</small></article>
                    <article><span>Weight progress</span><strong>{weightTrend.latest === null ? "—" : `${weightTrend.latest} kg`}</strong><small>{measurementProgress((record) => record.weightKg, " kg")}</small></article>
                  </div>
                  <div className="client-report-charts">
                    <article className="client-report-chart">
                      <div className="client-report-chart-heading"><div><h3>Attendance by month</h3><p>Present attendance as a percentage of all recorded marks</p></div></div>
                      {attendanceChartData.length === 0 ? <div className="empty-state">No attendance to chart yet.</div> : (
                        <div aria-label="Monthly attendance rate chart" className="client-report-chart-canvas" role="img">
                          <ResponsiveContainer height="100%" width="100%">
                            <LineChart data={attendanceChartData} margin={{ top: 8, right: 12, bottom: 0, left: -14 }}>
                              <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                              <XAxis axisLine={false} dataKey="month" tick={{ fill: "var(--text-secondary)", fontSize: 10 }} tickLine={false} />
                              <YAxis axisLine={false} domain={[0, 100]} tick={{ fill: "var(--text-secondary)", fontSize: 10 }} tickFormatter={(value: number) => `${value}%`} tickLine={false} width={44} />
                              <Tooltip formatter={(value) => [`${value ?? 0}%`, "Present"]} />
                              <Line activeDot={{ r: 5 }} dataKey="rate" dot={{ fill: "var(--gold)", r: 3 }} name="Attendance" stroke="var(--gold)" strokeWidth={2} type="monotone" />
                            </LineChart>
                          </ResponsiveContainer>
                        </div>
                      )}
                    </article>
                    <article className="client-report-chart">
                      <div className="client-report-chart-heading">
                        <div><h3>Measurements over time</h3><p>Compare a recorded measurement by date</p></div>
                        <label className="client-report-metric-select">Measure
                          <select aria-label="Choose a measurement to graph" onChange={(event) => {
                            const option = measurementOptions.find((item) => item.key === event.target.value);
                            if (option) setMeasurementMetric(option.key);
                          }} value={measurementMetric}>
                            {measurementOptions.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
                          </select>
                        </label>
                      </div>
                      {measurementChartData.length === 0 ? <div className="empty-state">No {selectedMeasurement.label.toLowerCase()} measurements to chart yet.</div> : (
                        <div aria-label={`${selectedMeasurement.label} progress chart`} className="client-report-chart-canvas" role="img">
                          <ResponsiveContainer height="100%" width="100%">
                            <LineChart data={measurementChartData} margin={{ top: 8, right: 12, bottom: 0, left: -14 }}>
                              <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                              <XAxis axisLine={false} dataKey="date" tick={{ fill: "var(--text-secondary)", fontSize: 10 }} tickFormatter={(value: string) => new Date(`${value}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })} tickLine={false} />
                              <YAxis axisLine={false} domain={["auto", "auto"]} tick={{ fill: "var(--text-secondary)", fontSize: 10 }} tickLine={false} width={44} />
                              <Tooltip formatter={(value) => [`${value ?? "—"}${selectedMeasurement.unit ? ` ${selectedMeasurement.unit}` : ""}`, selectedMeasurement.label]} labelFormatter={(label) => formatDateYear(String(label))} />
                              <Line activeDot={{ r: 5 }} dataKey="value" dot={{ fill: "var(--gold)", r: 3 }} name={selectedMeasurement.label} stroke="var(--gold)" strokeWidth={2} type="monotone" />
                            </LineChart>
                          </ResponsiveContainer>
                        </div>
                      )}
                    </article>
                  </div>
                  <section className="client-report-payment-history">
                    <div className="client-report-chart-heading"><div><h3>Monthly payment history</h3><p>{athleteMonthlyPayments.length} records · camp registration payments are listed below in Camps &amp; payments.</p></div></div>
                    {athleteMonthlyPayments.length === 0 ? <div className="empty-state">No monthly payment records.</div> : (
                      <div className="participant-table-wrap">
                        <table className="participant-table payments-table">
                          <thead><tr><th>MONTH</th><th>CAMP</th><th>AMOUNT</th><th>STATUS</th><th>PAID ON</th></tr></thead>
                          <tbody>{athleteMonthlyPayments.map((payment) => (
                            <tr key={payment.id}>
                              <td>{new Date(`${payment.billingMonth}T12:00:00`).toLocaleDateString("en-US", { month: "short", year: "numeric" })}</td>
                              <td>{campById.get(payment.campId)?.name ?? "Camp"}</td>
                              <td>{payment.status === "waived" ? "Waived" : formatMoney(payment.amount)}</td>
                              <td><span className={`pay-badge ${payment.status === "paid" ? "pay-paid" : payment.status === "expired" ? "pay-expired" : payment.status === "waived" ? "pay-waitlisted" : "pay-unpaid"}`}>{payment.status[0].toUpperCase() + payment.status.slice(1)}</span></td>
                              <td>{payment.paidAt ? formatDateYear(payment.paidAt) : "—"}</td>
                            </tr>
                          ))}</tbody>
                        </table>
                      </div>
                    )}
                  </section>
                </section>

                <section className="panel detail-panel" id="camps-payments">
                  <div className="panel-heading">
                    <div><h2>Camps &amp; payments</h2><p>Payment expiry does not remove a client from the camp.</p></div>
                    <button className="secondary-button small-button" onClick={() => openModal({ type: "billing" })} type="button">Monthly rate</button>
                  </div>
                  {(() => {
                    const primary = athleteRegs.find((registration) => registration.isPrimary);
                    const camp = primary ? campById.get(primary.campId) : undefined;
                    const amount = selected.monthlyFeeOverride ?? camp?.price ?? 0;
                    return <p className="field-hint monthly-rate-summary">
                      Monthly rate: <strong>{amount === 0 ? "Free" : formatMoney(amount)}</strong>
                      {selected.monthlyFeeOverride !== null ? ` · ${selected.monthlyFeeReason}` : " · Uses primary camp price"}
                    </p>;
                  })()}
                  {athleteRegs.length === 0 ? (
                    <div className="empty-state">Not registered for any camp yet.</div>
                  ) : (
                    <div className="participant-table-wrap">
                      <table className="participant-table payments-table">
                        <thead><tr><th>CAMP</th><th>PRICE</th><th>PAYMENT</th><th><span className="sr-only">Actions</span></th></tr></thead>
                        <tbody>{athleteRegs.map((registration) => {
                          const camp = campById.get(registration.campId);
                          const view = paymentView(registration);
                          const completed = isCompleted(registration);
                          return (
                            <tr key={registration.id}>
                              <td><strong className="cell-title">{camp ? <Link className="inline-link" href={`/camps?id=${camp.id}`}>{camp.name}</Link> : "Camp"}</strong><span className="cell-sub">{camp ? `${formatDate(camp.startDate)} – ${formatDate(camp.endDate)} · ${camp.location}` : ""} · {registration.membershipStatus}</span></td>
                              <td>{registration.amount > 0 ? formatMoney(registration.amount) : "Free"}</td>
                              <td><span className={`pay-badge ${view.cls}`}>{view.label}</span><span className="cell-sub">{view.detail}{registration.paidOn && registration.status !== "pending" ? ` · paid ${formatDateYear(registration.paidOn)}${registration.paymentMethod ? ` (${registration.paymentMethod})` : ""}` : ""}</span></td>
                              <td>
                                <div className="row-actions">
                                  {registration.status !== "withdrawn" && registration.paymentStatus !== "paid" && <button className="row-edit" type="button" onClick={() => openModal({ type: "payment", registrationId: registration.id })}>{registration.paymentStatus === "expired" ? "Renew" : "Record payment"}</button>}
                                  {registration.status !== "withdrawn" && !completed && registration.paymentStatus === "paid" && registration.amount > 0 && <button className="row-delete" type="button" onClick={() => undoPayment(registration)}>Undo payment</button>}
                                  {registration.status !== "withdrawn" && <button className="row-delete" type="button" aria-label={`Remove from ${camp?.name ?? "camp"}`} onClick={() => removeFromCamp(registration)}>Remove</button>}
                                </div>
                              </td>
                            </tr>
                          );
                        })}</tbody>
                      </table>
                    </div>
                  )}
                  {registerableCamps.length > 0 && (
                    <form className="inline-form" key={registerableCamps.map((camp) => camp.id).join(",")} onSubmit={registerForCamp}>
                      <label>Register for another camp
                        <select defaultValue={registerableCamps[0].id} name="campId">
                          {registerableCamps.map((camp) => (
                            <option key={camp.id} value={camp.id}>{camp.name} ({formatDate(camp.startDate)} – {formatDate(camp.endDate)}) — {camp.price > 0 ? formatMoney(camp.price) : "Free"}{(enrolledByCamp.get(camp.id) ?? 0) >= camp.capacity ? " · full, waitlist" : ""}</option>
                          ))}
                        </select>
                      </label>
                      <button className="secondary-button" disabled={saving} type="submit"><UserPlus size={16} />Register</button>
                    </form>
                  )}
                </section>

                <section className="panel detail-panel">
                  <div className="panel-heading"><div><h2>Camp transfer history</h2><p>Transfers preserve previous registrations, attendance, and payment history.</p></div></div>
                  {athleteTransfers.length === 0 ? <div className="empty-state">No camp transfers yet.</div> : (
                    <div className="participant-table-wrap">
                      <table className="participant-table payments-table">
                        <thead><tr><th>FROM</th><th>TO</th><th>EFFECTIVE</th><th>STATUS</th><th><span className="sr-only">Actions</span></th></tr></thead>
                        <tbody>{athleteTransfers.map((transfer) => (
                          <tr key={transfer.id}>
                            <td>{campById.get(transfer.fromCampId)?.name ?? "No primary camp"}</td>
                            <td>{campById.get(transfer.toCampId)?.name ?? "Camp unavailable"}</td>
                            <td>{formatDateYear(transfer.effectiveOn)}</td>
                            <td><span className={`pay-badge ${transfer.status === "applied" ? "pay-paid" : transfer.status === "blocked" ? "pay-expired" : "pay-pending"}`}>{transfer.status}</span>{transfer.resultMessage && <span className="cell-sub">{transfer.resultMessage}</span>}{transfer.reason && <span className="cell-sub">{transfer.reason}</span>}</td>
                            <td>{transfer.status === "scheduled" && <button className="row-delete" onClick={() => void cancelScheduledTransfer(transfer)} type="button">Cancel</button>}</td>
                          </tr>
                        ))}</tbody>
                      </table>
                    </div>
                  )}
                </section>

                <section className="panel detail-panel">
                  <div className="panel-heading"><div><h2>Membership history</h2><p>Changes to the client’s primary camp membership.</p></div></div>
                  {athleteMembershipHistory.length === 0 ? <div className="empty-state">No membership changes recorded.</div> : (
                    <div className="participant-table-wrap">
                      <table className="participant-table payments-table">
                        <thead><tr><th>DATE</th><th>CHANGE</th><th>REASON</th></tr></thead>
                        <tbody>{athleteMembershipHistory.map((entry) => (
                          <tr key={entry.id}>
                            <td>{formatDateYear(localDate(new Date(entry.createdAt)))}</td>
                            <td>{entry.previousStatus} → {entry.newStatus}</td>
                            <td>{entry.reason}</td>
                          </tr>
                        ))}</tbody>
                      </table>
                    </div>
                  )}
                </section>

                <section className="panel detail-panel" id="medical">
                  <div className="panel-heading">
                    <div><h2>Medical profile</h2><p>Kept private to your account. Share only with people who need it for safety.</p></div>
                    <button className="secondary-button small-button" type="button" onClick={() => openModal({ type: "medical" })}>Edit</button>
                  </div>
                  {attentionNotes.length > 0 && <div className="medical-alert" role="note">{attentionNotes.join(" · ")}</div>}
                  <dl className="kv-grid">
                    <div><dt>Date of birth</dt><dd>{selected.dateOfBirth ? `${formatDateYear(selected.dateOfBirth)}${age !== null ? ` (${age})` : ""}` : "—"}</dd></div>
                    <div><dt>Blood type</dt><dd>{selected.bloodType || "—"}</dd></div>
                    <div><dt>Allergies</dt><dd>{selected.allergies || "—"}</dd></div>
                    <div><dt>Medical conditions</dt><dd>{selected.conditions || "—"}</dd></div>
                    <div><dt>Medications</dt><dd>{selected.medications || "—"}</dd></div>
                    <div><dt>Emergency contact</dt><dd>{selected.emergencyName || selected.emergencyPhone ? `${selected.emergencyName}${selected.emergencyName && selected.emergencyPhone ? " · " : ""}${selected.emergencyPhone}` : "—"}</dd></div>
                    <div className="kv-wide"><dt>Notes</dt><dd>{selected.medicalNotes || "—"}</dd></div>
                  </dl>
                </section>

                <section className="panel detail-panel" id="vitals">
                  <div className="panel-heading">
                    <div><h2>Fitness &amp; vital records</h2><p>Measurements over time, newest first.</p></div>
                    <button className="secondary-button small-button" type="button" onClick={() => openModal({ type: "vital" })}><Plus size={14} />Add record</button>
                  </div>
                  {athleteVitals.length === 0 ? (
                    <div className="empty-state"><HeartPulse size={18} /> No measurements yet. Add weight, body fat %, BMI, body measurements, resting heart rate or blood pressure.</div>
                  ) : (
                    <>
                    <div className="vital-summary">
                      <div className="vital-tile"><span>BMI</span><strong>{bmiTrend.latest ?? "—"}</strong><em>{bmiCategory(bmiTrend.latest, age)}</em><small>{bmiTrend.note}</small></div>
                      <div className="vital-tile"><span>Body fat</span><strong>{fatTrend.latest !== null ? `${fatTrend.latest}%` : "—"}</strong><small>{fatTrend.note}</small></div>
                      <div className="vital-tile"><span>Weight</span><strong>{weightTrend.latest !== null ? `${weightTrend.latest} kg` : "—"}</strong><small>{weightTrend.note}</small></div>
                    </div>
                    <div className="participant-table-wrap">
                      <table className="participant-table">
                        <thead><tr><th>DATE</th><th>HEIGHT</th><th>WEIGHT</th><th>BMI</th><th>BODY FAT</th><th>MEASUREMENTS (CM)</th><th>RESTING HR</th><th>BLOOD PRESSURE</th><th>NOTES</th><th><span className="sr-only">Actions</span></th></tr></thead>
                        <tbody>{athleteVitals.map((record) => (
                          <tr key={record.id}>
                            <td>{formatDateYear(record.recordedOn)}</td>
                            <td>{record.heightCm !== null ? `${record.heightCm} cm` : "—"}</td>
                            <td>{record.weightKg !== null ? `${record.weightKg} kg` : "—"}</td>
                            <td>{bmiOf(record) ?? "—"}</td>
                            <td>{record.bodyFatPct !== null ? `${record.bodyFatPct}%` : "—"}</td>
                            <td className="cell-wrap">{[["Waist", record.waistCm], ["Hip", record.hipCm], ["Chest", record.chestCm], ["Arm", record.armCm], ["Thigh", record.thighCm]].filter(([, value]) => value !== null).map(([label, value]) => `${label} ${value}`).join(" · ") || "—"}</td>
                            <td>{record.restingHeartRate !== null ? `${record.restingHeartRate} bpm` : "—"}</td>
                            <td>{record.systolic !== null && record.diastolic !== null ? `${record.systolic}/${record.diastolic}` : "—"}</td>
                            <td className="cell-wrap">{record.notes || "—"}</td>
                            <td><button className="row-delete" type="button" aria-label={`Delete record from ${formatDateYear(record.recordedOn)}`} onClick={() => deleteVital(record)}>Delete</button></td>
                          </tr>
                        ))}</tbody>
                      </table>
                    </div>
                    </>
                  )}
                </section>

                <section className="panel detail-panel" id="attendance">
                  <div className="panel-heading">
                    <div><h2>Attendance &amp; regularity</h2><p>{history.length === 0 ? "No attendance recorded yet." : `${regularity(rate)} · ${presentCount} present, ${absentCount} absent, ${excusedCount} excused`}</p></div>
                  </div>
                  {history.length > 0 && (
                    <>
                      <div className="participant-table-wrap">
                        <table className="participant-table">
                          <thead><tr><th>DATE</th><th>SESSION</th><th>CAMP</th><th>STATUS</th></tr></thead>
                          <tbody>{shownHistory.map((item) => (
                            <tr key={`${item.sessionId}-${item.participantId}`}>
                              <td>{formatDateYear(item.session.date)}</td>
                              <td>{item.session.title}</td>
                              <td>{campById.get(item.session.campId) ? <Link className="inline-link" href={`/camps?id=${item.session.campId}`}>{campById.get(item.session.campId)?.name}</Link> : "—"}</td>
                              <td><span className={`attend-badge attend-${item.status}`}>{item.status === "present" ? "Present" : item.status === "absent" ? "Absent" : "Excused"}</span></td>
                            </tr>
                          ))}</tbody>
                        </table>
                      </div>
                      {history.length > 8 && (
                        <div className="panel-footer"><span>Showing {shownHistory.length} of {history.length} sessions</span><button className="text-link" type="button" onClick={() => setShowAllHistory(!showAllHistory)}>{showAllHistory ? "Show fewer" : "Show all"} <ArrowRight size={15} /></button></div>
                      )}
                    </>
                  )}
                </section>

                <article className="client-print-report">
                  <header className="client-report-header">
                    <div><p>STRIDE MANAGEMENT PORTAL</p><h1>Client Progress Report</h1></div>
                    <span>Generated {formatDateYear(today)}</span>
                  </header>
                  <section className="client-report-section">
                    <h2>Client overview</h2>
                    <dl className="client-report-profile">
                      <div><dt>Client</dt><dd>{fullName(selected)}</dd></div>
                      <div><dt>Age</dt><dd>{age === null ? "—" : `${age} years`}</dd></div>
                      <div><dt>Primary camp</dt><dd>{primaryCamp?.name ?? "No active primary camp"}</dd></div>
                      <div><dt>Camp membership</dt><dd>{primaryRegistration?.membershipStatus ?? "Inactive / unassigned"}</dd></div>
                    </dl>
                  </section>
                  <section className="client-report-section client-report-summary">
                    <h2>Summary</h2>
                    <div className="client-report-metrics">
                      <div><span>Attendance</span><strong>{rate === null ? "No records" : `${rate}% present`}</strong><small>{presentCount} present · {absentCount} absent · {excusedCount} excused</small></div>
                      <div><span>Monthly payments</span><strong>{formatMoney(monthlyPaidTotal)} paid</strong><small>{paidMonthlyPayments.length} paid · {dueMonthlyPayments.length} unpaid/expired ({formatMoney(monthlyDueTotal)} due)</small></div>
                      <div><span>Camp payments</span><strong>{formatMoney(totalPaid)} paid</strong><small>{outstanding > 0 ? `${formatMoney(outstanding)} outstanding` : "Nothing outstanding"}</small></div>
                      <div><span>Measurements</span><strong>{athleteVitals.length} records</strong><small>{measurementProgress((record) => record.weightKg, " kg")}</small></div>
                    </div>
                  </section>
                  <section className="client-report-section">
                    <h2>Monthly payment history</h2>
                    {athleteMonthlyPayments.length === 0 ? <p>No monthly payment records.</p> : (
                      <table>
                        <thead><tr><th>Month</th><th>Camp</th><th>Amount</th><th>Status</th><th>Paid on</th></tr></thead>
                        <tbody>{athleteMonthlyPayments.map((payment) => (
                          <tr key={payment.id}>
                            <td>{new Date(`${payment.billingMonth}T12:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" })}</td>
                            <td>{campById.get(payment.campId)?.name ?? "Camp"}</td>
                            <td>{payment.status === "waived" ? "Waived" : formatMoney(payment.amount)}</td>
                            <td>{payment.status[0].toUpperCase() + payment.status.slice(1)}</td>
                            <td>{payment.paidAt ? formatDateYear(payment.paidAt) : "—"}</td>
                          </tr>
                        ))}</tbody>
                      </table>
                    )}
                  </section>
                  <section className="client-report-section">
                    <h2>Camp payment history</h2>
                    {athleteRegs.length === 0 ? <p>No camp payment records.</p> : (
                      <table>
                        <thead><tr><th>Camp</th><th>Amount</th><th>Status</th><th>Paid on</th><th>Method</th></tr></thead>
                        <tbody>{athleteRegs.map((registration) => (
                          <tr key={registration.id}>
                            <td>{campById.get(registration.campId)?.name ?? "Camp"}</td>
                            <td>{registration.amount > 0 ? formatMoney(registration.amount) : "Free"}</td>
                            <td>{paymentView(registration).label}</td>
                            <td>{registration.paidOn ? formatDateYear(registration.paidOn) : "—"}</td>
                            <td>{registration.paymentMethod || "—"}</td>
                          </tr>
                        ))}</tbody>
                      </table>
                    )}
                  </section>
                  <section className="client-report-section">
                    <h2>Attendance history</h2>
                    {history.length === 0 ? <p>No attendance records.</p> : (
                      <table>
                        <thead><tr><th>Date</th><th>Session</th><th>Camp</th><th>Status</th></tr></thead>
                        <tbody>{history.map((item) => (
                          <tr key={`${item.sessionId}-${item.participantId}`}>
                            <td>{formatDateYear(item.session.date)}</td>
                            <td>{item.session.title}</td>
                            <td>{campById.get(item.session.campId)?.name ?? "—"}</td>
                            <td>{item.status[0].toUpperCase() + item.status.slice(1)}</td>
                          </tr>
                        ))}</tbody>
                      </table>
                    )}
                  </section>
                  <section className="client-report-section">
                    <h2>Fitness measurements</h2>
                    <p className="client-report-progress">
                      Weight: {measurementProgress((record) => record.weightKg, " kg")}<br />
                      BMI: {measurementProgress(bmiOf, "")}<br />
                      Body fat: {measurementProgress((record) => record.bodyFatPct, "%", " pts")}
                    </p>
                    {athleteVitals.length === 0 ? <p>No fitness measurements recorded.</p> : (
                      <table>
                        <thead><tr><th>Date</th><th>Height</th><th>Weight</th><th>BMI</th><th>Body fat</th><th>Waist / hip / chest</th><th>Arm / thigh</th><th>Resting HR</th><th>Blood pressure</th></tr></thead>
                        <tbody>{athleteVitals.map((record) => (
                          <tr key={record.id}>
                            <td>{formatDateYear(record.recordedOn)}</td>
                            <td>{record.heightCm !== null ? `${record.heightCm} cm` : "—"}</td>
                            <td>{record.weightKg !== null ? `${record.weightKg} kg` : "—"}</td>
                            <td>{bmiOf(record) ?? "—"}</td>
                            <td>{record.bodyFatPct !== null ? `${record.bodyFatPct}%` : "—"}</td>
                            <td>{[record.waistCm, record.hipCm, record.chestCm].map((value) => value === null ? "—" : `${value} cm`).join(" / ")}</td>
                            <td>{[record.armCm, record.thighCm].map((value) => value === null ? "—" : `${value} cm`).join(" / ")}</td>
                            <td>{record.restingHeartRate !== null ? `${record.restingHeartRate} bpm` : "—"}</td>
                            <td>{record.systolic !== null && record.diastolic !== null ? `${record.systolic}/${record.diastolic}` : "—"}</td>
                          </tr>
                        ))}</tbody>
                      </table>
                    )}
                  </section>
                  <footer>Confidential client report · Share only with authorized people.</footer>
                </article>
              </>
            )}
          </div>
        </div>
      </div>

      {modal?.type === "bulk-transfer" && (
        <div className="modal-backdrop" onMouseDown={backdropClose}>
          <section aria-labelledby="bulk-transfer-title" aria-modal="true" className="camp-modal" role="dialog">
            <div className="modal-heading"><div><h2 id="bulk-transfer-title">Move clients to another camp</h2><p>{selectedParticipantIds.length} selected{filterCamp ? ` from ${filterCamp.name}` : ""} · previous camp history is retained.</p></div><button className="icon-button" aria-label="Close dialog" onClick={closeModal} type="button"><X size={19} /></button></div>
            <form className="camp-form" onSubmit={saveBulkTransfer}>
              <label>Destination camp
                <select defaultValue="" name="campId" required>
                  <option value="" disabled>Choose a camp</option>
                  {camps.filter((camp) => !camp.archivedAt && camp.endDate >= today && selectedParticipantIds.every((id) =>
                    !regs.some((registration) => registration.participantId === id && registration.isPrimary && registration.campId === camp.id),
                  )).map((camp) => <option key={camp.id} value={camp.id}>{camp.name} · {camp.location}</option>)}
                </select>
              </label>
              <label>Move effective date<input defaultValue={today} min={today} name="effectiveOn" required type="date" /></label>
              <p className="field-hint">Today moves clients now. Choose a future date to schedule the promotion after their first month. Attendance and payment history stay with the original camp.</p>
              <label>Reason <span className="optional-label">Optional</span><input maxLength={240} name="reason" placeholder="e.g. Family request" /></label>
              {!liveClient && <p className="camp-alert camp-alert-info">Sign in and apply the portal operations migration to use camp transfers.</p>}
              {!selectedCampPrimary && <p className="camp-alert" role="alert">For a filtered camp roster, every selected client must have that camp as their primary assignment.</p>}
              {formError && <p className="camp-alert" role="alert">{formError}</p>}
              <div className="modal-actions"><button className="secondary-button" onClick={closeModal} type="button">Cancel</button><button className="primary-button" disabled={saving || !liveClient || !selectedCampPrimary} type="submit">{saving ? "Saving…" : "Confirm move"}</button></div>
            </form>
          </section>
        </div>
      )}

      {modal?.type === "bulk-membership" && (
        <div className="modal-backdrop" onMouseDown={backdropClose}>
          <section aria-labelledby="bulk-membership-title" aria-modal="true" className="camp-modal" role="dialog">
            <div className="modal-heading"><div><h2 id="bulk-membership-title">Update membership</h2><p>{selectedParticipantIds.length} selected · change applies to each client’s primary camp.</p></div><button className="icon-button" aria-label="Close dialog" onClick={closeModal} type="button"><X size={19} /></button></div>
            <form className="camp-form" onSubmit={saveBulkMembership}>
              <label>Membership status<select defaultValue="active" name="status"><option value="active">Active</option><option value="paused">Paused</option><option value="inactive">Inactive</option></select></label>
              <label>Reason <span className="optional-label">Optional</span><input maxLength={240} name="reason" placeholder="Why is the status changing?" /></label>
              {!liveClient && <p className="camp-alert camp-alert-info">Sign in and apply the portal operations migration to use bulk membership updates.</p>}
              {!selectedHasPrimary && <p className="camp-alert" role="alert">Every selected client must have a primary camp assignment.</p>}
              {formError && <p className="camp-alert" role="alert">{formError}</p>}
              <div className="modal-actions"><button className="secondary-button" onClick={closeModal} type="button">Cancel</button><button className="primary-button" disabled={saving || !liveClient || !selectedHasPrimary} type="submit">{saving ? "Saving…" : "Update membership"}</button></div>
            </form>
          </section>
        </div>
      )}

      {modal?.type === "profile" && selected && (
        <div className="modal-backdrop" onMouseDown={backdropClose}>
          <section aria-labelledby="profile-title" aria-modal="true" className="camp-modal" role="dialog">
            <div className="modal-heading"><div><span className="modal-icon"><UserPlus size={18} /></span><h2 id="profile-title">Edit details</h2><p>Contact and guardian information.</p></div><button className="icon-button" aria-label="Close dialog" onClick={closeModal} type="button"><X size={19} /></button></div>
            <form className="camp-form" onSubmit={saveProfile}>
              <div className="form-row"><label>First name<input autoFocus defaultValue={selected.firstName} name="firstName" required maxLength={80} /></label><label>Last name <span className="optional-label">Optional</span><input defaultValue={selected.lastName} name="lastName" maxLength={80} /></label></div>
              <label>Date of birth<input defaultValue={selected.dateOfBirth} max={today} name="dateOfBirth" type="date" /></label>
              <label>Athlete email<input defaultValue={selected.email} name="email" type="email" /></label>
              <label>Athlete phone<input defaultValue={selected.phone} name="phone" type="tel" /></label>
              <div className="form-row"><label>Guardian name<input defaultValue={selected.guardianName} name="guardianName" /></label><label>Guardian email<input defaultValue={selected.guardianEmail} name="guardianEmail" type="email" /></label></div>
              {formError && <p className="camp-alert" role="alert">{formError}</p>}
              <div className="modal-actions"><button className="secondary-button" onClick={closeModal} type="button">Cancel</button><button className="primary-button" disabled={saving} type="submit">{saving ? "Saving…" : "Save changes"}</button></div>
            </form>
          </section>
        </div>
      )}

      {modal?.type === "billing" && selected && (
        <div className="modal-backdrop" onMouseDown={backdropClose}>
          <section aria-labelledby="billing-title" aria-modal="true" className="camp-modal" role="dialog">
            <div className="modal-heading"><div><span className="modal-icon"><Tag size={18} /></span><h2 id="billing-title">Monthly client rate</h2><p>{fullName(selected)} · affects future monthly charges only</p></div><button className="icon-button" aria-label="Close dialog" onClick={closeModal} type="button"><X size={19} /></button></div>
            <form className="camp-form" onSubmit={(event) => void saveBillingRate(event)}>
              <label>Monthly amount <span className="optional-label">Optional override</span><input autoFocus defaultValue={selected.monthlyFeeOverride ?? ""} min="0" name="monthlyFeeOverride" placeholder="Use primary camp price" step="0.01" type="number" /></label>
              <p className="field-hint">Leave blank to use the primary camp’s monthly price. Enter 0 for free enrollment or a lower amount for a discount.</p>
              <label>Reason <span className="optional-label">Required for an override</span><textarea defaultValue={selected.monthlyFeeReason} name="monthlyFeeReason" rows={2} /></label>
              {formError && <p className="camp-alert" role="alert">{formError}</p>}
              <div className="modal-actions"><button className="secondary-button" onClick={closeModal} type="button">Cancel</button><button className="primary-button" disabled={saving} type="submit">{saving ? "Saving…" : "Save monthly rate"}</button></div>
            </form>
          </section>
        </div>
      )}

      {modal?.type === "medical" && selected && (
        <div className="modal-backdrop" onMouseDown={backdropClose}>
          <section aria-labelledby="medical-title" aria-modal="true" className="camp-modal" role="dialog">
            <div className="modal-heading"><div><span className="modal-icon"><HeartPulse size={18} /></span><h2 id="medical-title">Medical profile</h2><p>{fullName(selected)}</p></div><button className="icon-button" aria-label="Close dialog" onClick={closeModal} type="button"><X size={19} /></button></div>
            <form className="camp-form" onSubmit={saveMedical}>
              <label>Blood type
                <select defaultValue={selected.bloodType} name="bloodType">
                  <option value="">Unknown</option>
                  {bloodTypes.map((type) => <option key={type} value={type}>{type}</option>)}
                </select>
              </label>
              <label>Allergies<textarea autoFocus defaultValue={selected.allergies} name="allergies" rows={2} placeholder="e.g. Peanuts, penicillin" /></label>
              <label>Medical conditions<textarea defaultValue={selected.conditions} name="conditions" rows={2} placeholder="e.g. Asthma" /></label>
              <label>Medications<textarea defaultValue={selected.medications} name="medications" rows={2} /></label>
              <div className="form-row"><label>Emergency contact<input defaultValue={selected.emergencyName} name="emergencyName" /></label><label>Emergency phone<input defaultValue={selected.emergencyPhone} name="emergencyPhone" type="tel" /></label></div>
              <label>Other notes<textarea defaultValue={selected.medicalNotes} name="medicalNotes" rows={3} /></label>
              {formError && <p className="camp-alert" role="alert">{formError}</p>}
              <div className="modal-actions"><button className="secondary-button" onClick={closeModal} type="button">Cancel</button><button className="primary-button" disabled={saving} type="submit">{saving ? "Saving…" : "Save profile"}</button></div>
            </form>
          </section>
        </div>
      )}

      {modal?.type === "vital" && selected && (
        <div className="modal-backdrop" onMouseDown={backdropClose}>
          <section aria-labelledby="vital-title" aria-modal="true" className="camp-modal" role="dialog">
            <div className="modal-heading"><div><span className="modal-icon"><HeartPulse size={18} /></span><h2 id="vital-title">Add a health record</h2><p>{fullName(selected)} — fill in what was measured.</p></div><button className="icon-button" aria-label="Close dialog" onClick={closeModal} type="button"><X size={19} /></button></div>
            <form className="camp-form" onSubmit={saveVital}>
              <label>Date<input defaultValue={today} max={today} name="recordedOn" type="date" required /></label>
              <div className="form-row"><label>Height (cm)<input autoFocus name="heightCm" type="number" step="0.1" min="30" max="260" /></label><label>Weight (kg)<input name="weightKg" type="number" step="0.1" min="5" max="400" /></label></div>
              <div className="form-row"><label>Body fat (%)<input name="bodyFatPct" type="number" step="0.1" min="1" max="70" /></label><label>BMI<input name="bmi" type="number" step="0.1" min="5" max="80" placeholder="Auto from height & weight" /></label></div>
              <p className="field-hint">Leave BMI blank to calculate it from height and weight (the latest known height is used if you don&apos;t enter one).</p>
              <div className="form-row"><label>Waist (cm)<input name="waistCm" type="number" step="0.1" min="20" max="250" /></label><label>Hip (cm)<input name="hipCm" type="number" step="0.1" min="20" max="250" /></label></div>
              <div className="form-row"><label>Chest (cm)<input name="chestCm" type="number" step="0.1" min="20" max="250" /></label><label>Arm (cm)<input name="armCm" type="number" step="0.1" min="5" max="100" /></label></div>
              <label>Thigh (cm)<input name="thighCm" type="number" step="0.1" min="10" max="150" /></label>
              <label>Resting heart rate (bpm)<input name="restingHeartRate" type="number" min="20" max="250" /></label>
              <div className="form-row"><label>Blood pressure — systolic<input name="systolic" type="number" min="50" max="260" /></label><label>Diastolic<input name="diastolic" type="number" min="30" max="160" /></label></div>
              <label>Notes<input name="notes" placeholder="Optional" maxLength={300} /></label>
              {formError && <p className="camp-alert" role="alert">{formError}</p>}
              <div className="modal-actions"><button className="secondary-button" onClick={closeModal} type="button">Cancel</button><button className="primary-button" disabled={saving} type="submit">{saving ? "Saving…" : <><Plus size={17} />Add record</>}</button></div>
            </form>
          </section>
        </div>
      )}

      {modal?.type === "payment" && paymentRegistration && paymentCamp && selected && (
        <div className="modal-backdrop" onMouseDown={backdropClose}>
          <section aria-labelledby="payment-title" aria-modal="true" className="camp-modal" role="dialog">
            <div className="modal-heading"><div><span className="modal-icon"><Tag size={18} /></span><h2 id="payment-title">Record payment</h2><p>{fullName(selected)} · {paymentCamp.name} ({formatMoney(paymentCamp.price)})</p></div><button className="icon-button" aria-label="Close dialog" onClick={closeModal} type="button"><X size={19} /></button></div>
            <form className="camp-form" onSubmit={savePayment}>
              <div className="form-row"><label>Amount paid<input autoFocus defaultValue={paymentRegistration.amount || paymentCamp.price} min="0" name="amount" step="0.01" type="number" required /></label><label>Payment date<input defaultValue={today} max={today} name="paidOn" type="date" required /></label></div>
              <label>Valid until<input defaultValue={paymentCamp.endDate >= today ? paymentCamp.endDate : today} name="expiresOn" type="date" required /></label>
              <p className="field-hint">After this date the athlete is removed from the camp automatically, until a new payment is recorded.</p>
              <div className="form-row">
                <label>Method<select defaultValue="Cash" name="paymentMethod">{paymentMethods.map((method) => <option key={method} value={method}>{method}</option>)}</select></label>
                <label>Reference (optional)<input name="paymentReference" maxLength={100} placeholder="Receipt or transfer no." /></label>
              </div>
              {formError && <p className="camp-alert" role="alert">{formError}</p>}
              <div className="modal-actions"><button className="secondary-button" onClick={closeModal} type="button">Cancel</button><button className="primary-button" disabled={saving} type="submit">{saving ? "Saving…" : "Confirm payment"}</button></div>
            </form>
          </section>
        </div>
      )}
    </AppShell>
  );
}

export default function ParticipantsPage() {
  return (
    <Suspense fallback={null}>
      <AthleteRecords />
    </Suspense>
  );
}
