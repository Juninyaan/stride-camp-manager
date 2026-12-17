"use client";

import { Send } from "lucide-react";
import { useState } from "react";
import { useSupabase } from "@/lib/supabase-context";

export function TelegramTestButton() {
  const { session, staffAccessStatus } = useSupabase();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  if (!session || !["approved", "super_admin"].includes(staffAccessStatus)) return null;
  const accessToken = session.access_token;

  async function sendTest() {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/telegram/test", {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const result = await response.json() as { error?: string };
      setMessage(response.ok ? "Telegram sent" : result.error ?? "Telegram failed");
    } catch {
      setMessage("Telegram failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="telegram-test-control">
      <button className="secondary-button" disabled={busy} onClick={sendTest} type="button"><Send size={15} />{busy ? "Sending…" : "Test Telegram"}</button>
      {message && <span className="telegram-test-status" role="status">{message}</span>}
    </span>
  );
}
