"use client";

import Link from "next/link";
import { CalendarDays, Users } from "lucide-react";
import { ClientWorkspace } from "@/components/client-workspace";
import { formatDateYear, formatMoney, registrationView } from "@/lib/camp-model";

export default function ClientRosterPage() {
  return <ClientWorkspace section="roster" title="Roster & camps" description="See every camp this client belongs to, their membership status, and the payment state attached to each registration.">
    {({ data, participantId }) => {
      const registrations = data.registrations.filter((item) => item.participantId === participantId);
      return <section className="panel client-detail-page-panel"><div className="panel-heading"><div><p className="eyebrow">CLIENT MEMBERSHIP</p><h2>Camp roster</h2><p>Camp membership history stays connected to the client record.</p></div><Users size={18} /></div>
        {registrations.length === 0 ? <div className="empty-state">This client is not registered in a camp yet.</div> : <div className="client-detail-list">{registrations.map((registration) => { const camp = data.camps.find((item) => item.id === registration.campId); const view = registrationView(registration, camp, new Date().toISOString().slice(0, 10)); return <article className="client-detail-row" key={registration.id}><div><strong>{camp?.name ?? "Camp"}</strong><span><CalendarDays size={13} />{camp ? `${formatDateYear(camp.startDate)} – ${formatDateYear(camp.endDate)}` : "Camp details unavailable"}</span></div><div><strong>{view.label}</strong><span>{formatMoney(registration.amount)} · {registration.paymentStatus}</span></div><Link className="secondary-button small-button" href={`/camps?id=${registration.campId}`}>Open camp</Link></article>; })}</div>}
      </section>;
    }}
  </ClientWorkspace>;
}
