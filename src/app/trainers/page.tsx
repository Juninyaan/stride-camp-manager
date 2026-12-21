"use client";

import { useState, type FormEvent } from "react";
import { Check, Edit3, Plus, UserRound, UserRoundX, X } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { ModuleHeading } from "@/components/module-heading";
import { localDate } from "@/lib/camp-model";
import { useCampWorkspace } from "@/lib/use-camp-workspace";
import type { Trainer } from "@/lib/camp-model";

type TrainerDraft = { name: string; email: string; phone: string };
const emptyDraft: TrainerDraft = { name: "", email: "", phone: "" };

export default function TrainersPage() {
  const { data, loading, error: loadError, client } = useCampWorkspace();
  const [trainerOverride, setTrainerOverride] = useState<Trainer[] | null>(null);
  const [draft, setDraft] = useState<TrainerDraft>(emptyDraft);
  const [editingId, setEditingId] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const trainers = trainerOverride ?? data.trainers;
  const activeCount = trainers.filter((trainer) => trainer.active).length;
  const upcomingSessions = data.sessions.filter((session) => session.status !== "cancelled" && session.date >= localDate());
  const activeTrainerIds = new Set(trainers.filter((trainer) => trainer.active).map((trainer) => trainer.id));
  const assignedSessionIds = new Set(data.sessionTrainers
    .filter((assignment) => assignment.role === "leader" && activeTrainerIds.has(assignment.trainerId))
    .map((assignment) => assignment.sessionId));
  const unstaffedCount = upcomingSessions.filter((session) => !assignedSessionIds.has(session.id)).length;

  function openCreate() {
    setEditingId("");
    setDraft(emptyDraft);
    setError("");
    setModalOpen(true);
  }

  function openEdit(trainer: Trainer) {
    setEditingId(trainer.id);
    setDraft({ name: trainer.name, email: trainer.email, phone: trainer.phone });
    setError("");
    setModalOpen(true);
  }

  async function saveTrainer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = draft.name.trim();
    if (!name) {
      setError("Enter the trainer’s name.");
      return;
    }

    setSaving(true);
    setError("");
    const values = { name, email: draft.email.trim(), phone: draft.phone.trim() };
    let saved: Trainer;
    if (client) {
      const request = editingId
        ? client.from("trainers").update(values).eq("id", editingId).select("id, name, email, phone, active").single()
        : client.from("trainers").insert(values).select("id, name, email, phone, active").single();
      const { data: row, error: saveError } = await request;
      if (saveError) {
        setError(`Could not save trainer: ${saveError.message}`);
        setSaving(false);
        return;
      }
      saved = { id: row.id, name: row.name, email: row.email ?? "", phone: row.phone ?? "", active: row.active };
    } else {
      const current = trainers.find((trainer) => trainer.id === editingId);
      saved = { id: editingId || crypto.randomUUID(), ...values, active: current?.active ?? true };
    }

    const updatedTrainers = editingId
      ? trainers.map((trainer) => trainer.id === editingId ? saved : trainer)
      : [...trainers, saved].sort((a, b) => a.name.localeCompare(b.name));
    setTrainerOverride(updatedTrainers);
    setModalOpen(false);
    setDraft(emptyDraft);
    setNotice(editingId ? "Trainer details updated." : "Trainer added.");
    setSaving(false);
  }

  async function toggleActive(trainer: Trainer) {
    setError("");
    setNotice("");
    const active = !trainer.active;
    if (client) {
      const { error: updateError } = await client.from("trainers").update({ active }).eq("id", trainer.id);
      if (updateError) {
        setError(`Could not update trainer: ${updateError.message}`);
        return;
      }
    }
    const updatedTrainers = trainers.map((item) => item.id === trainer.id ? { ...item, active } : item);
    setTrainerOverride(updatedTrainers);
    setNotice(active
      ? `${trainer.name} is active and available for new assignments.`
      : `${trainer.name} is inactive. Existing session assignments are unchanged; review them in Schedule.`);
  }

  return (
    <AppShell active="trainers" breadcrumb="Trainers" campCount={data.camps.length} athleteCount={data.participants.length} tabs={[
      { label: "Trainer directory", href: "/trainers", active: true },
      { label: "Schedule & assignments", href: "/schedule/monthly" },
      { label: "Camps", href: "/camps" },
      { label: "Attendance follow-up", href: "/followups" },
    ]}>
      <div className="dashboard-content module-page">
        <ModuleHeading
          eyebrow="PEOPLE"
          title="Trainers"
          description="Manage your coaching team, then build balanced session crews from active trainers."
          actions={<button className="primary-button" onClick={openCreate} type="button"><Plus size={16} />Add trainer</button>}
        />

        {loadError && <p className="camp-alert" role="alert">{loadError}</p>}
        {loading && <p className="camp-alert camp-alert-info" role="status">Loading trainers…</p>}
        {error && <p className="camp-alert" role="alert">{error}</p>}
        {notice && <p className="camp-alert camp-alert-info" role="status">{notice}</p>}

        <section className="stats-grid module-stats" aria-label="Trainer summary">
          <article className="stat-card">
            <div className="stat-top"><span>Team members</span><span className="stat-icon stat-icon-mint"><UserRound size={17} /></span></div>
            <div className="stat-value">{trainers.length}</div>
            <p className="stat-foot">All trainer records</p>
          </article>
          <article className="stat-card">
            <div className="stat-top"><span>Active</span><span className="stat-icon stat-icon-lavender"><Check size={17} /></span></div>
            <div className="stat-value">{activeCount}</div>
            <p className="stat-foot">Available to the scheduler</p>
          </article>
          <article className="stat-card">
            <div className="stat-top"><span>Sessions to staff</span><span className="stat-icon stat-icon-peach"><UserRoundX size={17} /></span></div>
            <div className="stat-value">{unstaffedCount}</div>
            <p className="stat-foot">Upcoming sessions without a crew</p>
          </article>
        </section>

        <section className="panel trainer-panel" aria-label="Trainer directory">
          <div className="trainer-panel-heading">
            <div><h2>Trainer directory</h2><p>Inactive trainers stay in past records but are excluded from new crew assignments.</p></div>
            <span>{activeCount} active</span>
          </div>
          {trainers.length === 0 ? (
            <div className="empty-state module-empty-state">
              No trainers yet. Add your coaching team to start assigning session leaders and helpers.
              <button className="text-link" onClick={openCreate} type="button"><Plus size={15} />Add your first trainer</button>
            </div>
          ) : (
            <div className="trainer-list">
              {trainers.map((trainer) => (
                <article className={`trainer-row ${trainer.active ? "" : "trainer-row-inactive"}`} key={trainer.id}>
                  <span className="trainer-avatar">{trainer.name.split(/\s+/).slice(0, 2).map((part) => part[0] ?? "").join("").toUpperCase()}</span>
                  <div className="trainer-copy">
                    <strong>{trainer.name}</strong>
                    <span>{[trainer.email, trainer.phone].filter(Boolean).join(" · ") || "No contact details"}</span>
                  </div>
                  <span className={`trainer-status ${trainer.active ? "trainer-status-active" : ""}`}>{trainer.active ? "Active" : "Inactive"}</span>
                  <div className="trainer-actions">
                    <button className="icon-button" aria-label={`Edit ${trainer.name}`} onClick={() => openEdit(trainer)} type="button"><Edit3 size={15} /></button>
                    <button className="small-button secondary-button" onClick={() => void toggleActive(trainer)} type="button">
                      {trainer.active ? "Deactivate" : "Activate"}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
        <footer className="dashboard-footer"><span>Only active trainers are included when staffing is generated.</span><span>{trainers.length} trainers</span></footer>
      </div>

      {modalOpen && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setModalOpen(false); }}>
          <section aria-labelledby="trainer-modal-title" aria-modal="true" className="camp-modal" role="dialog">
            <div className="modal-heading">
              <div><span className="modal-icon"><UserRound size={18} /></span><h2 id="trainer-modal-title">{editingId ? "Edit trainer" : "Add trainer"}</h2><p>Trainer details for your camp workspace</p></div>
              <button className="icon-button" aria-label="Close dialog" disabled={saving} onClick={() => setModalOpen(false)} type="button"><X size={18} /></button>
            </div>
            <form className="camp-form" onSubmit={(event) => void saveTrainer(event)}>
              <label>Name<input autoFocus maxLength={120} onChange={(event) => setDraft({ ...draft, name: event.target.value })} required value={draft.name} /></label>
              <label>Email <span className="optional-label">Optional</span><input autoComplete="email" onChange={(event) => setDraft({ ...draft, email: event.target.value })} type="email" value={draft.email} /></label>
              <label>Phone <span className="optional-label">Optional</span><input autoComplete="tel" onChange={(event) => setDraft({ ...draft, phone: event.target.value })} type="tel" value={draft.phone} /></label>
              {error && <p className="camp-alert" role="alert">{error}</p>}
              <div className="modal-actions">
                <button className="secondary-button" disabled={saving} onClick={() => setModalOpen(false)} type="button">Cancel</button>
                <button className="primary-button" disabled={saving} type="submit">{saving ? "Saving…" : editingId ? "Save changes" : "Add trainer"}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </AppShell>
  );
}
