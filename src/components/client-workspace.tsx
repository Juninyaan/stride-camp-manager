"use client";

import { useMemo, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { UserRound } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { ModuleHeading } from "@/components/module-heading";
import { useCampWorkspace } from "@/lib/use-camp-workspace";
import { fullName } from "@/lib/camp-model";

export type ClientWorkspaceSection = "general" | "roster" | "payments" | "attendance" | "measurements" | "medical";

type Props = {
  section: ClientWorkspaceSection;
  title: string;
  description: string;
  children: (content: { data: ReturnType<typeof useCampWorkspace>["data"]; participantId: string }) => ReactNode;
};

const tabs = (participantId: string, section: ClientWorkspaceSection) => [
  { label: "General information", href: `/participants?id=${participantId}`, active: section === "general" },
  { label: "Roster & camps", href: `/participants/roster?id=${participantId}`, active: section === "roster" },
  { label: "Payments", href: `/payments?participant=${participantId}`, active: section === "payments" },
  { label: "Attendance", href: `/participants/attendance?id=${participantId}`, active: section === "attendance" },
  { label: "Measurements", href: `/participants/measurements?id=${participantId}`, active: section === "measurements" },
  { label: "Medical & consent", href: `/participants/medical?id=${participantId}`, active: section === "medical" },
];

export function ClientWorkspace({ section, title, description, children }: Props) {
  const { data, loading, error } = useCampWorkspace();
  const router = useRouter();
  const participantId = useMemo(() => {
    if (typeof window === "undefined") return data.participants[0]?.id ?? "";
    return new URLSearchParams(window.location.search).get("id") ?? data.participants[0]?.id ?? "";
  }, [data.participants]);
  const participant = data.participants.find((item) => item.id === participantId) ?? data.participants[0];
  const activeParticipants = data.participants.filter((item) => !item.archivedAt);

  return (
    <AppShell active="clients" breadcrumb={participant ? `Clients / ${fullName(participant)} / ${title}` : `Clients / ${title}`} campCount={data.camps.length} athleteCount={activeParticipants.length} tabs={participant ? tabs(participant.id, section) : []}>
      <div className="dashboard-content module-page client-workspace-page">
        <ModuleHeading
          eyebrow="CLIENT WORKSPACE"
          title={title}
          description={description}
          actions={participant ? (
            <label className="camp-context-picker">Client
              <select value={participant.id} onChange={(event) => { router.push(`/participants/${section === "general" ? "" : section}?id=${event.target.value}`); }}>
                {activeParticipants.map((item) => <option key={item.id} value={item.id}>{fullName(item)}</option>)}
              </select>
            </label>
          ) : <UserRound size={18} />}
        />
        {error && <p className="camp-alert camp-alert-error" role="alert">{error}</p>}
        {loading ? <div className="panel empty-state">Loading client workspace…</div> : participant ? children({ data, participantId: participant.id }) : <div className="panel empty-state">No clients available.</div>}
        <p className="client-workspace-hint"><Link href={`/participants?id=${participant?.id ?? ""}`}>Open the client profile</Link> to edit core details. Each tab above is a separate workspace page.</p>
      </div>
    </AppShell>
  );
}
