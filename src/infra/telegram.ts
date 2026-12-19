/** Cliente de la API de Telegram. Con TELEGRAM_DRY_RUN=1 no llama a Telegram: guarda los mensajes en la tabla outbox. */
import type { Env } from "../env";

export interface InlineButton {
  text: string;
  callback_data?: string;
  url?: string;
}
export type Keyboard = InlineButton[][];

export interface TgUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
}
export interface TgPhotoSize {
  file_id: string;
  width: number;
  height: number;
  file_size?: number;
}
export interface TgMessage {
  message_id: number;
  chat: { id: number; type: string };
  from?: TgUser;
  date: number;
  text?: string;
  caption?: string;
  photo?: TgPhotoSize[];
  document?: { file_id: string; mime_type?: string; file_name?: string; file_size?: number };
}
export interface TgCallbackQuery {
  id: string;
  from: TgUser;
  message?: TgMessage;
  data?: string;
}
export interface TgUpdate {
  update_id: number;
  message?: TgMessage;
  edited_message?: TgMessage;
  callback_query?: TgCallbackQuery;
}

export class Telegram {
  constructor(private env: Env) {}

  private get dryRun() {
    return this.env.TELEGRAM_DRY_RUN === "1";
  }

  async call<T = unknown>(method: string, payload: Record<string, unknown>): Promise<T | null> {
    if (this.dryRun) {
      await this.env.DB.prepare("INSERT INTO outbox (method, payload) VALUES (?, ?)")
        .bind(method, JSON.stringify(payload))
        .run();
      if (method === "sendMessage") return { message_id: Math.floor(Math.random() * 1e6) } as T;
      return null;
    }
    const res = await fetch(`https://api.telegram.org/bot${this.env.TELEGRAM_BOT_TOKEN}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const json = (await res.json()) as { ok: boolean; result?: T; description?: string };
    if (!json.ok) {
      // "message is not modified" no es un error real
      if (!json.description?.includes("not modified")) console.error(`Telegram ${method} falló:`, json.description);
      return null;
    }
    return json.result ?? null;
  }

  send(chatId: number, text: string, keyboard?: Keyboard) {
    return this.call<{ message_id: number }>("sendMessage", {
      chat_id: chatId,
      text,
      parse_mode: "HTML",
      disable_web_page_preview: true,
      ...(keyboard ? { reply_markup: { inline_keyboard: keyboard } } : {}),
    });
  }

  edit(chatId: number, messageId: number, text: string, keyboard?: Keyboard) {
    return this.call("editMessageText", {
      chat_id: chatId,
      message_id: messageId,
      text,
      parse_mode: "HTML",
      disable_web_page_preview: true,
      reply_markup: { inline_keyboard: keyboard ?? [] },
    });
  }

  answer(callbackId: string, text?: string) {
    return this.call("answerCallbackQuery", { callback_query_id: callbackId, ...(text ? { text } : {}) });
  }

  typing(chatId: number) {
    return this.call("sendChatAction", { chat_id: chatId, action: "typing" });
  }

  /** Descarga un archivo de Telegram. El token nunca sale de este Worker. */
  async download(fileId: string): Promise<{ bytes: ArrayBuffer; path: string } | null> {
    if (this.dryRun) return null;
    const file = await this.call<{ file_path?: string; file_size?: number }>("getFile", { file_id: fileId });
    if (!file?.file_path) return null;
    const res = await fetch(`https://api.telegram.org/file/bot${this.env.TELEGRAM_BOT_TOKEN}/${file.file_path}`);
    if (!res.ok) return null;
    return { bytes: await res.arrayBuffer(), path: file.file_path };
  }
}

export const BOT_COMMANDS = [
  { command: "hoy", description: "Gastos de hoy" },
  { command: "semana", description: "Resumen de la semana" },
  { command: "mes", description: "Resumen del mes" },
  { command: "anio", description: "Resumen del año" },
  { command: "saldos", description: "Cuánta plata hay en cada cuenta" },
  { command: "ultimos", description: "Últimos registros (para corregir o borrar)" },
  { command: "deudas", description: "Lo que debes" },
  { command: "prestamos", description: "Lo que te deben" },
  { command: "fijos", description: "Pagos fijos: lo que toca esta semana y el total al mes" },
  { command: "deuda", description: "Registrar una deuda: /deuda Moto 6000000 debo 4500000 cuota 250000" },
  { command: "por", description: "Registrar un gasto de otra persona: /por mamá 20000 droguería" },
  { command: "casa", description: "Registrar en la casa: /casa 45000 mercado" },
  { command: "personal", description: "Registrar en lo personal: /personal 12000 almuerzo" },
  { command: "libro", description: "Cambiar dónde se guardan mis gastos por defecto" },
  { command: "saldo", description: "Ajustar el saldo real de una cuenta: /saldo nequi 85000" },
  { command: "recordatorio", description: "Hora del recordatorio diario: /recordatorio 20 o /recordatorio no" },
  { command: "panel", description: "Abrir el panel web" },
  { command: "ayuda", description: "Cómo usar el bot" },
];
