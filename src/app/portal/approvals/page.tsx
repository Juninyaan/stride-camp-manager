"use client";

import { useEffect, useState } from "react";
import { Check, Clock3, Link2, ShieldCheck, UserRound, X } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { ModuleHeading } from "@/components/module-heading";
import { useSupabase } from "@/lib/supabase-context";
import { notifyTelegram } from "@/lib/telegram-notifications";

type Candidate = { id: string; first_name: string; last_name: string | null; phone: string | null };
type Request = { id: string; email: string; first_name: string; last_name: string | null; phone: string; date_of_birth: string | null; status: string; created_at: string; suggested_matches: Candidate[] };
type MedicalReview = { id: string; participant_id: string; full_legal_name: string; preferred_name: string | null; submitted_at: string | null; updated_at: string; medical_clearance_status: "not_required" | "required" | "submitted" | "approved" | "rejected"; medically_fit_for_exercise: boolean };
type StaffRequest = { id: string; user_id: string; email: string; status: "pending" | "approved" | "rejected"; created_at: string };
type AuditLog = { id: string; action: string; entity_type: string; details: Record<string, unknown>; created_at: string; actor_email: string };

const nameOf = (person: Candidate | Request) => [person.first_name, person.last_name].filter(Boolean).join(" ");

export default function PortalApprovalsPage() {
  const { client, session } = useSupabase();
  const [requests, setRequests] = useState<Request[]>([]);
  const [medicalReviews, setMedicalReviews] = useState<MedicalReview[]>([]);
  const [staffRequests, setStaffRequests] = useState<StaffRequest[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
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
    const [medicalResult, staffResult, auditResult] = await Promise.all([
      client.rpc("list_submitted_client_medical_intakes"),
      client.rpc("list_staff_access_requests"),
      client.rpc("list_recent_audit_logs", { p_limit: 20 }),
    ]);
    if (requestResult.error || participantResult.error || medicalResult.error || staffResult.error || auditResult.error) { setError((requestResult.error || participantResult.error || medicalResult.error || staffResult.error || auditResult.error)?.message || "Could not load portal approvals"); setLoading(false); return; }
    setRequests((requestResult.data ?? []) as Request[]); setParticipants((participantResult.data ?? []) as Candidate[]); setMedicalReviews((medicalResult.data ?? []) as MedicalReview[]); setStaffRequests((staffResult.data ?? []) as StaffRequest[]); setAuditLogs((auditResult.data ?? []) as AuditLog[]); setLoading(false);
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
    void notifyTelegram(session, "client_access_reviewed", { email: request.email, clientName: nameOf(request), decision: action === "approve" ? "approved" : "rejected" });
    await load();
  }

  async function reviewStaff(request: StaffRequest, action: "approve" | "reject") {
    if (!client) return;
    setBusy(request.id); setError(""); setNotice("");
    const result = await client.rpc("review_staff_access_request", { p_request_id: request.id, p_action: action });
    setBusy("");
    if (result.error) { setError(result.error.message); return; }
    setNotice(action === "approve" ? `Approved staff access for ${request.email}.` : `Rejected staff access for ${request.email}.`);
    void notifyTelegram(session, "staff_access_reviewed", { email: request.email, accountName: request.email, decision: action === "approve" ? "approved" : "rejected" });
    await load();
  }

  return <AppShell active="approvals" breadcrumb="Portal approvals" campCount={0} athleteCount={participants.length} approvalCount={requests.length + medicalReviews.length + staffRequests.length}>
    <div className="dashboard-content">
      <ModuleHeading eyebrow="CLIENT PORTAL" title="Account approvals" description="Review new client logins before they can see any schedule, payment, or medical information." actions={<span className="approval-safety-note"><ShieldCheck size={15} />Nothing is linked automatically</span>} />
      {error && <p className="camp-alert camp-alert-error" role="alert">{error}</p>}
      {notice && <p className="camp-alert camp-alert-success" role="status">{notice}</p>}
      <section className="panel portal-medical-review-queue">
        <div className="panel-heading"><div><p className="eyebrow">STAFF ACCESS</p><h2>Staff registrations awaiting approval</h2><p>Only the primary super administrator can approve access to the staff workspace.</p></div><ShieldCheck size={18} /></div>
        {staffRequests.length === 0 ? <div className="empty-state"><Check size={18} />No staff registrations waiting for approval.</div> : <div className="portal-medical-review-list">{staffRequests.map((request) => <article className="portal-medical-review-row" key={request.id}><div><strong>{request.email}</strong><span>Registered {new Date(request.created_at).toLocaleDateString()}</span></div><div className="modal-actions"><button className="secondary-button" disabled={busy === request.id} onClick={() => void reviewStaff(request, "reject")} type="button"><X size={15} />Reject</button><button className="primary-button" disabled={busy === request.id} onClick={() => void reviewStaff(request, "approve")} type="button"><UserRound size={15} />Approve staff access</button></div></article>)}</div>}
      </section>
      <section className="panel portal-medical-review-queue">
        <div className="panel-heading"><div><p className="eyebrow">AUDIT TRAIL</p><h2>Recent approval activity</h2><p>Track who approved or rejected access requests.</p></div><ShieldCheck size={18} /></div>
        {auditLogs.length === 0 ? <div className="empty-state"><Clock3 size={18} />No approval activity recorded yet.</div> : <div className="portal-medical-review-list">{auditLogs.map((log) => <article className="portal-medical-review-row" key={log.id}><div><strong>{log.action.replaceAll("_", " ")}</strong><span>{log.actor_email} · {new Date(log.created_at).toLocaleString()}</span></div><span className="status-pill status-pill-success">Recorded</span></article>)}</div>}
      </section>
      {loading ? <div className="panel"><div className="empty-state"><Clock3 size={18} />Loading approval requests…</div></div> : error ? null : requests.length === 0 ? <div className="panel"><div className="empty-state"><Check size={18} />No pending client login requests.</div></div> : <div className="portal-approval-list">{requests.map((request) => <article className="panel portal-approval-card" key={request.id}><div className="portal-approval-heading"><div><p className="eyebrow">NEW LOGIN REQUEST</p><h2>{nameOf(request)}</h2><p>{request.email} · {request.phone}</p></div><span className="status-pill status-pill-warning">Pending review</span></div><div className="portal-approval-body"><div><p className="field-hint">Phone matches are suggestions only. Confirm with the client before linking.</p>{request.suggested_matches.length > 0 && <div className="portal-match-hint"><Link2 size={15} />{request.suggested_matches.length} possible phone match{request.suggested_matches.length === 1 ? "" : "es"}: {request.suggested_matches.map(nameOf).join(", ")}</div>}</div><label className="portal-approval-select">Existing client record<select value={selected[request.id] || request.suggested_matches[0]?.id || ""} onChange={(event) => setSelected((current) => ({ ...current, [request.id]: event.target.value }))}><option value="">Choose a client to link</option>{participants.map((person) => <option key={person.id} value={person.id}>{nameOf(person)}{person.phone ? ` · ${person.phone}` : ""}</option>)}</select></label></div><div className="modal-actions"><button className="secondary-button" disabled={busy === request.id} onClick={() => void review(request, "reject")} type="button"><X size={15} />Reject</button><button className="primary-button" disabled={busy === request.id || !(selected[request.id] || request.suggested_matches[0]?.id)} onClick={() => void review(request, "approve")} type="button"><UserRound size={15} />{busy === request.id ? "Saving…" : "Approve and link"}</button></div></article>)}</div>}
      <section className="panel portal-medical-review-queue">
        <div className="panel-heading"><div><p className="eyebrow">MEDICAL INTAKE REVIEWS</p><h2>Submitted client medical forms</h2><p>Review submitted medical information and any HIIT clearance from the client record.</p></div><ShieldCheck size={18} /></div>
        {medicalReviews.length === 0 ? <div className="empty-state"><Check size={18} />No submitted medical forms waiting for review.</div> : <div className="portal-medical-review-list">{medicalReviews.map((review) => <article className="portal-medical-review-row" key={review.id}><div><strong>{review.preferred_name || review.full_legal_name || "Client"}</strong><span>Submitted {review.submitted_at ? new Date(review.submitted_at).toLocaleDateString() : "—"}</span></div><div className="portal-medical-review-status"><span className={`status-pill ${review.medically_fit_for_exercise ? "status-pill-success" : review.medical_clearance_status === "submitted" ? "status-pill-warning" : ""}`}>{review.medically_fit_for_exercise ? "Medically fit" : review.medical_clearance_status === "submitted" ? "HIIT letter submitted" : "Intake submitted"}</span><a className="row-edit" href={`/participants?id=${review.participant_id}`}>Review client</a></div></article>)}</div>}
      </section>
    </div>
  </AppShell>;
}
