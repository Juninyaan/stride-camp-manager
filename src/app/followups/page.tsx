"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Clock3, MessageCircle, Search, ShieldAlert, UserRound } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { ModuleHeading } from "@/components/module-heading";
import { useSupabase } from "@/lib/supabase-context";

type ContactStatus = "not_contacted" | "messaged" | "responded" | "unresponsive";
type ClientStatus = "unknown" | "sick" | "out_of_town" | "personal_issue" | "injured" | "work_or_family" | "other" | "resolved";
type Followup = {
  id: string; session_id: string; participant_id: string; contact_status: ContactStatus; client_status: ClientStatus;
  notes: string; last_contacted_at: string | null; client_updated_at: string | null; updated_at: string;
  sessions?: { title?: string; starts_at?: string; camps?: { name?: string } | null } | null;
  participants?: { first_name?: string; last_name?: string | null; phone?: string | null } | null;
};

const contactLabels: Record<ContactStatus, string> = { not_contacted: "Not contacted", messaged: "Message sent", responded: "Client responded", unresponsive: "Unresponsive" };
const clientLabels: Record<ClientStatus, string> = { unknown: "No update yet", sick: "Sick", out_of_town: "Out of town", personal_issue: "Personal issue", injured: "Injured", work_or_family: "Work / family", other: "Other", resolved: "Resolved" };
const dateTime = (value?: string | null) => value ? new Date(value).toLocaleString(undefined, { day: "2-digit", month: "short", hour: "numeric", minute: "2-digit" }) : "—";

export default function FollowupsPage() {
  const { client } = useSupabase();
  const [items, setItems] = useState<Followup[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Pick<Followup, "contact_status" | "client_status" | "notes">>>({});
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | ContactStatus>("all");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    if (!client) return;
    setLoading(true); setError("");
    const result = await client.from("attendance_followups").select("id, session_id, participant_id, contact_status, client_status, notes, last_contacted_at, client_updated_at, updated_at, sessions(title, starts_at, camps(name)), participants(first_name, last_name, phone)").order("updated_at", { ascending: false });
    if (result.error) { setError(`Could not load attendance follow-ups: ${result.error.message}`); setLoading(false); return; }
    const rows = (result.data ?? []) as unknown as Followup[];
    setItems(rows);
    setDrafts(Object.fromEntries(rows.map((item) => [item.id, { contact_status: item.contact_status, client_status: item.client_status, notes: item.notes }])));
    setLoading(false);
  }, [client]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const visible = useMemo(() => items.filter((item) => {
    const name = [item.participants?.first_name, item.participants?.last_name].filter(Boolean).join(" ").toLowerCase();
    return (filter === "all" || item.contact_status === filter) && (!search.trim() || name.includes(search.toLowerCase()) || item.sessions?.title?.toLowerCase().includes(search.toLowerCase()));
  }), [filter, items, search]);
  const counts = { open: items.filter((item) => item.contact_status !== "responded" && item.client_status !== "resolved").length, responded: items.filter((item) => item.contact_status === "responded").length, unresponsive: items.filter((item) => item.contact_status === "unresponsive").length };

  async function save(item: Followup) {
    if (!client) return;
    const draft = drafts[item.id] ?? item;
    setSaving(item.id); setError(""); setNotice("");
    const result = await client.from("attendance_followups").update({ ...draft, updated_by: (await client.auth.getUser()).data.user?.id ?? null }).eq("id", item.id).select("id, session_id, participant_id, contact_status, client_status, notes, last_contacted_at, client_updated_at, updated_at, sessions(title, starts_at, camps(name)), participants(first_name, last_name, phone)").single();
    setSaving("");
    if (result.error) { setError(`Could not save follow-up: ${result.error.message}`); return; }
    setItems((current) => current.map((row) => row.id === item.id ? result.data as unknown as Followup : row));
    setNotice("Follow-up status saved for the shared staff workspace.");
  }

  return <AppShell active="clients" breadcrumb="Clients / Attendance follow-up" campCount={0} athleteCount={0} tabs={[
    { label: "Client directory", href: "/participants" },
    { label: "Attendance follow-up", href: "/followups", active: true },
    { label: "Camp calendar", href: "/schedule/monthly" },
  ]}>
    <div className="dashboard-content module-page">
      <ModuleHeading eyebrow="CLIENT CARE" title="Attendance follow-up" description="Keep every absent client visible, supported, and up to date across the staff team." actions={<span className="approval-safety-note"><ShieldAlert size={15} />Shared staff view</span>} />
      {error && <p className="camp-alert camp-alert-error" role="alert">{error}</p>}
      {notice && <p className="camp-alert camp-alert-success" role="status">{notice}</p>}
      <section className="stats-grid module-stats" aria-label="Follow-up summary">
        <article className="stat-card"><div className="stat-top"><span>Open follow-ups</span><span className="stat-icon stat-icon-peach"><Clock3 size={17} /></span></div><div className="stat-value">{counts.open}</div><p className="stat-foot">Need a staff update</p></article>
        <article className="stat-card"><div className="stat-top"><span>Client responses</span><span className="stat-icon stat-icon-mint"><Check size={17} /></span></div><div className="stat-value">{counts.responded}</div><p className="stat-foot">Reason received</p></article>
        <article className="stat-card"><div className="stat-top"><span>Unresponsive</span><span className="stat-icon stat-icon-lavender"><MessageCircle size={17} /></span></div><div className="stat-value">{counts.unresponsive}</div><p className="stat-foot">Needs another attempt</p></article>
      </section>
      <section className="panel followups-panel">
        <div className="followups-toolbar"><label className="global-search"><Search size={17} /><input aria-label="Search absent clients" placeholder="Search absent clients" value={search} onChange={(event) => setSearch(event.target.value)} /></label><select className="select-button" aria-label="Filter follow-ups" value={filter} onChange={(event) => setFilter(event.target.value as "all" | ContactStatus)}><option value="all">All follow-ups</option><option value="not_contacted">Not contacted</option><option value="messaged">Message sent</option><option value="responded">Responded</option><option value="unresponsive">Unresponsive</option></select></div>
        {loading ? <div className="empty-state"><Clock3 size={18} />Loading follow-ups…</div> : visible.length === 0 ? <div className="empty-state"><UserRound size={18} />No absent-client follow-ups match this view.</div> : <div className="followups-list">{visible.map((item) => { const draft = drafts[item.id] ?? item; const name = [item.participants?.first_name, item.participants?.last_name].filter(Boolean).join(" ") || "Unknown client"; return <article className="followup-row" key={item.id}><div className="followup-identity"><span className="trainer-avatar">{name.slice(0, 2).toUpperCase()}</span><div><strong>{name}</strong><span>{item.sessions?.title || "Session"} · {item.sessions?.camps?.name || "Stride camp"}</span><small>{dateTime(item.sessions?.starts_at)} · Last updated {dateTime(item.updated_at)}</small></div></div><div className="followup-fields"><label>Contact<select value={draft.contact_status} onChange={(event) => setDrafts((current) => ({ ...current, [item.id]: { ...draft, contact_status: event.target.value as ContactStatus } }))}>{Object.entries(contactLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label>Client status<select value={draft.client_status} onChange={(event) => setDrafts((current) => ({ ...current, [item.id]: { ...draft, client_status: event.target.value as ClientStatus } }))}>{Object.entries(clientLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="followup-notes">Notes<textarea value={draft.notes} onChange={(event) => setDrafts((current) => ({ ...current, [item.id]: { ...draft, notes: event.target.value } }))} placeholder="Reason, response, or next action" /></label></div><button className="primary-button small-button followup-save" disabled={saving === item.id} onClick={() => void save(item)} type="button">{saving === item.id ? "Saving…" : "Save update"}</button></article>; })}</div>}
      </section>
      <footer className="dashboard-footer"><span>Use notes for the client’s reason and the next action. All staff see the latest shared status.</span><span>{items.length} absent records</span></footer>
    </div>
  </AppShell>;
}
