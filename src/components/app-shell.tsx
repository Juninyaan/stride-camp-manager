"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Activity, ArrowRight, BarChart3, CalendarDays, CheckSquare, Clock3, CreditCard, Dumbbell, Menu, Plus, Search, Settings, ShieldCheck, UserCog, Users, X } from "lucide-react";
import { useSupabase } from "@/lib/supabase-context";

type Props = {
  active: "dashboard" | "camps" | "clients" | "calendar" | "payments" | "reports" | "workouts" | "settings" | "approvals" | "staff";
  breadcrumb: string;
  campCount: number;
  athleteCount: number;
  approvalCount?: number;
  paymentCount?: number;
  search?: { value: string; onChange: (value: string) => void; label: string };
  children: ReactNode;
};

export function AppShell({ active, breadcrumb, campCount, athleteCount, approvalCount, paymentCount, search, children }: Props) {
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
            <p className="nav-label">WORKSPACE</p>
            <Link aria-current={active === "dashboard" ? "page" : undefined} className={`nav-link ${active === "dashboard" ? "nav-link-active" : ""}`} href="/" onClick={closeNav}><Activity size={18} />Dashboard</Link>
            <Link aria-current={active === "camps" ? "page" : undefined} className={`nav-link ${active === "camps" ? "nav-link-active" : ""}`} href="/camps" onClick={closeNav}><CalendarDays size={18} />Camps<span className="nav-count">{campCount}</span></Link>
            <Link aria-current={active === "clients" ? "page" : undefined} className={`nav-link ${active === "clients" ? "nav-link-active" : ""}`} href="/participants" onClick={closeNav}><Users size={18} />Clients<span className="nav-count">{athleteCount}</span></Link>
          </div>
          <div className="nav-section">
            <p className="nav-label">OPERATIONS</p>
            <Link aria-current={active === "calendar" ? "page" : undefined} className={`nav-link ${active === "calendar" ? "nav-link-active" : ""}`} href="/schedule/monthly" onClick={closeNav}><Clock3 size={18} />Calendar</Link>
            <Link aria-current={active === "payments" ? "page" : undefined} className={`nav-link ${active === "payments" ? "nav-link-active" : ""}`} href="/payments" onClick={closeNav}><CreditCard size={18} />Payments{paymentCount ? <span className="nav-count nav-count-attention">{paymentCount}</span> : null}</Link>
            {staffAccessStatus === "super_admin" && <Link aria-current={active === "approvals" ? "page" : undefined} className={`nav-link ${active === "approvals" ? "nav-link-active" : ""}`} href="/portal/approvals" onClick={closeNav}><CheckSquare size={18} />Reviews{approvalCount ? <span className="nav-count nav-count-attention">{approvalCount}</span> : null}</Link>}
          </div>
          <div className="nav-section">
            <p className="nav-label">INSIGHTS & TOOLS</p>
            <Link aria-current={active === "reports" ? "page" : undefined} className={`nav-link ${active === "reports" ? "nav-link-active" : ""}`} href="/reports" onClick={closeNav}><BarChart3 size={18} />Reports</Link>
            <Link aria-current={active === "workouts" ? "page" : undefined} className={`nav-link ${active === "workouts" ? "nav-link-active" : ""}`} href="/workouts" onClick={closeNav}><Dumbbell size={18} />Workouts</Link>
          </div>
          <div className="nav-section">
            <p className="nav-label">ADMINISTRATION</p>
            <Link aria-current={active === "settings" ? "page" : undefined} className={`nav-link ${active === "settings" ? "nav-link-active" : ""}`} href="/trainers" onClick={closeNav}><Settings size={18} />Trainers</Link>
            {staffAccessStatus === "super_admin" && <Link aria-current={active === "staff" ? "page" : undefined} className={`nav-link ${active === "staff" ? "nav-link-active" : ""}`} href="/staff" onClick={closeNav}><UserCog size={18} />Staff manager</Link>}
            {staffAccessStatus === "super_admin" && <div className="nav-admin-note"><ShieldCheck size={14} /><span>Super admin controls enabled</span></div>}
          </div>
        </nav>

        <div className="sidebar-bottom">
          <div className="help-card">
            <div className="help-icon"><Activity size={16} /></div>
            <strong>Keep your camps moving</strong>
            <p>Record payments to confirm places, then take attendance as athletes arrive.</p>
            <Link href="/schedule/monthly" onClick={closeNav}>View calendar <ArrowRight size={14} /></Link>
          </div>
          {client ? (
            <button className="profile-button" onClick={() => client.auth.signOut()} type="button">
              <span className="profile-avatar">{initials}</span>
              <span className="profile-copy"><strong>{email}</strong><span>Click to sign out</span></span>
            </button>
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
        {children}
      </main>
    </div>
  );
}
