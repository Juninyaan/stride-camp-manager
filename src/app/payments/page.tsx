"use client";

import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowRight, CreditCard, ExternalLink, Users } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { ModuleHeading } from "@/components/module-heading";
import { MonthlyPaymentManager } from "@/components/monthly-payment-manager";
import {
  formatDateYear,
  formatMoney,
  fullName,
  localDate,
  registrationView,
  withExpiry,
  type Registration,
} from "@/lib/camp-model";
import { useCampWorkspace } from "@/lib/use-camp-workspace";
import { useSupabase } from "@/lib/supabase-context";
import { notifyTelegram } from "@/lib/telegram-notifications";

type PaymentFilter = "all" | "due" | "paid" | "waitlisted" | "inactive";

const filters: { value: PaymentFilter; label: string }[] = [
  { value: "all", label: "All registrations" },
  { value: "due", label: "Payment due" },
  { value: "paid", label: "Paid" },
  { value: "waitlisted", label: "Waitlisted" },
  { value: "inactive", label: "Inactive" },
];

function matchesFilter(registration: Registration, filter: PaymentFilter) {
  if (filter === "all") return true;
  if (filter === "due") return registration.status !== "withdrawn" && registration.paymentStatus !== "paid";
  if (filter === "paid") return registration.status !== "withdrawn" && registration.paymentStatus === "paid";
  if (filter === "waitlisted") return registration.status === "waitlisted";
  return registration.status === "withdrawn";
}

export default function PaymentsPage() {
  const { data, loading, error, client, reload } = useCampWorkspace();
  const { session } = useSupabase();
  const searchParams = useSearchParams();
  const participantId = searchParams.get("participant") ?? "";
  const [view, setView] = useState<"monthly" | "registrations">("registrations");
  const [filter, setFilter] = useState<PaymentFilter>("all");
  const [campFilter, setCampFilter] = useState("");
  const [query, setQuery] = useState("");
  const [savingId, setSavingId] = useState("");
  const [actionNotice, setActionNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const today = localDate();

  async function changePaymentStatus(registration: Registration, status: string) {
    if (!client || !["unpaid", "paid", "expired"].includes(status)) return;
    setSavingId(`${registration.id}-payment`);
    setActionNotice("");
    setActionError("");
    const { error: updateError } = await client.rpc("update_registration_payment_status", {
      p_registration_id: registration.id,
      p_status: status,
      p_reason: "Updated from Payments tab",
    });
    if (updateError) {
      setActionError(`Could not update payment status: ${updateError.message}`);
      setSavingId("");
      return;
    }
    setActionNotice(`Payment status updated to ${status}.`);
    void notifyTelegram(session, "payment_updated", {
      clientName: data.participants.find((participant) => participant.id === registration.participantId) ? fullName(data.participants.find((participant) => participant.id === registration.participantId)!) : undefined,
      campName: data.camps.find((camp) => camp.id === registration.campId)?.name,
      period: "Camp registration",
      status,
    });
    setSavingId("");
    reload();
  }

  async function changeMembershipStatus(registration: Registration, status: string) {
    if (!client || !["active", "inactive"].includes(status)) return;
    setSavingId(`${registration.id}-membership`);
    setActionNotice("");
    setActionError("");
    const { error: updateError } = await client.rpc("update_registration_membership_status", {
      p_registration_id: registration.id,
      p_status: status,
      p_reason: "Updated from Payments tab",
    });
    if (updateError) {
      setActionError(`Could not update client status: ${updateError.message}`);
      setSavingId("");
      return;
    }
    setActionNotice(`Client status updated to ${status}.`);
    void notifyTelegram(session, "membership_updated", {
      clientName: data.participants.find((participant) => participant.id === registration.participantId) ? fullName(data.participants.find((participant) => participant.id === registration.participantId)!) : undefined,
      campName: data.camps.find((camp) => camp.id === registration.campId)?.name,
      status,
    });
    setSavingId("");
    reload();
  }

  const registrations = data.registrations
    .filter((registration) => !participantId || registration.participantId === participantId)
    .map((registration) => withExpiry(registration, today));
  const campById = new Map(data.camps.map((camp) => [camp.id, camp]));
  const athleteById = new Map(data.participants.map((athlete) => [athlete.id, athlete]));
  const participant = participantId ? athleteById.get(participantId) : undefined;
  const due = registrations.filter((registration) => matchesFilter(registration, "due"));
  const paid = registrations.filter((registration) => matchesFilter(registration, "paid"));
  const waitlisted = registrations.filter((registration) => registration.status === "waitlisted");
  const dueTotal = due.reduce((total, registration) => total + registration.amount, 0);
  const search = query.trim().toLowerCase();
  const visible = registrations.filter((registration) => {
    const camp = campById.get(registration.campId);
    const athlete = athleteById.get(registration.participantId);
    const name = athlete ? fullName(athlete) : "";
    return matchesFilter(registration, filter)
      && (!campFilter || registration.campId === campFilter)
      && (!search || `${name} ${camp?.name ?? ""}`.toLowerCase().includes(search));
  });

  return (
    <AppShell active="clients" breadcrumb={`Clients / ${participant ? `${fullName(participant)} / ` : ""}Payments`} campCount={data.camps.length} athleteCount={data.participants.length} paymentCount={due.length} tabs={participant ? [
      { label: "General information", href: `/participants?id=${participant.id}` },
      { label: "Roster & camps", href: `/participants/roster?id=${participant.id}` },
      { label: "Payments", href: `/payments?participant=${participant.id}`, active: true },
      { label: "Attendance", href: `/participants/attendance?id=${participant.id}` },
      { label: "Measurements", href: `/participants/measurements?id=${participant.id}` },
      { label: "Medical & consent", href: `/participants/medical?id=${participant.id}` },
    ] : [
      { label: "Client directory", href: "/participants" },
      { label: "Payments", href: "/payments", active: true },
      { label: "Camp registrations", href: "/camps" },
    ]}>
      <div className="dashboard-content module-page">
        <ModuleHeading
          eyebrow="OPERATIONS"
          title={participant ? `${fullName(participant)} · Payments` : "Payments"}
          description={participant ? "Review this client’s camp charges, payment status, and receipts." : "Track monthly charges, record receipts, and review camp registration payment history."}
          actions={<Link className="secondary-button" href={participant ? `/participants?id=${participant.id}` : "/camps"}><Users size={16} />{participant ? "Open profile" : "Open camps"}</Link>}
        />

        {error && <p className="camp-alert" role="alert">{error}</p>}
        {actionError && <p className="camp-alert" role="alert">{actionError}</p>}
        {actionNotice && <p className="camp-alert camp-alert-success" role="status">{actionNotice}</p>}
        {loading && <p className="camp-alert camp-alert-info" role="status">Loading registrations…</p>}

        <div className="chip-row payment-view-tabs" role="group" aria-label="Payment views">
          <button aria-pressed={view === "monthly"} className={`chip ${view === "monthly" ? "chip-active" : ""}`} onClick={() => setView("monthly")} type="button">Monthly billing</button>
          <button aria-pressed={view === "registrations"} className={`chip ${view === "registrations" ? "chip-active" : ""}`} onClick={() => setView("registrations")} type="button">Camp registrations</button>
        </div>

        {view === "monthly" ? (
          data.monthlyPayments.length ? <MonthlyPaymentManager camps={data.camps} participants={data.participants} payments={data.monthlyPayments} client={client} /> : <section className="panel payment-empty-guidance"><div className="empty-state"><CreditCard size={20} /><strong>No monthly billing records yet</strong><span>Camp registration payments are available in the Camp registrations view.</span><button className="primary-button small-button" onClick={() => setView("registrations")} type="button">View registration payments <ArrowRight size={14} /></button></div></section>
        ) : (
          <>
        <section className="stats-grid module-stats" aria-label="Payment summary">
          <article className="stat-card">
            <div className="stat-top"><span>Payment follow-up</span><span className="stat-icon stat-icon-yellow"><CreditCard size={17} /></span></div>
            <div className="stat-value">{due.length}</div>
            <p className="stat-foot">{formatMoney(dueTotal)} outstanding</p>
          </article>
          <article className="stat-card">
            <div className="stat-top"><span>Paid registrations</span><span className="stat-icon stat-icon-mint"><CreditCard size={17} /></span></div>
            <div className="stat-value">{paid.length}</div>
            <p className="stat-foot">Current and completed camps</p>
          </article>
          <article className="stat-card">
            <div className="stat-top"><span>Waitlisted</span><span className="stat-icon stat-icon-lavender"><Users size={17} /></span></div>
            <div className="stat-value">{waitlisted.length}</div>
            <p className="stat-foot">Across all camps</p>
          </article>
        </section>

        <section className="panel module-list-panel">
          <div className="module-toolbar payment-toolbar">
            <div className="chip-row" role="group" aria-label="Filter registrations">
              {filters.map((option) => {
                const count = registrations.filter((registration) => matchesFilter(registration, option.value)).length;
                return (
                  <button
                    aria-pressed={filter === option.value}
                    className={`chip ${filter === option.value ? "chip-active" : ""}`}
                    key={option.value}
                    onClick={() => setFilter(option.value)}
                    type="button"
                  >
                    {option.label}<span>{count}</span>
                  </button>
                );
              })}
            </div>
            <div className="module-toolbar-filters">
              <label className="participant-search payment-search"><span className="sr-only">Search registrations</span><input aria-label="Search athletes or camps" onChange={(event) => setQuery(event.target.value)} placeholder="Search athletes or camps..." value={query} /></label>
              <label className="filter-select payment-camp-filter">
                <span>Camp</span>
                <select value={campFilter} onChange={(event) => setCampFilter(event.target.value)}>
                  <option value="">All camps</option>
                  {data.camps.map((camp) => <option key={camp.id} value={camp.id}>{camp.name}</option>)}
                </select>
              </label>
            </div>
          </div>

          {visible.length === 0 ? (
            <div className="empty-state module-empty-state">
              {loading ? "Loading registrations…" : registrations.length === 0 ? "No registrations yet. Add athletes to a camp to start tracking enrollment and payments." : "No registrations match these filters."}
              {!loading && registrations.length === 0 && <Link className="text-link" href="/camps">Open camps <ArrowRight size={15} /></Link>}
            </div>
          ) : (
            <div className="participant-table-wrap">
              <table className="participant-table payments-table module-payments-table">
                <thead>
                  <tr><th>ATHLETE</th><th>CAMP</th><th>CLIENT STATUS</th><th>PAYMENT</th><th>AMOUNT</th><th><span className="sr-only">Actions</span></th></tr>
                </thead>
                <tbody>
                  {visible.map((registration) => {
                    const camp = campById.get(registration.campId);
                    const athlete = athleteById.get(registration.participantId);
                    if (!camp || !athlete) return null;
                    const payment = registrationView(registration, camp, today);
                    const detailHref = `/participants?id=${athlete.id}&camp=${camp.id}#camps-payments`;
                    return (
                      <tr key={registration.id}>
                        <td><Link className="payment-athlete-link" href={detailHref}>{fullName(athlete)}</Link></td>
                        <td><Link className="inline-link" href={`/camps?id=${camp.id}`}>{camp.name}</Link></td>
                        <td>
                          <select
                            aria-label={`Change ${fullName(athlete)} client status`}
                            className="payment-inline-select"
                            disabled={savingId === `${registration.id}-membership`}
                            onChange={(event) => changeMembershipStatus(registration, event.target.value)}
                            value={registration.membershipStatus === "active" ? "active" : "inactive"}
                          >
                            <option value="active">Active</option>
                            <option value="inactive">Inactive</option>
                          </select>
                          <span className="cell-sub">{registration.status === "waitlisted" ? "Waitlisted" : registration.status === "pending" ? "Pending" : registration.status === "withdrawn" ? "Withdrawn" : "Registered"}</span>
                        </td>
                        <td>
                          <select
                            aria-label={`Change ${fullName(athlete)} payment status`}
                            className="payment-inline-select"
                            disabled={savingId === `${registration.id}-payment`}
                            onChange={(event) => changePaymentStatus(registration, event.target.value)}
                            value={registration.paymentStatus}
                          >
                            <option value="unpaid">Unpaid</option>
                            <option value="paid">Paid</option>
                            <option value="expired">Expired</option>
                          </select>
                          <span className="cell-sub">{payment.detail}{registration.paidOn && registration.paymentStatus === "paid" ? ` · paid ${formatDateYear(registration.paidOn)}` : ""}</span>
                        </td>
                        <td>{registration.amount > 0 ? formatMoney(registration.amount) : "Free"}</td>
                        <td><Link className="row-edit payment-review-link" href={detailHref}>Review <ExternalLink size={13} /></Link></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <div className="panel-footer"><span>Showing {visible.length} of {registrations.length} registrations</span></div>
        </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
