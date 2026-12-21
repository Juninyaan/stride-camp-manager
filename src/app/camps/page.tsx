"use client";

import { Suspense, useEffect, useState, type FormEvent, type MouseEvent as ReactMouseEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useSupabase } from "@/lib/supabase-context";
import { notifyTelegram } from "@/lib/telegram-notifications";
import { AppShell } from "@/components/app-shell";
import { ModuleHeading } from "@/components/module-heading";
import { Activity, CalendarDays, Clock3, Download, MapPin, Plus, Tag, Users, X } from "lucide-react";
import { escapeCsvCell } from "@/lib/csv";
import {
  avatarFor,
  createRegistration,
  emptyHealth,
  formatDate,
  formatDateYear,
  formatLongDate,
  formatMoney,
  formatTime,
  fullName,
  initialsOf,
  loadCampData,
  localDate,
  registrationView,
  seedData,
  sortSessions,
  withExpiry,
  type AttendanceRecord,
  type Camp,
  type CampSession,
  type Participant,
  type Registration,
} from "@/lib/camp-model";

type StatusFilter = "all" | "registered" | "pending" | "waitlisted" | "expired";
type Modal = { type: "add-athlete" }
  | { type: "edit-athlete"; participantId: string }
  | null;

const statusOrder: Record<string, number> = { registered: 0, pending: 1, waitlisted: 2, expired: 3 };

function CampRoster() {
  const { client, session } = useSupabase();
  const liveClient = client && session ? client : null;
  const searchParams = useSearchParams();

  const [camps, setCamps] = useState<Camp[]>(() => (client ? [] : seedData().camps));
  const [participants, setParticipants] = useState<Participant[]>(() => (client ? [] : seedData().participants));
  const [registrations, setRegistrations] = useState<Registration[]>(() => (client ? [] : seedData().registrations));
  const [sessions, setSessions] = useState<CampSession[]>(() => (client ? [] : seedData().sessions));
  const [attendance, setAttendance] = useState<AttendanceRecord[]>(() => (client ? [] : seedData().attendance));
  const [dataLoading, setDataLoading] = useState(Boolean(client));
  const [saving, setSaving] = useState(false);
  const [pageError, setPageError] = useState("");
  const [notice, setNotice] = useState("");
  const [formError, setFormError] = useState("");
  const [selectedId, setSelectedId] = useState(searchParams.get("id") ?? "");
  const [showArchived, setShowArchived] = useState(false);
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [modal, setModal] = useState<Modal>(null);
  const [athleteMode, setAthleteMode] = useState<"new" | "existing">("new");
  const [modalNotice, setModalNotice] = useState("");

  useEffect(() => {
    if (!client || !session) return;

    let current = true;
    loadCampData(client)
      .then((data) => {
        if (!current) return;
        setPageError("");
        setCamps(data.camps);
        setParticipants(data.participants);
        setRegistrations(data.registrations);
        setSessions(data.sessions);
        setAttendance(data.attendance);
        setDataLoading(false);
      })
      .catch((error: unknown) => {
        if (!current) return;
        setPageError(`Could not load your data: ${error instanceof Error ? error.message : "Unknown error"}`);
        setDataLoading(false);
      });

    return () => { current = false; };
  }, [client, session]);

  useEffect(() => {
    if (!modal) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) {
        setModal(null);
        setFormError("");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [modal, saving]);

  function closeModal() {
    if (saving) return;
    setModal(null);
    setFormError("");
    setModalNotice("");
  }

  function openModal(next: NonNullable<Modal>) {
    setFormError("");
    setModalNotice("");
    setNotice("");
    setModal(next);
  }

  function backdropClose(event: ReactMouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) closeModal();
  }

  function selectCamp(id: string) {
    setSelectedId(id);
    setFilter("all");
    setNotice("");
    window.history.replaceState(null, "", `/camps?id=${id}`);
  }

  async function toggleCampArchive(camp: Camp) {
    const shouldArchive = !camp.archivedAt;
    const remainingParticipantIds = new Set(
      registrations
        .filter((registration) => registration.campId === camp.id && registration.isPrimary)
        .filter((registration) => !participants.find((participant) => participant.id === registration.participantId)?.archivedAt)
        .map((registration) => registration.participantId),
    );
    const remainingCount = remainingParticipantIds.size;
    const confirmation = shouldArchive
      ? `Archive “${camp.name}”? This will also archive ${remainingCount} client${remainingCount === 1 ? "" : "s"} still primarily assigned here. Clients already moved to another camp will stay active. History will be preserved.`
      : `Restore “${camp.name}”? Clients archived with this camp will remain archived until you restore them individually and assign them to an active camp.`;
    if (!window.confirm(confirmation)) return;

    setPageError("");
    setNotice("");
    setSaving(true);
    try {
      let archivedCount = remainingCount;
      if (liveClient) {
        const { data, error } = await liveClient.rpc("set_camp_archived", {
          p_camp_id: camp.id,
          p_archived: shouldArchive,
        });
        if (error) throw new Error(error.message);
        archivedCount = Number(data ?? 0);
      }

      const archivedAt = shouldArchive ? new Date().toISOString() : "";
      setCamps((current) => current.map((item) => item.id === camp.id ? { ...item, archivedAt } : item));
      if (shouldArchive) {
        setParticipants((current) => current.map((item) => remainingParticipantIds.has(item.id) ? { ...item, archivedAt } : item));
        setRegistrations((current) => current.map((item) => remainingParticipantIds.has(item.participantId)
          ? { ...item, status: "withdrawn", membershipStatus: "inactive", isPrimary: false }
          : item));
      }

      if (liveClient) {
        try {
          const data = await loadCampData(liveClient);
          setCamps(data.camps);
          setParticipants(data.participants);
          setRegistrations(data.registrations);
          setSessions(data.sessions);
          setAttendance(data.attendance);
        } catch (error) {
          setPageError(`Camp ${shouldArchive ? "archived" : "restored"}, but the page could not refresh: ${error instanceof Error ? error.message : "Unknown error"}`);
        }
      }

      setShowArchived(shouldArchive);
      setNotice(shouldArchive
        ? `Camp archived. ${archivedCount} remaining client${archivedCount === 1 ? "" : "s"} also archived; moved clients stayed active.`
        : "Camp restored. Clients archived with it remain archived until individually restored and assigned to an active camp.");
    } catch (error) {
      setPageError(`Could not ${shouldArchive ? "archive" : "restore"} camp: ${error instanceof Error ? error.message : "Unknown error"}`);
    } finally {
      setSaving(false);
    }
  }

  async function setSuccessor(camp: Camp, nextCampId: string) {
    setPageError("");
    setNotice("");
    setSaving(true);
    if (liveClient) {
      const { error } = await liveClient.from("camps").update({ next_camp_id: nextCampId || null }).eq("id", camp.id);
      if (error) {
        setPageError(`Could not update the next camp: ${error.message}`);
        setSaving(false);
        return;
      }
    }
    setCamps((current) => current.map((item) => item.id === camp.id ? { ...item, nextCampId } : item));
    setNotice(nextCampId ? "Next camp saved. Active athletes will roll over after this camp ends." : "Automatic rollover removed.");
    setSaving(false);
  }

  const today = localDate();
  const regs = registrations.map((registration) => withExpiry(registration, today));
  const participantById = new Map(participants.map((item) => [item.id, item]));

  const visibleCamps = camps.filter((camp) => Boolean(camp.archivedAt) === showArchived);
  const orderedCamps = [
    ...visibleCamps.filter((camp) => camp.endDate >= today),
    ...visibleCamps.filter((camp) => camp.endDate < today).reverse(),
  ];
  const selected = camps.find((camp) => camp.id === selectedId) ?? orderedCamps[0];

  const campRegs = selected ? regs.filter((item) => item.campId === selected.id && item.status !== "withdrawn") : [];
  const countOf = (status: Registration["status"]) => campRegs.filter((item) => item.status === status).length;
  const enrolled = countOf("registered");
  const awaiting = campRegs.filter((item) => item.paymentStatus !== "paid");
  const collected = campRegs.filter((item) => item.paidOn && (item.status === "registered" || item.status === "expired")).reduce((sum, item) => sum + item.amount, 0);
  const outstanding = awaiting.reduce((sum, item) => sum + item.amount, 0);

  const campSessions = sortSessions(sessions.filter((item) => selected && item.campId === selected.id));
  const heldSessions = campSessions.filter((item) => item.status !== "cancelled");
  const cancelledCount = campSessions.length - heldSessions.length;
  const campSessionIds = new Set(heldSessions.map((item) => item.id));
  const campAttendance = attendance.filter((item) => campSessionIds.has(item.sessionId));
  const campRate = campAttendance.length ? Math.round((campAttendance.filter((item) => item.status === "present").length / campAttendance.length) * 100) : null;
  const doneCount = heldSessions.filter((item) => item.date < today).length;
  const upcomingCount = heldSessions.length - doneCount;
  const nextSession = heldSessions.find((item) => item.status !== "completed" && item.date >= today);

  const campRosterRows = campRegs
    .flatMap((registration) => {
      const athlete = participantById.get(registration.participantId);
      if (!athlete) return [];
      const marks = campAttendance.filter((item) => item.participantId === registration.participantId);
      return {
        registration,
        athlete,
        view: registrationView(registration, selected, today),
        rate: marks.length ? Math.round((marks.filter((item) => item.status === "present").length / marks.length) * 100) : null,
      };
    })
    .sort((a, b) => (statusOrder[a.registration.status] - statusOrder[b.registration.status]) || fullName(a.athlete).localeCompare(fullName(b.athlete)));
  const rows = campRosterRows.filter(({ registration }) =>
    filter === "all" || (filter === "registered" ? registration.paymentStatus === "paid" :
      filter === "pending" ? registration.paymentStatus === "unpaid" :
        filter === "expired" ? registration.paymentStatus === "expired" : registration.status === filter),
  );

  const campStatus = selected
    ? selected.archivedAt ? "Archived" : selected.endDate < today ? "Completed" : enrolled >= selected.capacity ? "Full" : enrolled / selected.capacity >= 0.85 ? "Almost full" : "Open"
    : "";
  const chips: { value: StatusFilter; label: string; count: number }[] = [
    { value: "all", label: "All", count: campRegs.length },
    { value: "registered", label: "Paid", count: campRegs.filter((item) => item.paymentStatus === "paid").length },
    { value: "pending", label: "Not paid", count: campRegs.filter((item) => item.paymentStatus === "unpaid").length },
    { value: "waitlisted", label: "Waitlisted", count: countOf("waitlisted") },
    { value: "expired", label: "Expired", count: campRegs.filter((item) => item.paymentStatus === "expired").length },
  ];

  function downloadCampRoster() {
    if (!selected) return;
    const records = [
      ["Camp name", "Client name", "Enrollment status", "Payment status"],
      ...campRosterRows.map(({ registration, athlete }) => [
        selected.name, fullName(athlete), registration.status, registration.paymentStatus,
      ]),
    ];
    const csv = `${records.map((record) => record.map(escapeCsvCell).join(",")).join("\r\n")}\r\n`;
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    const filename = selected.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "camp";
    link.href = url;
    link.download = `${filename}-client-roster.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function saveCampAthlete(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const again = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "again";
    setSaving(true);
    setFormError("");
    setModalNotice("");
    let athlete: Participant | undefined;
    if (athleteMode === "new") {
      const values = {
        firstName: String(form.get("firstName") ?? "").trim(), lastName: String(form.get("lastName") ?? "").trim(),
        email: String(form.get("email") ?? "").trim(), phone: String(form.get("phone") ?? "").trim(),
        guardianName: String(form.get("guardianName") ?? "").trim(), guardianEmail: String(form.get("guardianEmail") ?? "").trim(),
      };
      if (!values.firstName) { setFormError("A first name is required."); setSaving(false); return; }
      let id = crypto.randomUUID();
      if (liveClient) {
        const { data, error } = await liveClient.from("participants").insert({
          first_name: values.firstName, last_name: values.lastName, email: values.email || null, phone: values.phone || null,
          guardian_name: values.guardianName || null, guardian_email: values.guardianEmail || null,
        }).select("id").single();
        if (error || !data) { setFormError(`Could not create athlete: ${error?.message ?? "No athlete was returned."}`); setSaving(false); return; }
        id = data.id;
      }
      athlete = { id, ...values, ...emptyHealth, monthlyFeeOverride: null, monthlyFeeReason: "", archivedAt: "" };
      setParticipants((current) => [...current, athlete!]);
    } else {
      athlete = participants.find((item) => item.id === String(form.get("participantId")));
      if (!athlete) { setFormError("Select an athlete."); setSaving(false); return; }
    }
    const previous = registrations.find((item) => item.campId === selected.id && item.participantId === athlete!.id);
    if (previous && previous.status !== "withdrawn") { setFormError("This athlete is already in the camp."); setSaving(false); return; }
    let status: Registration["status"];
    if (previous) {
      status = enrolled >= selected.capacity ? "waitlisted" : "registered";
      if (liveClient) {
        const { error } = await liveClient.from("camp_registrations").update({ status }).eq("id", previous.id);
        if (error) { setFormError(`Could not add athlete to camp: ${error.message}`); setSaving(false); return; }
      }
      setRegistrations((current) => current.map((item) => item.id === previous.id ? { ...item, status } : item));
    } else {
      const hasPrimary = registrations.some((item) => item.participantId === athlete!.id && item.isPrimary);
      const result = await createRegistration(liveClient, selected, enrolled, athlete.id, !hasPrimary);
      if (!result.registration) {
        setFormError(`${athleteMode === "new" ? "Athlete was created, but could not be added to the camp. Select the existing athlete to retry. " : ""}${result.error}`);
        if (athleteMode === "new") setAthleteMode("existing");
        setSaving(false);
        return;
      }
      status = result.registration.status;
      setRegistrations((current) => [...current, result.registration!]);
    }
    const message = `${fullName(athlete)} added to ${selected.name}${status === "waitlisted" ? " (waitlisted; camp is full)" : ""}.`;
    void notifyTelegram(session, "registration_created", { clientName: fullName(athlete), campName: selected.name, status });
    setSaving(false);
    if (again) { formElement.reset(); setModalNotice(message); return; }
    setNotice(message);
    closeModal();
  }

  async function saveCampProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (modal?.type !== "edit-athlete") return;
    const person = participants.find((item) => item.id === modal.participantId);
    if (!person) return;
    const form = new FormData(event.currentTarget);
    const values = {
      firstName: String(form.get("firstName") ?? "").trim(), lastName: String(form.get("lastName") ?? "").trim(),
      email: String(form.get("email") ?? "").trim(), phone: String(form.get("phone") ?? "").trim(),
      guardianName: String(form.get("guardianName") ?? "").trim(), guardianEmail: String(form.get("guardianEmail") ?? "").trim(),
      dateOfBirth: String(form.get("dateOfBirth") ?? ""),
    };
    if (!values.firstName) { setFormError("A first name is required."); return; }
    setSaving(true); setFormError("");
    if (liveClient) {
      const { error } = await liveClient.from("participants").update({
        first_name: values.firstName, last_name: values.lastName, email: values.email || null, phone: values.phone || null,
        guardian_name: values.guardianName || null, guardian_email: values.guardianEmail || null, date_of_birth: values.dateOfBirth || null,
      }).eq("id", person.id);
      if (error) { setFormError(`Could not update athlete: ${error.message}`); setSaving(false); return; }
    }
    setParticipants((current) => current.map((item) => item.id === person.id ? { ...item, ...values } : item));
    setSaving(false); setNotice(`Updated ${fullName(values)}.`); closeModal();
  }

  return (
    <AppShell active="camps" breadcrumb={selected ? `Camps / ${selected.name}` : "Camps"} campCount={camps.filter((camp) => !camp.archivedAt).length} athleteCount={participants.filter((person) => !person.archivedAt).length} tabs={[
      { label: "Overview", href: selected ? `/camps?id=${selected.id}` : "/camps", active: true },
      { label: "Sessions & calendar", href: "/camps/sessions" },
      { label: "Attendance", href: "/camps/attendance?camp=all" },
    ]}>
      <div className="dashboard-content camp-overview-page">
        <ModuleHeading
          eyebrow="PROGRAMS"
          title="Camps"
          description="Manage programs, rosters, and registrations. Manage all sessions from the Calendar."
          actions={
            <Link className="primary-button" href="/?new=camp"><Plus size={16} />New camp</Link>
          }
        />

        {pageError && <p className="camp-alert" role="alert">{pageError}</p>}
        {notice && <p className="camp-alert camp-alert-info" role="status">{notice}</p>}
        {dataLoading && <p className="camp-alert camp-alert-info" role="status">Loading your data…</p>}

        <div className="athlete-layout">
          <aside className="panel athlete-list-panel" aria-label="Camps">
            <div className="chip-row camp-archive-toggle" role="group" aria-label="Camp archive filter">
              <button aria-pressed={!showArchived} className={`chip ${!showArchived ? "chip-active" : ""}`} onClick={() => setShowArchived(false)} type="button">Active</button>
              <button aria-pressed={showArchived} className={`chip ${showArchived ? "chip-active" : ""}`} onClick={() => setShowArchived(true)} type="button">Archived</button>
            </div>
            <div className="athlete-list athlete-list-tall">
              {orderedCamps.length === 0 && <div className="empty-state">{dataLoading ? "Loading…" : showArchived ? "No archived camps." : "No camps yet. Use New camp to create your first program."}</div>}
              {orderedCamps.map((camp) => {
                const paid = regs.filter((item) => item.campId === camp.id && item.status === "registered").length;
                return (
                  <button className={`athlete-item camp-item ${selected?.id === camp.id ? "athlete-item-active" : ""}`} key={camp.id} onClick={() => selectCamp(camp.id)} type="button">
                    <span className="athlete-item-copy">
                      <strong>{camp.name}</strong>
                      <span>{formatDate(camp.startDate)} – {formatDate(camp.endDate)} · {camp.archivedAt ? "Archived" : `${paid}/${camp.capacity} active${camp.endDate < today ? " · ended" : ""}`}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </aside>

          <div className="athlete-detail">
            {!selected ? (
              <div className="panel"><div className="empty-state">Create a camp to start managing its schedule and roster.</div></div>
            ) : (
              <>
                <section className="panel athlete-header">
                  <div className="athlete-header-copy">
                    <h2>{selected.name} <span className={`status-pill status-${campStatus.toLowerCase().replace(" ", "-")}`}><span />{campStatus}</span></h2>
                    <p className="camp-header-meta">
                      <span><CalendarDays size={13} />{formatDateYear(selected.startDate)} – {formatDateYear(selected.endDate)}</span>
                      <span><MapPin size={13} />{selected.location}</span>
                      <span><Tag size={13} />{selected.price > 0 ? `${formatMoney(selected.price)} per athlete` : "Free"}</span>
                      <span><Users size={13} />{selected.ageGroup}</span>
                    </p>
                  </div>
                  <div className="camp-header-actions">
                    <Link className="secondary-button" href={`/participants?camp=${selected.id}`}>Select & move clients</Link>
                    <Link className="secondary-button" href={`/?editCamp=${selected.id}`}>Edit camp</Link>
                    <button className={selected.archivedAt ? "secondary-button" : "row-delete"} disabled={saving} onClick={() => void toggleCampArchive(selected)} type="button">{selected.archivedAt ? "Restore camp" : "Archive camp"}</button>
                  </div>
                </section>

                <section className="panel camp-overview-actions" aria-label="Camp navigation shortcuts">
                  <div className="panel-heading"><div><p className="eyebrow">QUICK NAVIGATION</p><h2>Manage this camp</h2><p>Open the dedicated workspace when you need the full schedule, attendance tools, or client records.</p></div></div>
                  <div className="camp-overview-action-grid">
                    <Link className="camp-overview-action-card" href={`/camps/sessions?camp=${selected.id}`}><CalendarDays size={18} /><span><strong>Sessions & calendar</strong><small>Plan sessions, assign trainers, and manage the schedule.</small></span><span className="camp-overview-action-link">Open</span></Link>
                    <Link className="camp-overview-action-card" href={`/camps/attendance?camp=all`}><Activity size={18} /><span><strong>Attendance</strong><small>Mark attendance and review the current camp activity.</small></span><span className="camp-overview-action-link">Open</span></Link>
                    <Link className="camp-overview-action-card" href={`/participants?camp=${selected.id}`}><Users size={18} /><span><strong>Camp clients</strong><small>View registrations, payments, and client records.</small></span><span className="camp-overview-action-link">Open</span></Link>
                  </div>
                </section>

                <section className="panel detail-panel">
                  <div className="camp-form">
                    <label>Next monthly camp
                      <select value={selected.nextCampId ?? ""} disabled={saving || Boolean(selected.rolledOverAt)} onChange={(event) => setSuccessor(selected, event.target.value)}>
                        <option value="">No automatic rollover</option>
                        {camps.filter((camp) => !camp.archivedAt && camp.id !== selected.id && camp.startDate > selected.endDate)
                          .map((camp) => <option key={camp.id} value={camp.id}>{camp.name} ({camp.startDate} – {camp.endDate})</option>)}
                      </select>
                    </label>
                    <p className="field-hint">{selected.rolledOverAt ? "Rollover has already run; the link is locked." : "After this camp ends, active athletes move to the linked camp as unpaid; overflow is waitlisted. Existing registrations and history are retained. Background scheduling must be configured in Supabase."}</p>
                  </div>
                </section>

                <section className="stats-grid" aria-label="Camp summary">
                  <article className="stat-card">
                    <div className="stat-top"><span>Active places</span><span className="stat-icon stat-icon-mint"><Users size={17} /></span></div>
                    <div className="stat-value">{enrolled}<span className="stat-unit">/ {selected.capacity}</span></div>
                    <p className="stat-foot">{countOf("waitlisted")} waitlisted</p>
                  </article>
                  <article className="stat-card">
                    <div className="stat-top"><span>Awaiting payment</span><span className="stat-icon stat-icon-yellow"><Tag size={17} /></span></div>
                    <div className="stat-value">{awaiting.length}</div>
                    <p className="stat-foot">{outstanding > 0 ? `${formatMoney(outstanding)} outstanding` : "Nothing outstanding"}</p>
                  </article>
                  <article className="stat-card">
                    <div className="stat-top"><span>Collected</span><span className="stat-icon stat-icon-lavender"><Tag size={17} /></span></div>
                    <div className="stat-value stat-value-small">{formatMoney(collected)}</div>
                    <p className="stat-foot">{campRegs.filter((item) => item.paymentStatus === "expired").length} payments expired</p>
                  </article>
                  <article className="stat-card">
                    <div className="stat-top"><span>Attendance</span><span className="stat-icon stat-icon-peach"><Activity size={17} /></span></div>
                    <div className="stat-value">{campRate === null ? "—" : <>{campRate}<span className="stat-unit">%</span></>}</div>
                    <p className="stat-foot">{doneCount} done · {upcomingCount} upcoming{cancelledCount > 0 ? ` · ${cancelledCount} cancelled` : ""}</p>
                  </article>
                </section>

                <section className="panel detail-panel" id="sessions">
                  <div className="panel-heading">
                    <div><h2>Sessions</h2><p>{campSessions.length} session{campSessions.length === 1 ? "" : "s"} · Add sessions, assign trainers, mark attendance, and manage history in the shared calendar.</p></div>
                    <Link className="primary-button small-button" href={`/camps/sessions?camp=${selected.id}`}><CalendarDays size={14} />Open sessions</Link>
                  </div>
                  {nextSession ? (
                    <div className="next-callout">
                      <Clock3 size={16} />
                      <div><strong>Next: {nextSession.title}</strong><span>{formatLongDate(nextSession.date)} · {formatTime(nextSession.startTime).time} {formatTime(nextSession.startTime).period} – {formatTime(nextSession.endTime).time} {formatTime(nextSession.endTime).period}</span></div>
                    </div>
                  ) : <div className="empty-state">No upcoming sessions. Add one from the shared calendar.</div>}
                </section>

                <section className="panel detail-panel" id="roster">
                  <div className="panel-heading">
                    <div><h2>Athletes in this camp</h2><p>{campRegs.length} assigned · View the roster or open it to select clients for a camp move.</p></div>
                    <div className="panel-actions">
                      <button className="secondary-button small-button" disabled={!campRosterRows.length} onClick={downloadCampRoster} title="Exports every client assigned to this camp, regardless of the current status filter." type="button"><Download size={14} />Download roster</button>
                      <button className="primary-button small-button" type="button" onClick={() => { setAthleteMode("new"); openModal({ type: "add-athlete" }); }}><Plus size={14} />Add athlete</button>
                    </div>
                  </div>
                  <div className="chip-row" role="group" aria-label="Filter by status">
                    {chips.map((chip) => (
                      <button aria-pressed={filter === chip.value} className={`chip ${filter === chip.value ? "chip-active" : ""}`} key={chip.value} onClick={() => setFilter(chip.value)} type="button">{chip.label}<span>{chip.count}</span></button>
                    ))}
                  </div>
                  {rows.length === 0 ? (
                    <div className="empty-state">{campRegs.length === 0 ? "No athletes are registered for this camp yet." : "No athletes match this status."}</div>
                  ) : (
                    <div className="participant-table-wrap">
                      <table className="participant-table payments-table">
                        <thead><tr><th>ATHLETE</th><th>PAYMENT</th><th>ATTENDANCE</th><th><span className="sr-only">Actions</span></th></tr></thead>
                        <tbody>{rows.map(({ registration, athlete, view, rate }) => (
                          <tr key={registration.id}>
                            <td><div className="athlete-cell"><span className={`athlete-avatar ${avatarFor(fullName(athlete))}`}>{initialsOf(athlete)}</span><strong>{fullName(athlete)}</strong></div></td>
                            <td><span className={`pay-badge ${view.cls}`}>{view.label}</span><span className="cell-sub">{view.detail}</span></td>
                            <td>{rate === null ? "—" : <span className="attendance-cell"><span className="mini-progress"><span style={{ width: `${rate}%` }} /></span>{rate}%</span>}</td>
                            <td><div className="row-actions"><button className="row-edit" type="button" onClick={() => openModal({ type: "edit-athlete", participantId: athlete.id })}>Edit</button><Link className="row-edit" href={`/participants?id=${athlete.id}&camp=${selected.id}`}>View record</Link></div></td>
                          </tr>
                        ))}</tbody>
                      </table>
                    </div>
                  )}
                </section>
              </>
            )}
          </div>
        </div>
      </div>

      {modal?.type === "add-athlete" && selected && (
        <div className="modal-backdrop" onMouseDown={backdropClose}>
          <section aria-labelledby="add-camp-athlete-title" aria-modal="true" className="camp-modal" role="dialog">
            <div className="modal-heading"><div><h2 id="add-camp-athlete-title">Add athlete</h2><p>{selected.name} · {enrolled}/{selected.capacity} active places</p></div><button className="icon-button" aria-label="Close dialog" onClick={closeModal} type="button"><X size={19} /></button></div>
            <form className="camp-form" onSubmit={saveCampAthlete}>
              <label>Athlete<select value={athleteMode} disabled={saving} onChange={(event) => { setAthleteMode(event.target.value === "existing" ? "existing" : "new"); setFormError(""); }}><option value="new">Create new athlete</option><option value="existing">Choose existing athlete</option></select></label>
              {athleteMode === "existing" ? <label>Existing client<select name="participantId" required defaultValue=""><option value="">Select a client</option>{participants.filter((person) => !person.archivedAt && !registrations.some((item) => item.campId === selected.id && item.participantId === person.id && item.status !== "withdrawn")).sort((a, b) => fullName(a).localeCompare(fullName(b))).map((person) => <option key={person.id} value={person.id}>{fullName(person)}</option>)}</select></label> : <>
                <div className="form-row"><label>First name<input name="firstName" required maxLength={80} /></label><label>Last name <span className="optional-label">Optional</span><input name="lastName" maxLength={80} /></label></div>
                <div className="form-row"><label>Email<input name="email" type="email" /></label><label>Phone<input name="phone" type="tel" /></label></div>
                <div className="form-row"><label>Guardian name<input name="guardianName" /></label><label>Guardian email<input name="guardianEmail" type="email" /></label></div>
              </>}
              <p className="field-hint">If the camp is full, the athlete will be waitlisted. Existing withdrawn registrations retain payment and attendance history.</p>
              {formError && <p className="camp-alert" role="alert">{formError}</p>}{modalNotice && <p className="camp-alert camp-alert-info" role="status">{modalNotice}</p>}
              <div className="modal-actions"><button className="secondary-button" type="button" onClick={closeModal}>Cancel</button><button className="secondary-button" type="submit" value="again" disabled={saving}>Save and add another</button><button className="primary-button" type="submit" disabled={saving}>{saving ? "Saving…" : "Add athlete"}</button></div>
            </form>
          </section>
        </div>
      )}

      {modal?.type === "edit-athlete" && (() => {
        const athlete = participants.find((item) => item.id === modal.participantId);
        if (!athlete) return null;
        return <div className="modal-backdrop" onMouseDown={backdropClose}>
          <section aria-labelledby="edit-camp-athlete-title" aria-modal="true" className="camp-modal" role="dialog">
            <div className="modal-heading"><div><h2 id="edit-camp-athlete-title">Edit athlete details</h2><p>{fullName(athlete)}</p></div><button className="icon-button" aria-label="Close dialog" onClick={closeModal} type="button"><X size={19} /></button></div>
            <form className="camp-form" onSubmit={saveCampProfile}>
              <div className="form-row"><label>First name<input name="firstName" defaultValue={athlete.firstName} required maxLength={80} /></label><label>Last name <span className="optional-label">Optional</span><input name="lastName" defaultValue={athlete.lastName} maxLength={80} /></label></div>
              <label>Date of birth<input name="dateOfBirth" type="date" defaultValue={athlete.dateOfBirth} /></label>
              <div className="form-row"><label>Email<input name="email" type="email" defaultValue={athlete.email} /></label><label>Phone<input name="phone" type="tel" defaultValue={athlete.phone} /></label></div>
              <div className="form-row"><label>Guardian name<input name="guardianName" defaultValue={athlete.guardianName} /></label><label>Guardian email<input name="guardianEmail" type="email" defaultValue={athlete.guardianEmail} /></label></div>
              {formError && <p className="camp-alert" role="alert">{formError}</p>}
              <div className="modal-actions"><button className="secondary-button" type="button" onClick={closeModal}>Cancel</button><button className="primary-button" type="submit" disabled={saving}>{saving ? "Saving…" : "Save changes"}</button></div>
            </form>
          </section>
        </div>;
      })()}

    </AppShell>
  );
}

export default function CampsPage() {
  return (
    <Suspense fallback={null}>
      <CampRoster />
    </Suspense>
  );
}
