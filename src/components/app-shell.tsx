"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Activity, CalendarDays, CheckSquare, ClipboardList, Clock3, Dumbbell, Menu, MessageCircle, Plus, Search, Settings, ShieldCheck, UserCog, Users, X } from "lucide-react";
import { useSupabase } from "@/lib/supabase-context";

type Props = {
  active: "dashboard" | "camps" | "clients" | "calendar" | "payments" | "reports" | "workouts" | "settings" | "approvals" | "staff" | "trainers" | "followups" | "communications" | "action-plan";
  breadcrumb: string;
  campCount: number;
  athleteCount: number;
  approvalCount?: number;
  paymentCount?: number;
  search?: { value: string; onChange: (value: string) => void; label: string };
  tabs?: Array<{ label: string; href: string; active?: boolean }>;
  children: ReactNode;
};

export function AppShell({ active, breadcrumb, campCount, athleteCount, approvalCount, paymentCount, search, tabs, children }: Props) {
  const { client, session, staffAccessStatus } = useSupabase();
  const [navOpen, setNavOpen] = useState(false);
  const email = session?.user.email ?? "";
  const initials = client ? (email.slice(0, 2).toUpperCase() || "AC") : "JD";
  const closeNav = () => setNavOpen(false);

  return (
    <div className="app-shell" id="top">
      {navOpen && <div className="nav-backdrop" onClick={closeNav} aria-hidden="true" />}
      <aside className={`sidebar ${navOpen ? "sidebar-open" : ""}`}>
        <Link className="brand" href="/" aria-label="Stride home" onClick={closeNav}>
          <span className="brand-mark"><Activity size={20} strokeWidth={2.6} /></span>
          <span>stride<span className="brand-light">camp</span></span>
        </Link>

        <div className="workspace-switcher">
          <div className="workspace-avatar">S</div>
          <div className="workspace-copy"><strong>Stride Athletics</strong><span>{client ? email : "Demo workspace"}</span></div>
        </div>

        <nav aria-label="Main navigation" className="main-nav">
          <div className="nav-section">
            <p className="nav-label">OVERVIEW</p>
            <Link aria-current={active === "dashboard" ? "page" : undefined} className={`nav-link ${active === "dashboard" ? "nav-link-active" : ""}`} href="/" onClick={closeNav}><Activity size={18} />Dashboard</Link>
          </div>
          <div className="nav-section">
            <p className="nav-label">GLOBAL AREAS</p>
            <Link aria-current={active === "camps" ? "page" : undefined} className={`nav-link ${active === "camps" ? "nav-link-active" : ""}`} href="/camps" onClick={closeNav}><CalendarDays size={18} />Camps<span className="nav-count">{campCount}</span></Link>
            <Link aria-current={active === "clients" ? "page" : undefined} className={`nav-link ${active === "clients" ? "nav-link-active" : ""}`} href="/participants" onClick={closeNav}><Users size={18} />Clients<span className="nav-count">{athleteCount}</span></Link>
            <Link aria-current={active === "trainers" ? "page" : undefined} className={`nav-link ${active === "trainers" ? "nav-link-active" : ""}`} href="/trainers" onClick={closeNav}><UserCog size={18} />Trainers</Link>
            <Link aria-current={active === "workouts" ? "page" : undefined} className={`nav-link ${active === "workouts" ? "nav-link-active" : ""}`} href="/workouts" onClick={closeNav}><Dumbbell size={18} />Workouts</Link>
          </div>
          <div className="nav-section">
            <p className="nav-label">OPERATIONS</p>
            <Link aria-current={active === "followups" ? "page" : undefined} className={`nav-link ${active === "followups" ? "nav-link-active" : ""}`} href="/followups" onClick={closeNav}><CheckSquare size={18} />Attendance follow-up</Link>
            <Link aria-current={active === "communications" ? "page" : undefined} className={`nav-link ${active === "communications" ? "nav-link-active" : ""}`} href="/communications" onClick={closeNav}><MessageCircle size={18} />Messages</Link>
            <Link aria-current={active === "action-plan" ? "page" : undefined} className={`nav-link ${active === "action-plan" ? "nav-link-active" : ""}`} href="/action-plan" onClick={closeNav}><ClipboardList size={18} />Action plan</Link>
          </div>
          <div className="nav-section">
            <p className="nav-label">ADMINISTRATION</p>
            {staffAccessStatus === "super_admin" && <Link aria-current={active === "approvals" ? "page" : undefined} className={`nav-link ${active === "approvals" ? "nav-link-active" : ""}`} href="/portal/approvals" onClick={closeNav}><CheckSquare size={18} />Reviews{approvalCount ? <span className="nav-count nav-count-attention">{approvalCount}</span> : null}</Link>}
            {staffAccessStatus === "super_admin" && <Link aria-current={active === "staff" ? "page" : undefined} className={`nav-link ${active === "staff" ? "nav-link-active" : ""}`} href="/staff" onClick={closeNav}><Settings size={18} />Staff & access</Link>}
            {staffAccessStatus === "super_admin" && <div className="nav-admin-note"><ShieldCheck size={14} /><span>Super admin controls enabled</span></div>}
          </div>
        </nav>

        <div className="sidebar-bottom">
          <div className="help-card">
            <div className="help-icon"><Activity size={16} /></div>
            <strong>Keep your camps moving</strong>
            <p>Open a global area, then use its tabs to move through the related work.</p>
          </div>
          {client ? (
            <div className="profile-button">
              <span className="profile-avatar">{initials}</span>
              <span className="profile-copy"><strong>{email}</strong><span>Signed in</span></span>
              <button className="sign-out-button" onClick={() => void client.auth.signOut()} type="button">Sign out</button>
            </div>
          ) : (
            <div className="profile-button">
              <span className="profile-avatar">JD</span>
              <span className="profile-copy"><strong>Jordan Davis</strong><span>Demo admin</span></span>
            </div>
          )}
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <button className="icon-button mobile-menu" onClick={() => setNavOpen(!navOpen)} aria-label="Toggle navigation" type="button">
            {navOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
          <div className="breadcrumbs"><span className="topbar-context-dot" /> <span>Stride workspace</span><span className="breadcrumb-slash">/</span><strong>{breadcrumb}</strong></div>
          <div className="topbar-actions">
            <details className="create-menu">
              <summary className="primary-button"><Plus size={16} />Create</summary>
              <div className="create-menu-panel" role="group" aria-label="Create new">
                <Link href="/?new=camp" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); setNavOpen(false); }}><CalendarDays size={16} />New camp</Link>
                <Link href="/?new=athlete" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); setNavOpen(false); }}><Users size={16} />Add client</Link>
                <Link href="/?new=session" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); setNavOpen(false); }}><Clock3 size={16} />Add session</Link>
              </div>
            </details>
            {search && (
              <label className="global-search"><Search size={17} /><input aria-label={search.label} placeholder={search.label} value={search.value} onChange={(event) => search.onChange(event.target.value)} /></label>
            )}
            <span className="topbar-avatar" aria-label={client ? email : "Jordan Davis"}>{initials}</span>
          </div>
        </header>
        {tabs?.length ? (
          <nav className="context-tabs" aria-label="Section navigation">
            {tabs.map((tab) => <Link className={`context-tab ${tab.active ? "context-tab-active" : ""}`} href={tab.href} key={tab.href} aria-current={tab.active ? "page" : undefined}>{tab.label}</Link>)}
          </nav>
        ) : null}
        {children}
      </main>
    </div>
  );
}
