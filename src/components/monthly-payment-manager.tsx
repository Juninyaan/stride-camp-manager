"use client";

import { useState, type FormEvent } from "react";
import { Check, Clock3, FileClock, Search, SlidersHorizontal } from "lucide-react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useSupabase } from "@/lib/supabase-context";
import { notifyTelegram } from "@/lib/telegram-notifications";
import {
  formatDateYear,
  formatMoney,
  fullName,
  localDate,
  paymentMethods,
  type Camp,
  type MonthlyPayment,
  type Participant,
} from "@/lib/camp-model";

type Props = {
  camps: Camp[];
  participants: Participant[];
  payments: MonthlyPayment[];
  client: SupabaseClient | null;
};

type PaymentAction = "paid" | "adjust" | "defer";
type AuditEntry = { id: string; action: string; reason: string; created_at: string };
type StatusFilter = "all" | "unpaid" | "expired" | "paid" | "waived";

const statusLabels: Record<StatusFilter, string> = {
  all: "All",
  unpaid: "Unpaid",
  expired: "Expired",
  paid: "Paid",
  waived: "Waived",
};

function monthInputDefault() {
  return localDate().slice(0, 7);
}

export function MonthlyPaymentManager({ camps, participants, payments, client }: Props) {
  const { session } = useSupabase();
  const [paymentRows, setPaymentRows] = useState<MonthlyPayment[] | null>(null);
  const [month, setMonth] = useState(monthInputDefault);
  const [status, setStatus] = useState<StatusFilter>("all");
  const [query, setQuery] = useState("");
  const [action, setAction] = useState<{ type: PaymentAction; payment: MonthlyPayment } | null>(null);
  const [audits, setAudits] = useState<Record<string, AuditEntry[]>>({});
  const [expandedHistory, setExpandedHistory] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const rows = paymentRows ?? payments;
  const campById = new Map(camps.map((camp) => [camp.id, camp]));
  const participantById = new Map(participants.map((participant) => [participant.id, participant]));
  const search = query.trim().toLowerCase();
  const matchingMonth = rows.filter((payment) => payment.dueDate.startsWith(month));
  const visible = matchingMonth.filter((payment) => {
    const participant = participantById.get(payment.participantId);
    const camp = campById.get(payment.campId);
    const searchable = `${participant ? fullName(participant) : ""} ${camp?.name ?? ""}`.toLowerCase();
    return (status === "all" || payment.status === status)
      && (!search || searchable.includes(search));
  });
  const outstanding = matchingMonth.filter((payment) => payment.status === "unpaid" || payment.status === "expired");
  const collected = matchingMonth.filter((payment) => payment.status === "paid")
    .reduce((total, payment) => total + payment.amount, 0);
  const outstandingTotal = outstanding.reduce((total, payment) => total + payment.amount, 0);

  function updateRow(paymentId: string, update: (payment: MonthlyPayment) => MonthlyPayment) {
    setPaymentRows((current) => (current ?? payments).map((payment) => payment.id === paymentId ? update(payment) : payment));
  }

  function clearMessages() {
    setError("");
    setNotice("");
  }

  function openAction(type: PaymentAction, payment: MonthlyPayment) {
    clearMessages();
    setAction({ type, payment });
  }

  async function submitAction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    clearMessages();

    if (action.type === "paid") {
      const values = {
        paidOn: String(form.get("paidOn")),
        method: String(form.get("paymentMethod")),
        reference: String(form.get("paymentReference")).trim(),
      };
      if (client) {
        const { error: saveError } = await client.rpc("record_monthly_payment", {
          p_payment_id: action.payment.id,
          p_paid_on: values.paidOn,
          p_payment_method: values.method,
          p_payment_reference: values.reference,
        });
        if (saveError) {
          setError(`Could not record payment: ${saveError.message}`);
          setBusy(false);
          return;
        }
      }
      updateRow(action.payment.id, (payment) => ({
        ...payment,
        status: "paid",
        paidAt: values.paidOn,
        paymentMethod: values.method,
        paymentReference: values.reference,
      }));
      setNotice("Payment recorded.");
    } else if (action.type === "adjust") {
      const amount = Number(form.get("amount"));
      const reason = String(form.get("reason")).trim();
      if (!Number.isFinite(amount) || amount < 0 || !reason) {
        setError("Enter a valid amount and correction reason.");
        setBusy(false);
        return;
      }
      if (client) {
        const { error: saveError } = await client.rpc("adjust_monthly_payment", {
          p_payment_id: action.payment.id,
          p_amount: amount,
          p_reason: reason,
        });
        if (saveError) {
          setError(`Could not correct payment: ${saveError.message}`);
          setBusy(false);
          return;
        }
      }
      updateRow(action.payment.id, (payment) => ({
        ...payment,
        amount,
        discountAmount: Math.max(payment.baseAmount - amount, 0),
        status: amount === 0 ? "waived" : payment.status === "waived" ? "unpaid" : payment.status,
        paidAt: amount === 0 ? "" : payment.paidAt,
        paymentMethod: amount === 0 ? "" : payment.paymentMethod,
        paymentReference: amount === 0 ? "" : payment.paymentReference,
      }));
      setNotice("Payment amount corrected and recorded in its audit history.");
    } else {
      const dueMonth = String(form.get("dueMonth"));
      const reason = String(form.get("reason")).trim();
      if (!dueMonth || !reason) {
        setError("Choose a future due month and enter a reason.");
        setBusy(false);
        return;
      }
      if (client) {
        const { error: saveError } = await client.rpc("defer_monthly_payment", {
          p_payment_id: action.payment.id,
          p_due_month: `${dueMonth}-01`,
          p_reason: reason,
        });
        if (saveError) {
          setError(`Could not defer payment: ${saveError.message}`);
          setBusy(false);
          return;
        }
      }
      updateRow(action.payment.id, (payment) => ({
        ...payment,
        dueDate: `${dueMonth}-01`,
        status: "unpaid",
      }));
      setNotice(`Payment moved to ${new Date(`${dueMonth}-01T12:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" })}. Its original billing month remains unchanged.`);
    }

    void notifyTelegram(session, "payment_updated", {
      clientName: participantById.get(action.payment.participantId) ? fullName(participantById.get(action.payment.participantId)!) : undefined,
      campName: campById.get(action.payment.campId)?.name,
      period: action.payment.billingMonth || action.payment.dueDate,
      status: action.type === "paid" ? "paid" : action.type === "adjust" ? "adjusted" : "deferred",
    });
    setAction(null);
    setBusy(false);
  }

  async function toggleHistory(paymentId: string) {
    if (expandedHistory === paymentId) {
      setExpandedHistory("");
      return;
    }
    setExpandedHistory(paymentId);
    clearMessages();
    if (!client || audits[paymentId]) return;

    const { data, error: loadError } = await client
      .from("monthly_payment_audit")
      .select("id, action, reason, created_at")
      .eq("payment_id", paymentId)
      .order("created_at", { ascending: false });
    if (loadError) {
      setError(`Could not load payment history: ${loadError.message}`);
      setExpandedHistory("");
      return;
    }
    setAudits((current) => ({ ...current, [paymentId]: data ?? [] }));
  }

  return (
    <>
      <section className="stats-grid module-stats" aria-label="Monthly payment summary">
        <article className="stat-card">
          <div className="stat-top"><span>Outstanding</span><span className="stat-icon stat-icon-yellow"><Clock3 size={17} /></span></div>
          <div className="stat-value">{outstanding.length}</div>
          <p className="stat-foot">{formatMoney(outstandingTotal)} unpaid or expired</p>
        </article>
        <article className="stat-card">
          <div className="stat-top"><span>Collected</span><span className="stat-icon stat-icon-mint"><Check size={17} /></span></div>
          <div className="stat-value stat-value-small">{formatMoney(collected)}</div>
          <p className="stat-foot">Paid in the selected due month</p>
        </article>
        <article className="stat-card">
          <div className="stat-top"><span>Monthly records</span><span className="stat-icon stat-icon-lavender"><FileClock size={17} /></span></div>
          <div className="stat-value">{matchingMonth.length}</div>
          <p className="stat-foot">Includes waived and deferred payments</p>
        </article>
      </section>

      {error && <p className="camp-alert" role="alert">{error}</p>}
      {notice && <p className="camp-alert camp-alert-info" role="status">{notice}</p>}

      <section className="panel module-list-panel">
        <div className="module-toolbar monthly-payment-toolbar">
          <div className="chip-row" role="group" aria-label="Filter monthly payments">
            {(Object.keys(statusLabels) as StatusFilter[]).map((value) => (
              <button
                aria-pressed={status === value}
                className={`chip ${status === value ? "chip-active" : ""}`}
                key={value}
                onClick={() => setStatus(value)}
                type="button"
              >
                {statusLabels[value]}<span>{value === "all" ? matchingMonth.length : matchingMonth.filter((item) => item.status === value).length}</span>
              </button>
            ))}
          </div>
          <div className="module-toolbar-filters">
            <label className="participant-search payment-search"><Search size={14} /><input aria-label="Search clients or camps" onChange={(event) => setQuery(event.target.value)} placeholder="Search clients or camps..." value={query} /></label>
            <label className="filter-select payment-camp-filter"><span>Due month</span><input aria-label="Due month" type="month" value={month} onChange={(event) => setMonth(event.target.value)} /></label>
          </div>
        </div>

        {visible.length ? (
          <div className="participant-table-wrap">
            <table className="participant-table payments-table">
              <thead><tr><th>CLIENT</th><th>CAMP</th><th>BILLING MONTH</th><th>DUE</th><th>AMOUNT</th><th>STATUS</th><th>ACTIONS</th></tr></thead>
              <tbody>
                {visible.map((payment) => {
                  const participant = participantById.get(payment.participantId);
                  const camp = campById.get(payment.campId);
                  if (!participant || !camp) return null;
                  return (
                    <tr key={payment.id}>
                      <td>{fullName(participant)}{payment.pricingNote && <span className="cell-sub">{payment.pricingNote}</span>}</td>
                      <td>{camp.name}</td>
                      <td>{new Date(`${payment.billingMonth}T12:00:00`).toLocaleDateString("en-US", { month: "short", year: "numeric" })}</td>
                      <td>{formatDateYear(payment.dueDate)}</td>
                      <td>{payment.status === "waived" ? "Free" : formatMoney(payment.amount)}{payment.discountAmount > 0 && <span className="cell-sub">{formatMoney(payment.discountAmount)} discount</span>}</td>
                      <td><span className={`pay-badge ${payment.status === "paid" ? "pay-paid" : payment.status === "expired" ? "pay-expired" : payment.status === "waived" ? "pay-waitlisted" : "pay-unpaid"}`}>{payment.status === "waived" ? "Waived" : payment.status[0].toUpperCase() + payment.status.slice(1)}</span></td>
                      <td>
                        <div className="row-actions monthly-payment-actions">
                          {(payment.status === "unpaid" || payment.status === "expired") && <button className="row-edit" onClick={() => openAction("paid", payment)} type="button">Paid</button>}
                          {(payment.status === "unpaid" || payment.status === "expired") && <button className="row-edit" onClick={() => openAction("defer", payment)} type="button">Move month</button>}
                          <button className="row-edit" onClick={() => openAction("adjust", payment)} type="button">Correct</button>
                          <button aria-expanded={expandedHistory === payment.id} className="row-edit" onClick={() => void toggleHistory(payment.id)} type="button">History</button>
                        </div>
                        {expandedHistory === payment.id && (
                          <div className="monthly-payment-history">
                            {!client ? <span>History is available for saved payments.</span> : (audits[payment.id] ?? []).length === 0 ? <span>No audit entries.</span> : audits[payment.id].map((entry) => (
                              <p key={entry.id}><strong>{entry.action}</strong> · {entry.reason}<span>{formatDateYear(localDate(new Date(entry.created_at)))}</span></p>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state module-empty-state">
            {matchingMonth.length === 0
              ? "No monthly payment records for this due month. Automatic generation runs on the 1st in the Maldives timezone."
              : "No monthly payments match these filters."}
          </div>
        )}
        <div className="panel-footer"><span>Showing {visible.length} of {matchingMonth.length} records</span><span><SlidersHorizontal size={13} /> Future month charges are created separately from deferred invoices.</span></div>
      </section>

      {action && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setAction(null); }}>
          <section aria-labelledby="monthly-payment-action-title" aria-modal="true" className="camp-modal" role="dialog">
            <div className="modal-heading">
              <div><span className="modal-icon">{action.type === "paid" ? <Check size={18} /> : <FileClock size={18} />}</span>
                <h2 id="monthly-payment-action-title">{action.type === "paid" ? "Record payment" : action.type === "adjust" ? "Correct monthly payment" : "Move payment to another month"}</h2>
                <p>{participantById.get(action.payment.participantId) ? fullName(participantById.get(action.payment.participantId)!) : "Client"} · {formatMoney(action.payment.amount)}</p>
              </div>
              <button aria-label="Close dialog" className="icon-button" disabled={busy} onClick={() => setAction(null)} type="button">×</button>
            </div>
            <form className="camp-form" onSubmit={(event) => void submitAction(event)}>
              {action.type === "paid" ? (
                <>
                  <label>Payment date<input autoFocus defaultValue={localDate()} max={localDate()} name="paidOn" required type="date" /></label>
                  <label>Method<select defaultValue={paymentMethods[0]} name="paymentMethod">{paymentMethods.map((method) => <option key={method}>{method}</option>)}</select></label>
                  <label>Reference <span className="optional-label">Optional</span><input name="paymentReference" /></label>
                </>
              ) : action.type === "adjust" ? (
                <>
                  <label>Correct amount<input autoFocus defaultValue={action.payment.amount} min="0" name="amount" required step="0.01" type="number" /></label>
                  <label>Reason<textarea name="reason" required rows={3} /></label>
                  <p className="field-hint">The account owner’s correction and reason are saved in the payment audit history. Set to 0 to waive the invoice.</p>
                </>
              ) : (
                <>
                  <label>New due month<input autoFocus defaultValue={action.payment.dueDate.slice(0, 7)} min={monthInputDefault()} name="dueMonth" required type="month" /></label>
                  <label>Valid reason<textarea name="reason" required rows={3} /></label>
                  <p className="field-hint">The original billing month stays unchanged; the regular charge for the selected future month is still generated separately.</p>
                </>
              )}
              {error && <p className="camp-alert" role="alert">{error}</p>}
              <div className="modal-actions"><button className="secondary-button" disabled={busy} onClick={() => setAction(null)} type="button">Cancel</button><button className="primary-button" disabled={busy} type="submit">{busy ? "Saving…" : action.type === "paid" ? "Record paid" : action.type === "adjust" ? "Save correction" : "Move due date"}</button></div>
            </form>
          </section>
        </div>
      )}
    </>
  );
}
