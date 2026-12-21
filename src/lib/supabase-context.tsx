"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { createBrowserClient } from "@supabase/ssr";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { Activity, ArrowRight, LockKeyhole, Mail } from "lucide-react";

type SupabaseContextValue = {
  client: SupabaseClient | null;
  session: Session | null;
  loading: boolean;
  portalOnly: boolean;
  staffAccessStatus: "signed_out" | "client" | "super_admin" | "pending" | "approved" | "rejected";
};

const SupabaseContext = createContext<SupabaseContextValue | null>(null);

export function useSupabase() {
  const context = useContext(SupabaseContext);
  if (!context) throw new Error("useSupabase must be used within SupabaseProvider");
  return context;
}

function AuthenticationScreen({ client }: { client: SupabaseClient }) {
  const [isSignUp, setIsSignUp] = useState(false);
  const [accountType, setAccountType] = useState<"client" | "staff">("client");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    const values = new FormData(event.currentTarget);
    const email = String(values.get("email")).trim();
    const password = String(values.get("password"));

    const result = isSignUp
      ? await client.auth.signUp({ email, password, options: { data: { account_type: accountType } } })
      : await client.auth.signInWithPassword({ email, password });

    setBusy(false);
    if (result.error) {
      setError(result.error.message);
      return;
    }
    if (isSignUp && !result.data.session) {
      setMessage(accountType === "staff"
        ? "Registration received. Confirm your email, then wait for the super administrator to approve staff access."
        : "Registration received. Confirm your email, then complete your client profile for Stride review.");
    }
  }

  return (
    <main className="auth-screen">
      <section className="auth-card" aria-labelledby="auth-title">
        <a className="brand auth-brand" href="#top" aria-label="Stride home">
          <span className="brand-mark"><Activity size={20} strokeWidth={2.6} /></span>
          <span>stride<span className="brand-light">camp</span></span>
        </a>
        <div className="auth-intro">
          <span className="auth-lock"><LockKeyhole size={19} /></span>
          <p className="eyebrow">YOUR CAMP WORKSPACE</p>
          <h1 id="auth-title">{isSignUp ? "Create your account" : "Welcome back"}</h1>
          <p>{isSignUp ? "Choose how you will use Stride before creating your account." : "Sign in to access your approved Stride portal."}</p>
        </div>
        <form className="auth-form" onSubmit={submit}>
          {isSignUp && <fieldset className="auth-role-picker"><legend>Account type</legend><div className="auth-role-options"><label className={accountType === "client" ? "auth-role-selected" : ""}><input checked={accountType === "client"} name="account_type" onChange={() => setAccountType("client")} type="radio" value="client" /><strong>Client</strong><span>Join a camp and manage your own profile.</span></label><label className={accountType === "staff" ? "auth-role-selected" : ""}><input checked={accountType === "staff"} name="account_type" onChange={() => setAccountType("staff")} type="radio" value="staff" /><strong>Staff</strong><span>Apply to help manage Stride camps.</span></label></div></fieldset>}
          <label>Email address<span className="auth-input-wrap"><Mail size={16} /><input autoComplete="email" name="email" placeholder="you@example.com" required type="email" /></span></label>
          <label>Password<span className="auth-input-wrap"><LockKeyhole size={16} /><input autoComplete={isSignUp ? "new-password" : "current-password"} minLength={8} name="password" placeholder="At least 8 characters" required type="password" /></span></label>
          {error && <p className="auth-error" role="alert">{error}</p>}
          {message && <p className="auth-message" role="status">{message}</p>}
          <button className="primary-button auth-submit" disabled={busy} type="submit">{busy ? "Please wait…" : isSignUp ? "Create account" : "Sign in"}<ArrowRight size={16} /></button>
        </form>
        <p className="auth-toggle">{isSignUp ? "Already have an account?" : "New to Stride?"}<button onClick={() => { setIsSignUp(!isSignUp); setError(""); setMessage(""); }} type="button">{isSignUp ? "Sign in" : "Create an account"}</button></p>
        <p className="auth-footnote">Your Stride data is private to your account. <Link href="/">Back to Stride home</Link></p>
      </section>
    </main>
  );
}

function isValidHttpUrl(value: string | undefined): value is string {
  if (!value) return false;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function SupabaseProvider({ children }: { children: ReactNode }) {
  const rawPathname = usePathname();
  const pathname = rawPathname === "/telegram/attendance" ? "/portal" : rawPathname;
  const router = useRouter();
  const isTelegramAttendance = rawPathname === "/telegram/attendance";
  const isPublicMarketing = pathname === "/" || pathname === "/login" || pathname === "/signup";
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
    || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const client = useMemo(() => {
    const normalizedUrl = url?.trim();
    const normalizedKey = key?.trim();
    if (!isValidHttpUrl(normalizedUrl) || !normalizedKey) return null;
    return createBrowserClient(normalizedUrl, normalizedKey);
  }, [url, key]);
  const [session, setSession] = useState<Session | null>(null);
  const [portalOnly, setPortalOnly] = useState(false);
  const [staffAccessStatus, setStaffAccessStatus] = useState<SupabaseContextValue["staffAccessStatus"]>("signed_out");
  const [loading, setLoading] = useState(Boolean(client));

  async function isClientAccount(currentSession: Session | null) {
    if (!currentSession || !client) return false;
    if (currentSession.user.user_metadata?.account_type === "client") return true;
    const [participantResult, requestResult] = await Promise.all([
      client.from("participants").select("id").eq("portal_user_id", currentSession.user.id).maybeSingle(),
      client.from("client_portal_requests").select("id").eq("user_id", currentSession.user.id).maybeSingle(),
    ]);
    return Boolean(participantResult.data || requestResult.data);
  }

  useEffect(() => {
    if (!client) return;

    let mounted = true;
    const loadingTimeout = window.setTimeout(() => {
      if (mounted) setLoading(false);
    }, 8000);
    client.auth.getSession()
      .then(async ({ data, error }) => {
        if (!mounted) return;
        if (error) console.error("Unable to read the Supabase session:", error.message);
        setSession(data.session);
        setPortalOnly(await isClientAccount(data.session));
        const access = data.session ? await client.rpc("get_staff_access_status") : { data: "signed_out" };
        setStaffAccessStatus((access.data as SupabaseContextValue["staffAccessStatus"]) || "approved");
        setLoading(false);
      })
      .catch((error: unknown) => {
        if (!mounted) return;
        console.error("Unable to initialize Supabase auth:", error);
        setLoading(false);
      });

    const { data: { subscription } } = client.auth.onAuthStateChange((_event, currentSession) => {
      window.clearTimeout(loadingTimeout);
      setSession(currentSession);
      void Promise.all([
        isClientAccount(currentSession),
        currentSession ? client.rpc("get_staff_access_status") : Promise.resolve({ data: "signed_out" }),
      ]).then(([clientOnly, access]) => {
        setPortalOnly(clientOnly);
        setStaffAccessStatus((access.data as SupabaseContextValue["staffAccessStatus"]) || "approved");
        setLoading(false);
      });
    });

    return () => {
      mounted = false;
      window.clearTimeout(loadingTimeout);
      subscription.unsubscribe();
    };
  // isClientAccount only uses the current memoized client and is intentionally
  // kept inside this auth lifecycle rather than rerunning on every render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client]);

  useEffect(() => {
    if (!loading && portalOnly && pathname !== "/portal" && !isTelegramAttendance) router.replace("/portal");
  }, [isTelegramAttendance, loading, pathname, portalOnly, router]);

  const value = useMemo(() => ({ client, session, loading, portalOnly, staffAccessStatus }), [client, session, loading, portalOnly, staffAccessStatus]);

  if (loading) {
    return <main className="auth-screen"><div className="auth-loading"><Activity size={22} />Loading your workspace…</div></main>;
  }

  if (isPublicMarketing && !session) {
    return <SupabaseContext.Provider value={value}>{children}</SupabaseContext.Provider>;
  }

  if (session && !portalOnly && ["pending", "rejected"].includes(staffAccessStatus) && pathname !== "/portal" && !isTelegramAttendance) {
    return <main className="auth-screen"><section className="auth-card"><span className="auth-lock"><LockKeyhole size={19} /></span><p className="eyebrow">STAFF ACCESS</p><h1>{staffAccessStatus === "pending" ? "Approval pending" : "Access not approved"}</h1><p>{staffAccessStatus === "pending" ? "Your registration has been sent to the primary super administrator for review." : "The primary super administrator has not approved this staff account."}</p><button className="secondary-button" onClick={() => void client?.auth.signOut()} type="button">Sign out</button></section></main>;
  }

  return (
    <SupabaseContext.Provider value={value}>
      {client && !session && !pathname.startsWith("/portal") ? <AuthenticationScreen client={client} /> : portalOnly && pathname !== "/portal" ? <main className="auth-screen"><div className="auth-loading">Opening your client portal…</div></main> : children}
    </SupabaseContext.Provider>
  );
}
