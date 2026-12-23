"use client";

import { useEffect, useState } from "react";
import { FileText, Printer, ShieldCheck } from "lucide-react";
import { ClientWorkspace } from "@/components/client-workspace";
import { useSupabase } from "@/lib/supabase-context";
import { fullName, type Participant } from "@/lib/camp-model";
import { buildMedicalReportHtml, portalHealthQuestionLabels, type PortalMedicalIntake } from "@/lib/medical-report";

const medicalIntakeSelect = "id, full_legal_name, preferred_name, date_of_birth, phone, email, bootcamp_or_cohort, start_date, blood_type, occupation, emergency_contact_1_name, emergency_contact_1_phone, emergency_contact_1_relationship, emergency_contact_2_name, emergency_contact_2_phone, emergency_contact_2_relationship, health_answers, other_medical_conditions, consent_accepted, submitted_at, updated_at, medical_clearance_status, medical_clearance_notes, clearance_file_path, clearance_file_name, clearance_file_type, clearance_file_size_bytes, medically_fit_for_exercise, signature_file_path, signature_file_name, id_card_front_path, id_card_front_name, id_card_back_path, id_card_back_name, documents_submitted_at";

export default function ClientMedicalPage() {
  return <ClientWorkspace section="medical" title="Medical & consent" description="Keep safety information, emergency contacts, and the client’s consent context in a dedicated view.">
    {({ data, participantId }) => <MedicalRecord participant={data.participants.find((item) => item.id === participantId)} participantId={participantId} />}
  </ClientWorkspace>;
}

function MedicalRecord({ participant, participantId }: { participant: Participant | undefined; participantId: string }) {
  const { client, session } = useSupabase();
  const [intake, setIntake] = useState<PortalMedicalIntake | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    // Reset loading when the workspace has no authenticated client to query.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!client || !session || !participantId) { setLoading(false); return; }
    let current = true;
    setLoading(true);
    client.from("client_portal_medical_intakes").select(medicalIntakeSelect).eq("participant_id", participantId).maybeSingle()
      .then(({ data, error: queryError }) => {
        if (!current) return;
        if (queryError) setError(`Could not load the medical intake: ${queryError.message}`);
        setIntake((data as PortalMedicalIntake | null) ?? null);
        setLoading(false);
      });
    return () => { current = false; };
  }, [client, participantId, session]);

  async function downloadReport() {
    if (!client || !intake || !participant) return;
    const reportWindow = window.open("", "_blank");
    if (!reportWindow) { setError("Allow pop-ups to open the medical report."); return; }
    let signatureUrl = "";
    let clearanceUrl = "";
    if (intake.signature_file_path) {
      const result = await client.storage.from("client-medical-documents").createSignedUrl(intake.signature_file_path, 600);
      if (!result.error) signatureUrl = result.data.signedUrl;
    }
    if (intake.clearance_file_path) {
      const result = await client.storage.from("medical-clearance").createSignedUrl(intake.clearance_file_path, 600);
      if (!result.error) clearanceUrl = result.data.signedUrl;
    }
    reportWindow.document.write(buildMedicalReportHtml(intake, participant, signatureUrl, clearanceUrl));
    reportWindow.document.close();
  }

  if (!participant) return <div className="panel empty-state">No client selected.</div>;
  return <>
    <section className="panel client-detail-page-panel portal-medical-workspace-panel">
      <div className="panel-heading"><div><p className="eyebrow">EXTENDED MEDICAL PROFILE</p><h2>{fullName(participant)}</h2><p>Private medical and consent information for authorized staff use.</p></div><div className="panel-heading-actions"><ShieldCheck size={18} />{intake && <button className="primary-button small-button" onClick={() => void downloadReport()} type="button"><Printer size={14} />Download consent medical report (PDF)</button>}</div></div>
      {error && <p className="camp-alert camp-alert-error" role="alert">{error}</p>}
      {loading ? <div className="empty-state">Loading extended medical profile…</div> : !intake ? <div className="empty-state">This client has not submitted the portal medical intake yet.</div> : <>
        <div className="portal-intake-staff-grid"><div><span>Legal name</span><strong>{intake.full_legal_name || "—"}</strong></div><div><span>Preferred name</span><strong>{intake.preferred_name || "—"}</strong></div><div><span>Date of birth</span><strong>{intake.date_of_birth || "—"}</strong></div><div><span>Phone / email</span><strong>{[intake.phone, intake.email].filter(Boolean).join(" · ") || "—"}</strong></div><div><span>Bootcamp / cohort</span><strong>{intake.bootcamp_or_cohort || "—"}</strong></div><div><span>Start date</span><strong>{intake.start_date || "—"}</strong></div><div><span>Blood type</span><strong>{intake.blood_type || "—"}</strong></div><div><span>Occupation</span><strong>{intake.occupation || "—"}</strong></div></div>
        <div className="portal-intake-staff-contacts"><div><h3>Emergency contact 1</h3><p>{[intake.emergency_contact_1_name, intake.emergency_contact_1_phone, intake.emergency_contact_1_relationship].filter(Boolean).join(" · ") || "—"}</p></div><div><h3>Emergency contact 2</h3><p>{[intake.emergency_contact_2_name, intake.emergency_contact_2_phone, intake.emergency_contact_2_relationship].filter(Boolean).join(" · ") || "Not provided"}</p></div></div>
        <div className="portal-intake-health-review"><h3>Health questions</h3>{Object.entries(portalHealthQuestionLabels).map(([key, label]) => <div key={key}><span>{label}</span><strong>{intake.health_answers?.[key] === "yes" ? "Yes" : intake.health_answers?.[key] === "no" ? "No" : "Not answered"}</strong>{intake.health_answers?.[`${key}_details`] && <p>{intake.health_answers[`${key}_details`]}</p>}</div>)}</div>
        <div className="portal-intake-other"><h3>Consent and medical notes</h3><p>{intake.other_medical_conditions || "No other medical conditions recorded."}</p><small>{intake.consent_accepted ? `Consent accepted · submitted ${intake.submitted_at ? new Date(intake.submitted_at).toLocaleDateString() : "—"}` : "Consent not accepted"}</small></div>
        <div className="portal-medical-status-strip"><span>Medical clearance</span><strong>{intake.medical_clearance_status}</strong><span>Fit for exercise</span><strong>{intake.medically_fit_for_exercise ? "Yes" : "No"}</strong><span>Documents</span><strong>{intake.documents_submitted_at ? "Submitted" : "Not submitted"}</strong></div>
      </>}
    </section>
    <section className="panel client-page-callout"><FileText size={18} /><div><strong>Consent medical report</strong><span>Download the complete medical intake, health answers, consent agreement, signature status, and clearance status as a print-ready PDF.</span></div>{intake && <button className="secondary-button small-button" onClick={() => void downloadReport()} type="button"><Printer size={14} />Download report</button>}</section>
    <p className="client-workspace-hint">Use General information above only when you need to edit the client’s core profile details.</p>
  </>;
}
