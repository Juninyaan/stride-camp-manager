"use client";

import { useEffect, useState } from "react";
import { Check, Clock3, LockKeyhole, ShieldCheck, UserCog, UserRoundX } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { ModuleHeading } from "@/components/module-heading";
import { useSupabase } from "@/lib/supabase-context";
import { notifyTelegram } from "@/lib/telegram-notifications";

type StaffAccount = {
  id: string;
  user_id: string;
  email: string;
  request_status: "pending" | "approved" | "rejected";
  access_status: "active" | "restricted" | "removed";
  access_level: "view" | "edit";
  created_at: string;
  updated_at: string;
};

const date = (value: string) => new Date(value).toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });

export default function StaffManagerPage() {
  const { client, session } = useSupabase();
  const [staff, setStaff] = useState<StaffAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    if (!client) return;
    setLoading(true); setError("");
    const result = await client.rpc("list_staff_manager_accounts");
    if (result.error) { setError(result.error.message); setLoading(false); return; }
    setStaff((result.data ?? []) as StaffAccount[]); setLoading(false);
  }

  useEffect(() => { void load(); }, [client]);

  async function updateAccess(account: StaffAccount, status: StaffAccount["access_status"], accessLevel = account.access_level) {
    if (!client) return;
    setBusy(account.user_id); setError(""); setNotice("");
    const result = await client.rpc("set_staff_workspace_access", { p_user_id: account.user_id, p_status: status, p_access_level: accessLevel });
    setBusy("");
    if (result.error) { setError(result.error.message); return; }
    setNotice(`${account.email} is now ${status === "active" ? `${accessLevel}-access` : status}.`);
    void notifyTelegram(session, "staff_access_reviewed", { email: account.email, accountName: account.email, decision: status === "active" ? "access granted" : status });
    await load();
  }

  const pending = staff.filter((account) => account.request_status === "pending").length;
  const active = staff.filter((account) => account.access_status === "active").length;
  const restricted = staff.filter((account) => account.access_status !== "active").length;

  return <AppShell active="staff" breadcrumb="Administration / Staff manager" campCount={0} athleteCount={0} approvalCount={pending}>
    <div className="dashboard-content module-page">
      <ModuleHeading eyebrow="ADMINISTRATION" title="Staff manager" description="Approve staff registrations and control exactly who can access the shared Stride workspace." actions={<span className="approval-safety-note"><ShieldCheck size={15} />Super admin only</span>} />
      {error && <p className="camp-alert camp-alert-error" role="alert">{error}</p>}
      {notice && <p className="camp-alert camp-alert-success" role="status">{notice}</p>}
      <section className="stats-grid module-stats" aria-label="Staff access summary">
        <article className="stat-card"><div className="stat-top"><span>Pending review</span><span className="stat-icon stat-icon-peach"><Clock3 size={17} /></span></div><div className="stat-value">{pending}</div><p className="stat-foot">New staff registrations</p></article>
        <article className="stat-card"><div className="stat-top"><span>Active staff</span><span className="stat-icon stat-icon-mint"><Check size={17} /></span></div><div className="stat-value">{active}</div><p className="stat-foot">Shared workspace members</p></article>
        <article className="stat-card"><div className="stat-top"><span>Restricted</span><span className="stat-icon stat-icon-lavender"><LockKeyhole size={17} /></span></div><div className="stat-value">{restricted}</div><p className="stat-foot">No workspace access</p></article>
      </section>
      <section className="panel trainer-panel" aria-label="Staff access list">
        <div className="trainer-panel-heading"><div><h2>Staff access</h2><p>Approved staff start with edit access. Use view access for read-only support roles, or remove access entirely.</p></div><UserCog size={18} /></div>
        {loading ? <div className="empty-state"><Clock3 size={18} />Loading staff accounts…</div> : staff.length === 0 ? <div className="empty-state"><UserRoundX size={18} />No staff registrations found.</div> : <div className="trainer-list">{staff.map((account) => <article className={`trainer-row ${account.access_status === "active" ? "" : "trainer-row-inactive"}`} key={account.user_id}>
          <span className="trainer-avatar">{account.email.slice(0, 2).toUpperCase()}</span>
          <div className="trainer-copy"><strong>{account.email}</strong><span>{account.request_status === "pending" ? `Registered ${date(account.created_at)}` : `Last access update ${date(account.updated_at)}`}</span></div>
          <span className={`trainer-status ${account.access_status === "active" ? "trainer-status-active" : ""}`}>{account.request_status === "pending" ? "Pending" : account.access_status}</span>
          <div className="trainer-actions">
            {account.request_status === "pending" ? <><button className="secondary-button small-button" disabled={busy === account.user_id} onClick={() => void updateAccess(account, "removed")} type="button">Reject</button><button className="primary-button small-button" disabled={busy === account.user_id} onClick={() => void updateAccess(account, "active", "edit")} type="button">Approve / edit</button></> : <>
              <select className="select-button" aria-label={`Access level for ${account.email}`} disabled={busy === account.user_id || account.access_status !== "active"} value={account.access_level} onChange={(event) => void updateAccess(account, "active", event.target.value as "view" | "edit")}><option value="edit">Edit access</option><option value="view">View only</option></select>
              {account.access_status === "active" ? <button className="secondary-button small-button" disabled={busy === account.user_id} onClick={() => void updateAccess(account, "restricted")} type="button">Restrict</button> : <button className="primary-button small-button" disabled={busy === account.user_id} onClick={() => void updateAccess(account, "active", account.access_level)} type="button">Grant access</button>}
              <button className="icon-button" aria-label={`Remove ${account.email}`} disabled={busy === account.user_id} onClick={() => void updateAccess(account, "removed")} type="button"><UserRoundX size={15} /></button>
            </>}
          </div>
        </article>)}</div>}
      </section>
      <footer className="dashboard-footer"><span>Client accounts never appear here and cannot enter the staff workspace.</span><span>{staff.length} staff accounts</span></footer>
    </div>
  </AppShell>;
}
