import { StudioError } from '@studio/contracts';

/**
 * کلاینت Bot API تلگرام (S06). میزبان پیش‌فرض فقط api.telegram.org است تا SSRF نشود.
 * fetch تزریقی / دامنهٔ ‎.invalid فقط آزمون است و گواه ربات زنده نیست.
 */

export const TELEGRAM_API_ORIGIN = 'https://api.telegram.org';
export type TelegramFetch = (input: string, init?: RequestInit) => Promise<Response>;

export interface TelegramUser {
  id: number;
  is_bot: boolean;
  username?: string;
}

export interface TelegramChat {
  id: number;
  type: string;
}

export interface TelegramMessage {
  message_id: number;
  date: number;
  chat: TelegramChat;
  from?: TelegramUser;
  text?: string;
}

export interface TelegramCallbackQuery {
  id: string;
  from: TelegramUser;
  data?: string;
  message?: TelegramMessage;
}

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
}

export interface TelegramApiOptions {
  fetch?: TelegramFetch;
  /** فقط آزمون؛ در اجرا باید api.telegram.org باشد. */
  origin?: string;
}

interface ApiOk<T> {
  ok: true;
  result: T;
}

function assertOrigin(origin: string): string {
  const url = new URL(origin);
  const host = url.hostname.toLowerCase();
  const allowed = host === 'api.telegram.org' || host.endsWith('.invalid') || host.endsWith('.test');
  if (url.protocol !== 'https:' || url.username || url.password || !allowed) {
    throw new StudioError('VALIDATION_FAILED', {
      message_fa: 'فقط API رسمی تلگرام یا میزبان آزمون مجاز است.',
    });
  }
  return url.origin;
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export function createTelegramApi(options: TelegramApiOptions = {}) {
  const origin = assertOrigin(options.origin ?? TELEGRAM_API_ORIGIN);
  const transport = options.fetch ?? (globalThis.fetch as TelegramFetch);

  const call = async <T>(token: string, method: string, body?: Record<string, unknown>): Promise<T> => {
    const url = `${origin}/bot${token}/${method}`;
    let response: Response;
    try {
      response = await transport(url, {
        method: body ? 'POST' : 'GET',
        headers: body ? { 'content-type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        redirect: 'error',
      });
    } catch {
      throw new StudioError('PROVIDER_UNAVAILABLE', { message_fa: 'ربات تلگرام در دسترس نیست.' });
    }
    if (response.status === 401 || response.status === 403) {
      throw new StudioError('AUTH_EXPIRED', { message_fa: 'توکن ربات تلگرام نامعتبر یا منقضی است.' });
    }
    if (response.status === 429) {
      throw new StudioError('RATE_LIMITED', { message_fa: 'محدودیت نرخ تلگرام.' });
    }
    if (!response.ok) {
      throw new StudioError('PROVIDER_UNAVAILABLE', { message_fa: 'پاسخ نامعتبر از تلگرام.' });
    }
    const json = (await readJson(response)) as ApiOk<T> | { ok?: false } | null;
    if (!json || json.ok !== true) {
      throw new StudioError('UNKNOWN_OUTCOME', { message_fa: 'نتیجهٔ فراخوان تلگرام نامعلوم است.' });
    }
    return json.result;
  };

  return {
    origin,
    getMe(token: string): Promise<TelegramUser> {
      return call(token, 'getMe');
    },
    getUpdates(token: string, offset: number): Promise<TelegramUpdate[]> {
      return call(token, 'getUpdates', { offset, timeout: 0, allowed_updates: ['message', 'callback_query'] });
    },
    sendMessage(
      token: string,
      chatId: number,
      text: string,
      replyMarkup?: Record<string, unknown>,
    ): Promise<{ message_id: number }> {
      return call(token, 'sendMessage', {
        chat_id: chatId,
        text,
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      });
    },
  };
}

export type TelegramApi = ReturnType<typeof createTelegramApi>;
