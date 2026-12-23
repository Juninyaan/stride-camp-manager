import { NextResponse } from "next/server";
import { isTelegramGroupMember, serviceClient, verifyTelegramInitData } from "@/lib/telegram-attendance";

export const dynamic = "force-dynamic";
type ActionBody = { action?: unknown; taskId?: unknown; status?: unknown; body?: unknown; title?: unknown };
const statuses = new Set(["yet_to_start", "ongoing", "on_hold", "completed"]);

async function authorize(request: Request) {
  const verified = verifyTelegramInitData(request.headers.get("x-telegram-init-data") || "", process.env.TELEGRAM_BOT_TOKEN || "");
  if (!verified) return { error: "Open this Action plan from Telegram again." } as const;
  if (!(await isTelegramGroupMember(verified.user.id))) return { error: "Only trainers in the Stride trainer group can use the Action plan." } as const;
  const client = serviceClient();
  if (!client) return { error: "The Action plan service is not configured." } as const;
  return { client, telegramUser: verified.user } as const;
}

async function notifyTelegram(message: string) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_ADMIN_CHAT_ID?.trim().replace(/^['"]|['"]$/g, "");
  if (!token || !chatId) return;
  await fetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chat_id: chatId, text: `Stride Camp Manager\n\n${message}` }), cache: "no-store" }).catch(() => null);
}

function actorName(user: { first_name?: string; last_name?: string; username?: string }) {
  return [user.first_name, user.last_name].filter(Boolean).join(" ") || (user.username ? `@${user.username}` : "Telegram trainer");
}

export async function GET(request: Request) {
  const auth = await authorize(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: 403 });
  const [tasksResult, subtasksResult, updatesResult] = await Promise.all([
    auth.client.from("action_tasks").select("id, title, description, category, status, priority, due_date, assigned_trainer_id, trainers:assigned_trainer_id(name)").order("due_date", { ascending: true, nullsFirst: false }),
    auth.client.from("action_task_subtasks").select("id, task_id, title, is_completed").order("sort_order", { ascending: true }),
    auth.client.from("action_task_updates").select("id, task_id, body, created_at").order("created_at", { ascending: false }),
  ]);
  if (tasksResult.error || subtasksResult.error || updatesResult.error) return NextResponse.json({ error: tasksResult.error?.message || subtasksResult.error?.message || updatesResult.error?.message || "Could not load the Action plan." }, { status: 500 });
  return NextResponse.json({ tasks: tasksResult.data || [], subtasks: subtasksResult.data || [], updates: updatesResult.data || [] });
}

export async function POST(request: Request) {
  const auth = await authorize(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: 403 });
  let body: ActionBody;
  try { body = await request.json() as ActionBody; } catch { return NextResponse.json({ error: "Invalid Action plan payload." }, { status: 400 }); }
  const action = typeof body.action === "string" ? body.action : "";
  const taskId = typeof body.taskId === "string" ? body.taskId : "";
  if (!taskId || !["status", "comment", "subtask"].includes(action)) return NextResponse.json({ error: "Choose a valid task update." }, { status: 400 });
  const taskResult = await auth.client.from("action_tasks").select("id, title, status, assigned_trainer_id").eq("id", taskId).maybeSingle();
  if (taskResult.error || !taskResult.data) return NextResponse.json({ error: "This task is no longer available." }, { status: 404 });
  const who = actorName(auth.telegramUser);
  if (action === "status") {
    const status = typeof body.status === "string" ? body.status : "";
    if (!statuses.has(status)) return NextResponse.json({ error: "Choose a valid status." }, { status: 400 });
    const result = await auth.client.from("action_tasks").update({ status, completed_at: status === "completed" ? new Date().toISOString() : null }).eq("id", taskId);
    if (result.error) return NextResponse.json({ error: result.error.message }, { status: 500 });
    await notifyTelegram(`Action status changed\nTask: ${taskResult.data.title}\nStatus: ${status.replaceAll("_", " ")}\nBy: ${who}`);
    return NextResponse.json({ ok: true });
  }
  const value = typeof body.body === "string" ? body.body.trim() : typeof body.title === "string" ? body.title.trim() : "";
  if (!value || value.length > 4000) return NextResponse.json({ error: "Write an update first." }, { status: 400 });
  const table = action === "comment" ? "action_task_updates" : "action_task_subtasks";
  const result = action === "comment"
    ? await auth.client.from(table).insert({ task_id: taskId, body: value }).select("id, task_id, body, created_at").single()
    : await auth.client.from(table).insert({ task_id: taskId, title: value }).select("id, task_id, title, is_completed").single();
  if (result.error) return NextResponse.json({ error: result.error.message }, { status: 500 });
  await notifyTelegram(`Action plan update\nTask: ${taskResult.data.title}\nUpdate: ${action === "comment" ? value : `New subtask: ${value}`}\nBy: ${who}`);
  return NextResponse.json({ ok: true, item: result.data });
}
