"use client";

import { useEffect, useState } from "react";
import { Check, Clock3, Link2, ShieldCheck, UserRound, X } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { ModuleHeading } from "@/components/module-heading";
import { useSupabase } from "@/lib/supabase-context";

type Candidate = { id: string; first_name: string; last_name: string | null; phone: string | null };
type Request = { id: string; email: string; first_name: string; last_name: string | null; phone: string; date_of_birth: string | null; status: string; created_at: string; suggested_matches: Candidate[] };

const nameOf = (person: Candidate | Request) => [person.first_name, person.last_name].filter(Boolean).join(" ");

export default function PortalApprovalsPage() {
  const { client } = useSupabase();
  const [requests, setRequests] = useState<Request[]>([]);
  const [participants, setParticipants] = useState<Candidate[]>([]);
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    if (!client) return;
    setLoading(true); setError("");
    const [requestResult, participantResult] = await Promise.all([
      client.rpc("list_client_portal_requests"),
      client.from("participants").select("id, first_name, last_name, phone").is("archived_at", null).order("first_name", { ascending: true }),
    ]);
    if (requestResult.error || participantResult.error) { setError((requestResult.error || participantResult.error)?.message || "Could not load portal approvals"); setLoading(false); return; }
    setRequests((requestResult.data ?? []) as Request[]); setParticipants((participantResult.data ?? []) as Candidate[]); setLoading(false);
  }

  // Defer the initial fetch so the auth/provider render settles first.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { const timer = window.setTimeout(() => { void load(); }, 0); return () => window.clearTimeout(timer); }, [client]);

  async function review(request: Request, action: "approve" | "reject") {
    if (!client) return;
    const participantId = selected[request.id] || request.suggested_matches[0]?.id;
    if (action === "approve" && !participantId) { setError("Choose the existing client record before approving."); return; }
    setBusy(request.id); setError(""); setNotice("");
    const result = action === "approve"
      ? await client.rpc("approve_client_portal_request", { p_request_id: request.id, p_participant_id: participantId })
      : await client.rpc("reject_client_portal_request", { p_request_id: request.id });
    setBusy("");
    if (result.error) { setError(result.error.message); return; }
    setNotice(action === "approve" ? `Linked ${request.email} to the selected client record.` : `Rejected the request from ${request.email}.`);
    await load();
  }

  return <AppShell active="clients" breadcrumb="Portal approvals" campCount={0} athleteCount={participants.length}>
    <div className="dashboard-content">
      <ModuleHeading eyebrow="CLIENT PORTAL" title="Account approvals" description="Review new client logins before they can see any schedule, payment, or medical information." actions={<span className="approval-safety-note"><ShieldCheck size={15} />Nothing is linked automatically</span>} />
      {error && <p className="camp-alert camp-alert-error" role="alert">{error}</p>}
      {notice && <p className="camp-alert camp-alert-success" role="status">{notice}</p>}
      {loading ? <div className="panel"><div className="empty-state"><Clock3 size={18} />Loading approval requests…</div></div> : error ? null : requests.length === 0 ? <div className="panel"><div className="empty-state"><Check size={18} />No pending client login requests.</div></div> : <div className="portal-approval-list">{requests.map((request) => <article className="panel portal-approval-card" key={request.id}><div className="portal-approval-heading"><div><p className="eyebrow">NEW LOGIN REQUEST</p><h2>{nameOf(request)}</h2><p>{request.email} · {request.phone}</p></div><span className="status-pill status-pill-warning">Pending review</span></div><div className="portal-approval-body"><div><p className="field-hint">Phone matches are suggestions only. Confirm with the client before linking.</p>{request.suggested_matches.length > 0 && <div className="portal-match-hint"><Link2 size={15} />{request.suggested_matches.length} possible phone match{request.suggested_matches.length === 1 ? "" : "es"}: {request.suggested_matches.map(nameOf).join(", ")}</div>}</div><label className="portal-approval-select">Existing client record<select value={selected[request.id] || request.suggested_matches[0]?.id || ""} onChange={(event) => setSelected((current) => ({ ...current, [request.id]: event.target.value }))}><option value="">Choose a client to link</option>{participants.map((person) => <option key={person.id} value={person.id}>{nameOf(person)}{person.phone ? ` · ${person.phone}` : ""}</option>)}</select></label></div><div className="modal-actions"><button className="secondary-button" disabled={busy === request.id} onClick={() => void review(request, "reject")} type="button"><X size={15} />Reject</button><button className="primary-button" disabled={busy === request.id || !(selected[request.id] || request.suggested_matches[0]?.id)} onClick={() => void review(request, "approve")} type="button"><UserRound size={15} />{busy === request.id ? "Saving…" : "Approve and link"}</button></div></article>)}</div>}
    </div>
  </AppShell>;
}
