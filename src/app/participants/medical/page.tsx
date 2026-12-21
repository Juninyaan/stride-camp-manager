"use client";

import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { ClientWorkspace } from "@/components/client-workspace";
import { fullName } from "@/lib/camp-model";

export default function ClientMedicalPage() {
  return <ClientWorkspace section="medical" title="Medical & consent" description="Keep safety information, emergency contacts, and the client’s consent context in a dedicated view.">
    {({ data, participantId }) => { const participant = data.participants.find((item) => item.id === participantId); if (!participant) return null; return <section className="panel client-detail-page-panel"><div className="panel-heading"><div><p className="eyebrow">SAFETY RECORD</p><h2>{fullName(participant)}</h2><p>Private information for authorized staff use.</p></div><ShieldCheck size={18} /></div><dl className="kv-grid"><div><dt>Blood type</dt><dd>{participant.bloodType || "Not recorded"}</dd></div><div><dt>Allergies</dt><dd>{participant.allergies || "None recorded"}</dd></div><div><dt>Medical conditions</dt><dd>{participant.conditions || "None recorded"}</dd></div><div><dt>Medications</dt><dd>{participant.medications || "None recorded"}</dd></div><div><dt>Emergency contact</dt><dd>{[participant.emergencyName, participant.emergencyPhone].filter(Boolean).join(" · ") || "Not recorded"}</dd></div><div><dt>Medical notes</dt><dd>{participant.medicalNotes || "No notes recorded"}</dd></div></dl><div className="client-page-callout"><strong>Consent and portal documents</strong><span>Open the general profile to review or update the client’s portal medical intake and consent documents.</span><Link className="secondary-button small-button" href={`/participants?id=${participant.id}`}>Open profile</Link></div></section>; }}
  </ClientWorkspace>;
}
