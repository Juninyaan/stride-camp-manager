import { medicalConsentAgreement } from "@/lib/medical-consent";
import { fullName, type Participant } from "@/lib/camp-model";

export type PortalMedicalIntake = {
  id: string;
  full_legal_name: string;
  preferred_name: string | null;
  date_of_birth: string | null;
  phone: string | null;
  email: string | null;
  bootcamp_or_cohort: string | null;
  start_date: string | null;
  blood_type: string | null;
  occupation: string | null;
  emergency_contact_1_name: string;
  emergency_contact_1_phone: string;
  emergency_contact_1_relationship: string | null;
  emergency_contact_2_name: string | null;
  emergency_contact_2_phone: string | null;
  emergency_contact_2_relationship: string | null;
  health_answers: Record<string, string>;
  other_medical_conditions: string | null;
  consent_accepted: boolean;
  submitted_at: string | null;
  updated_at: string;
  medical_clearance_status: "not_required" | "required" | "submitted" | "approved" | "rejected";
  medical_clearance_notes: string | null;
  clearance_file_path: string | null;
  clearance_file_name: string | null;
  clearance_file_type: string | null;
  clearance_file_size_bytes: number | null;
  medically_fit_for_exercise: boolean;
  signature_file_path: string | null;
  signature_file_name: string | null;
  id_card_front_path: string | null;
  id_card_front_name: string | null;
  id_card_back_path: string | null;
  id_card_back_name: string | null;
  documents_submitted_at: string | null;
};

export const portalHealthQuestionLabels: Record<string, string> = {
  chest_pain: "Chest pain or pressure during exercise",
  dizziness: "Unexplained dizziness, fainting, or blackout during exercise",
  breathing: "Breathing problems or asthma",
  surgery: "Surgery or major injury in the past six months",
  conditions: "Blood pressure, cholesterol, diabetes, or heart-related condition",
  family_history: "Family history of heart disease or chronic disease",
  allergies: "Allergies or allergic reactions",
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
    body { color: #202923; background: #fff; font-size: 10.5pt; }
    .brand { padding: 0; border: 0; background: transparent; color: #936d13; font-size: 10pt; }
    h1 { margin-bottom: 8px; color: #1c2922; font-size: 27pt; letter-spacing: -.025em; }
    .meta { padding-bottom: 14px; border-bottom: 2px solid #d7bd67; color: #68746c; }
    h2 { margin-top: 24px; padding-bottom: 7px; color: #936d13; font-size: 10pt; }
    .grid { gap: 8px 14px; }
    .field, table, .status { background: #fff; }
    .field { padding: 9px 11px; border-color: #dfe5df; border-radius: 6px; }
    .field b { color: #718078; }
    table { border: 1px solid #dfe5df; border-radius: 6px; }
    th { padding: 8px 10px; background: #f4efdd; color: #725513; font-size: 8pt; letter-spacing: .06em; text-align: left; text-transform: uppercase; }
    .field, td { border-color: #dfe5df; }
    td { padding: 9px 10px; }
    td:first-child { color: #34483b; }
    td:nth-child(2) { color: #202923; }
    .status { padding: 13px; border-color: #d7bd67; border-radius: 6px; }
    .signature { border-color: #d7bd67; }
    .footer { margin-top: 26px; border-color: #dfe5df; color: #78847c; }
    .no-print { display: none; }
  }
</style>`);

export function buildMedicalReportHtml(intake: PortalMedicalIntake, participant: Participant, signatureUrl: string, clearanceUrl: string) {
  const answers = Object.entries(portalHealthQuestionLabels).map(([key, label]) => {
    const answer = intake.health_answers?.[key] === "yes" ? "Yes" : intake.health_answers?.[key] === "no" ? "No" : "Not answered";
    const details = intake.health_answers?.[`${key}_details`];
    return `<tr><td>${escapeReportHtml(label)}</td><td><b>${answer}</b>${details ? `<br><small>${escapeReportHtml(details)}</small>` : ""}</td></tr>`;
  }).join("");
  const report = `<!doctype html><html><head><meta charset="utf-8"><title>Stride Medical Report - ${escapeReportHtml(fullName(participant))}</title><style>@page{size:A4;margin:18mm}body{font-family:Arial,sans-serif;color:#202020;line-height:1.45;font-size:12px}h1{font-size:24px;margin:0 0 4px}h2{font-size:15px;border-bottom:1px solid #bbb;padding-bottom:5px;margin:22px 0 10px}.brand{font-weight:700;color:#a47a00;letter-spacing:.08em;text-transform:uppercase}.meta{color:#555;margin-bottom:18px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:8px 24px}.field{border-bottom:1px solid #ddd;padding:5px 0}.field b{display:block;font-size:10px;color:#666;text-transform:uppercase}table{width:100%;border-collapse:collapse}th{padding:7px;background:#f3f0e7;color:#725513;font-size:10px;text-align:left;text-transform:uppercase}td{border-bottom:1px solid #ddd;padding:7px;vertical-align:top}td:first-child{width:68%;font-weight:600}.status{padding:8px;background:#f3f0e7;border:1px solid #d5bf70}.signature{max-width:280px;max-height:110px;border:1px solid #aaa;margin-top:8px}.footer{margin-top:30px;font-size:10px;color:#666;border-top:1px solid #ccc;padding-top:8px}.no-print{margin-top:20px;padding:10px 16px}@media print{.no-print{display:none}}</style></head><body><div class="brand">Stride Camp Manager</div><h1>Medical &amp; Consent Report</h1><div class="meta">Prepared for official use · Generated ${escapeReportHtml(new Date().toLocaleString())}</div><div class="grid"><div class="field"><b>Full legal name</b>${escapeReportHtml(intake.full_legal_name)}</div><div class="field"><b>Preferred name</b>${escapeReportHtml(intake.preferred_name)}</div><div class="field"><b>Date of birth</b>${escapeReportHtml(intake.date_of_birth)}</div><div class="field"><b>Phone</b>${escapeReportHtml(intake.phone || participant.phone)}</div><div class="field"><b>Email</b>${escapeReportHtml(intake.email || participant.email)}</div><div class="field"><b>Blood type</b>${escapeReportHtml(intake.blood_type)}</div><div class="field"><b>Occupation</b>${escapeReportHtml(intake.occupation)}</div><div class="field"><b>Camp / cohort</b>${escapeReportHtml(intake.bootcamp_or_cohort)}</div></div><h2>Emergency contacts</h2><div class="grid"><div class="field"><b>Primary contact</b>${escapeReportHtml([intake.emergency_contact_1_name, intake.emergency_contact_1_phone, intake.emergency_contact_1_relationship].filter(Boolean).join(" · "))}</div><div class="field"><b>Secondary contact</b>${escapeReportHtml([intake.emergency_contact_2_name, intake.emergency_contact_2_phone, intake.emergency_contact_2_relationship].filter(Boolean).join(" · "))}</div></div><h2>Medical information</h2><table><thead><tr><th>Health screening question</th><th>Client response</th></tr></thead><tbody>${answers}</tbody></table><div class="field"><b>Other medical conditions</b>${escapeReportHtml(intake.other_medical_conditions || "None recorded")}</div><h2>Consent and staff review</h2><div class="status"><b>Consent accepted:</b> ${intake.consent_accepted ? "Yes" : "No"}<br><b>Submitted:</b> ${escapeReportHtml(intake.submitted_at)}<br><b>Medical clearance:</b> ${escapeReportHtml(intake.medical_clearance_status)}<br><b>Medically fit for exercise:</b> ${intake.medically_fit_for_exercise ? "Yes" : "No"}${intake.medical_clearance_notes ? `<br><b>Review note:</b> ${escapeReportHtml(intake.medical_clearance_notes)}` : ""}</div><h2>Digital signature</h2>${signatureUrl ? `<img class="signature" src="${escapeReportHtml(signatureUrl)}" alt="Client digital signature">` : "<p>Signature image is not available.</p>"}<p><b>Consent documents:</b> ${intake.documents_submitted_at ? `Submitted ${escapeReportHtml(intake.documents_submitted_at)}. ID documents are retained securely by Stride Camp Manager.` : "Not submitted."}</p>${clearanceUrl ? `<p><b>Doctor clearance letter:</b> <a href="${escapeReportHtml(clearanceUrl)}">Open attached letter</a></p>` : ""}<div class="footer">Client medical information agreement: ${escapeReportHtml(medicalConsentAgreement)}<br><br>Confidential personal and medical information. Handle securely.</div><button class="no-print" onclick="window.print()">Print / Save as PDF</button></body></html>`;
  return enhanceMedicalReportHtml(report);
}
