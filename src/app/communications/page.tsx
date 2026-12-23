"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Bell, Check, Clock3, MessageCircle, Send, ShieldAlert } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { ModuleHeading } from "@/components/module-heading";
import { useSupabase } from "@/lib/supabase-context";
import { fullName, type Participant } from "@/lib/camp-model";
import { useCampWorkspace } from "@/lib/use-camp-workspace";

type Audience = "all" | "camp" | "client";
type Channel = "portal" | "telegram" | "viber";
type MessageRow = { id: string; audience_type: Audience; camp_id: string | null; participant_id: string | null; channel: Channel; subject: string; body: string; delivery_status: "draft" | "queued" | "sent" | "failed"; delivery_error: string; created_at: string; sent_at: string | null };
const timeLabel = (value: string) => new Date(value).toLocaleString(undefined, { day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

export default function CommunicationsPage() {
  const { client, session } = useSupabase();
  const { data, loading, error: loadError } = useCampWorkspace();
  const [audience, setAudience] = useState<Audience>("all");
  const [campId, setCampId] = useState("");
  const [participantId, setParticipantId] = useState("");
  const [channel, setChannel] = useState<Channel>("portal");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const activeParticipants = data.participants.filter((item) => !item.archivedAt);
  const filteredParticipants = useMemo(() => activeParticipants.filter((item) => !search.trim() || fullName(item).toLowerCase().includes(search.toLowerCase())), [activeParticipants, search]);

  useEffect(() => {
    if (!client) return;
    void client.from("client_messages").select("id, audience_type, camp_id, participant_id, channel, subject, body, delivery_status, delivery_error, created_at, sent_at").order("created_at", { ascending: false }).limit(40)
      .then(({ data: rows }) => setMessages((rows ?? []) as MessageRow[]));
  }, [client]);

  function resetComposer() { setSubject(""); setBody(""); setAudience("all"); setCampId(""); setParticipantId(""); setChannel("portal"); setSearch(""); }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || !session) return;
    if (!body.trim()) { setError("Write a message before saving it."); return; }
    if (audience === "camp" && !campId) { setError("Choose a camp for this announcement."); return; }
    if (audience === "client" && !participantId) { setError("Choose a client for this message."); return; }
    setSaving(true); setError(""); setNotice("");
    const result = await client.from("client_messages").insert({ audience_type: audience, camp_id: audience === "camp" ? campId : null, participant_id: audience === "client" ? participantId : null, channel, subject: subject.trim(), body: body.trim(), delivery_status: channel === "telegram" ? "queued" : "draft" }).select("id, audience_type, camp_id, participant_id, channel, subject, body, delivery_status, delivery_error, created_at, sent_at").single();
    if (result.error) { setError(`Could not save message: ${result.error.message}`); setSaving(false); return; }
    const saved = result.data as MessageRow;
    if (channel === "telegram") {
      const response = await fetch("/api/telegram/notify", { method: "POST", headers: { Authorization: `Bearer ${session.access_token}`, "content-type": "application/json" }, body: JSON.stringify({ event: "custom_message", subject: subject.trim() || "Stride announcement", message: body.trim() }) });
      const responseBody = await response.json().catch(() => null) as { error?: string } | null;
      if (!response.ok) {
        await client.from("client_messages").update({ delivery_status: "failed", delivery_error: responseBody?.error || "Telegram delivery failed" }).eq("id", saved.id);
        setError(responseBody?.error || "Telegram delivery failed."); setSaving(false); return;
      }
      saved.delivery_status = "sent"; saved.sent_at = new Date().toISOString();
      await client.from("client_messages").update({ delivery_status: "sent", sent_at: saved.sent_at }).eq("id", saved.id);
    }
    setMessages((current) => [saved, ...current]); setNotice(channel === "telegram" ? "Message sent to the configured staff Telegram channel." : "Message saved in the communication queue."); setSaving(false); resetComposer();
  }

  return <AppShell active="communications" breadcrumb="Communications" campCount={data.camps.length} athleteCount={activeParticipants.length} tabs={[{ label: "Message center", href: "/communications", active: true }, { label: "Attendance follow-up", href: "/followups" }, { label: "Client directory", href: "/participants" }, { label: "Trainer schedule", href: "/schedule/monthly" }]}>
    <div className="dashboard-content module-page communications-page">
      <ModuleHeading eyebrow="COMMUNICATIONS" title="Message center" description="Prepare announcements, keep a shared communication history, and follow up with clients from one place." actions={<span className="approval-safety-note"><ShieldAlert size={15} />Staff workspace</span>} />
      {loadError && <p className="camp-alert camp-alert-error" role="alert">{loadError}</p>}{error && <p className="camp-alert camp-alert-error" role="alert">{error}</p>}{notice && <p className="camp-alert camp-alert-success" role="status">{notice}</p>}
      <section className="communications-layout">
        <form className="panel communication-composer" onSubmit={(event) => void submit(event)}><div className="panel-heading"><div><p className="eyebrow">NEW MESSAGE</p><h2>Compose an update</h2><p>Portal and Viber messages are queued for integration. Telegram sends to the configured staff channel.</p></div><Send size={18} /></div><div className="communication-form-grid"><label>Audience<select value={audience} onChange={(event) => setAudience(event.target.value as Audience)}><option value="all">All clients</option><option value="camp">One camp</option><option value="client">One client</option></select></label>{audience === "camp" && <label>Camp<select value={campId} onChange={(event) => setCampId(event.target.value)}><option value="">Select camp</option>{data.camps.filter((camp) => !camp.archivedAt).map((camp) => <option key={camp.id} value={camp.id}>{camp.name}</option>)}</select></label>}{audience === "client" && <><label>Search client<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by name" /></label><label>Client<select value={participantId} onChange={(event) => setParticipantId(event.target.value)}><option value="">Select client</option>{filteredParticipants.map((person) => <option key={person.id} value={person.id}>{fullName(person)}</option>)}</select></label></>}{audience !== "client" && <label>Channel<select value={channel} onChange={(event) => setChannel(event.target.value as Channel)}><option value="portal">Portal queue</option><option value="telegram">Telegram staff channel</option><option value="viber">Viber queue</option></select></label>}{audience === "client" && <label>Channel<select value={channel} onChange={(event) => setChannel(event.target.value as Channel)}><option value="portal">Portal queue</option><option value="telegram">Telegram staff channel</option><option value="viber">Viber queue</option></select></label>}<label className="communication-wide">Subject<input value={subject} onChange={(event) => setSubject(event.target.value)} placeholder="Optional subject" maxLength={160} /></label><label className="communication-wide">Message<textarea required value={body} onChange={(event) => setBody(event.target.value)} placeholder="Write the announcement, reminder, or follow-up note..." maxLength={4000} /></label></div><div className="modal-actions"><span className="field-hint">{body.length}/4000 characters</span><button className="primary-button" disabled={saving || loading} type="submit"><Send size={15} />{saving ? "Saving..." : channel === "telegram" ? "Send Telegram" : "Save message"}</button></div></form>
        <section className="panel communication-history"><div className="panel-heading"><div><p className="eyebrow">MESSAGE HISTORY</p><h2>Recent communications</h2><p>Every staff member can see the latest message status.</p></div><MessageCircle size={18} /></div>{messages.length ? <div className="communication-list">{messages.map((message) => <article className="communication-row" key={message.id}><div className="communication-row-icon"><Bell size={16} /></div><div><strong>{message.subject || "Stride announcement"}</strong><span>{message.audience_type === "all" ? "All clients" : message.audience_type === "camp" ? data.camps.find((camp) => camp.id === message.camp_id)?.name || "Camp audience" : data.participants.find((person) => person.id === message.participant_id) ? fullName(data.participants.find((person) => person.id === message.participant_id) as Participant) : "Client"} · {message.channel}</span><small>{timeLabel(message.created_at)}</small></div><span className={`communication-status communication-status-${message.delivery_status}`}>{message.delivery_status === "sent" ? <Check size={13} /> : <Clock3 size={13} />}{message.delivery_status}</span></article>)}</div> : <div className="empty-state">No messages have been created yet.</div>}</section>
      </section>
    </div>
  </AppShell>;
}
