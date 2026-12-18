// Cliente para hablar con el servidor de simulación como si fuera Telegram (sin red, sin bot real).
export const SIM_BASE = process.env.BASE_URL ?? "http://127.0.0.1:8788";
export const SIM_SECRET = "local-secret-123"; // el de .dev.vars.sim (solo simulación)
export const SIM_SETUP = "setup-local-12345";

let updateId = 1;
let msgId = 1000;

export async function outbox(base = SIM_BASE) {
  return (await fetch(`${base}/__dev/outbox`)).json();
}

export async function post(update, base = SIM_BASE) {
  const res = await fetch(`${base}/telegram`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": SIM_SECRET },
    body: JSON.stringify({ update_id: updateId++, ...update }),
  });
  if (!res.ok) throw new Error(`webhook ${res.status}`);
  return outbox(base);
}

export function say(user, text, base = SIM_BASE) {
  return post({ message: { message_id: msgId++, chat: { id: user.id, type: "private" }, from: user, date: 0, text } }, base);
}

export function tap(user, data, base = SIM_BASE) {
  return post({ callback_query: { id: String(msgId++), from: user, data, message: { message_id: 1, chat: { id: user.id, type: "private" }, date: 0 } } }, base);
}

export const plain = (s) => (s ?? "").replace(/<[^>]+>/g, "");
export const buttons = (m) => (m.reply_markup?.inline_keyboard ?? []).flat();
export const button = (out, label) => out.flatMap(buttons).find((b) => b.text.includes(label));

/** Pide /panel y devuelve el enlace de acceso (en local llega como texto). */
export async function panelLink(user, base = SIM_BASE) {
  const out = await say(user, "/panel", base);
  return button(out, "Abrir panel")?.url ?? plain(out[0]?.text).match(/https?:\/\/\S+/)?.[0];
}

export async function login(user, base = SIM_BASE) {
  const url = await panelLink(user, base);
  const res = await fetch(url.replace(/^https?:\/\/[^/]+/, base), { redirect: "manual" });
  return res.headers.get("set-cookie")?.split(";")[0];
}

export async function web(cookie, path, form, base = SIM_BASE) {
  const res = await fetch(`${base}${path}`, {
    method: form ? "POST" : "GET",
    redirect: "manual",
    headers: { cookie, ...(form ? { "content-type": "application/x-www-form-urlencoded", origin: base } : {}) },
    body: form ? new URLSearchParams(form).toString() : undefined,
  });
  return { status: res.status, location: res.headers.get("location"), body: await res.text() };
}
