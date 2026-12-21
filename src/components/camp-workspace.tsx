"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CalendarDays } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { ModuleHeading } from "@/components/module-heading";
import { useSupabase } from "@/lib/supabase-context";
import { loadCampData, seedData, type Camp, type CampData } from "@/lib/camp-model";

export type CampWorkspaceSection = "overview" | "sessions" | "attendance";
export type CampWorkspaceContent = { data: CampData; camp: Camp };

type Props = {
  section: CampWorkspaceSection;
  title: string;
  description: string;
  children: (content: CampWorkspaceContent) => ReactNode;
  allowAllCamps?: boolean;
};

const sectionTabs = (campId: string, active: CampWorkspaceSection) => [
  { label: "Overview", href: `/camps?id=${campId}`, active: active === "overview" },
  { label: "Sessions & calendar", href: "/camps/sessions", active: active === "sessions" },
  { label: "Attendance", href: "/camps/attendance?camp=all", active: active === "attendance" },
];

export function CampWorkspace({ section, title, description, children, allowAllCamps = false }: Props) {
  const { client, session } = useSupabase();
  const router = useRouter();
  const liveClient = client && session ? client : null;
  const searchParams = useSearchParams();
  const requestedCampId = searchParams.get("camp") ?? searchParams.get("id") ?? "";
  const [data, setData] = useState<CampData>(() => seedData());
  const [loading, setLoading] = useState(Boolean(liveClient));
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!liveClient) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setData(await loadCampData(liveClient));
      setError("");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Could not load camp data.");
    } finally {
      setLoading(false);
    }
  }, [liveClient]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const activeCamps = useMemo(() => data.camps.filter((item) => !item.archivedAt), [data.camps]);
  const allCampsEnabled = allowAllCamps || section === "attendance";
  const allCampsSelected = allCampsEnabled && (!requestedCampId || requestedCampId === "all");
  const camp = data.camps.find((item) => item.id === requestedCampId) ?? activeCamps[0] ?? data.camps[0];
  const tabs = camp ? sectionTabs(camp.id, section).map((tab) => allCampsEnabled && tab.label === "Attendance" ? { ...tab, href: "/camps/attendance?camp=all" } : tab) : [];

  return (
    <AppShell
      active="camps"
      breadcrumb={camp ? `Camps / ${allCampsSelected ? "All camps" : camp.name} / ${title}` : `Camps / ${title}`}
      campCount={activeCamps.length}
      athleteCount={data.participants.filter((item) => !item.archivedAt).length}
      tabs={tabs}
    >
      <div className="dashboard-content module-page camp-workspace-page">
        <ModuleHeading
          eyebrow="CAMP WORKSPACE"
          title={title}
          description={description}
            actions={camp && activeCamps.length > 1 ? (
            <label className="camp-context-picker">Camp
              <select value={allCampsSelected ? "all" : camp.id} onChange={(event) => { router.push(`/camps/${section === "overview" ? "" : `${section}?`}camp=${event.target.value}`); }}>
                {allCampsEnabled && <option value="all">All camps</option>}
                {activeCamps.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
          ) : <CalendarDays size={18} className="camp-workspace-icon" />}
        />
        {error && <p className="camp-alert camp-alert-error" role="alert">{error}</p>}
        {loading ? <div className="panel empty-state camp-workspace-loading">Loading camp workspace…</div> : camp ? children({ data, camp }) : <div className="panel empty-state">No camps available. Create a camp to begin.</div>}
      </div>
    </AppShell>
  );
}
