import type { Session } from "@supabase/supabase-js";

export type TelegramEvent =
  | "registration_created"
  | "medical_submitted"
  | "medical_updated"
  | "medical_reviewed"
  | "payment_updated"
  | "membership_updated"
  | "attendance_saved"
  | "staff_access_reviewed"
  | "client_access_reviewed"
  | "custom_message"
  | "action_task_assigned"
  | "action_task_updated"
  | "action_task_status_changed";

export async function notifyTelegram(
  session: Session | null,
  event: TelegramEvent,
  payload: Record<string, unknown> = {},
) {
  if (!session) return;
  try {
    await fetch("/api/telegram/notify", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ event, ...payload }),
    });
  } catch {
    // Telegram is an auxiliary notification channel. Never block a saved action.
  }
}
