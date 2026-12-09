/**
 * آزمون کلاینت تلگرام با HTTP ساختگی. گواه ربات واقعی نیست.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { StudioError } from '@studio/contracts';
import { createTelegramApi, type TelegramFetch } from './index.ts';

const ORIGIN = 'https://telegram.example.invalid';
const TOKEN = 'test-bot-token';

function mockApi(handler: (method: string, body: unknown) => unknown): TelegramFetch {
  return async (input, init) => {
    const url = new URL(input);
    const method = url.pathname.split('/').pop() ?? '';
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    const result = handler(method, body);
    return Response.json({ ok: true, result });
  };
}

describe('کلاینت Bot API تلگرام', () => {
  it('میزبان غیرمجاز را رد می‌کند', () => {
    assert.throws(
      () => createTelegramApi({ origin: 'https://evil.example' }),
      (error: unknown) => error instanceof StudioError && error.code === 'VALIDATION_FAILED',
    );
  });

  it('getMe و getUpdates و sendMessage را روی دامنهٔ آزمون صدا می‌زند', async () => {
    const calls: string[] = [];
    const api = createTelegramApi({
      origin: ORIGIN,
      fetch: mockApi((method, body) => {
        calls.push(method);
        if (method === 'getMe') return { id: 1, is_bot: true, username: 'studio_bot' };
        if (method === 'getUpdates') return [{ update_id: 9, message: { message_id: 1, date: 1, chat: { id: 2, type: 'private' }, text: 'hi' } }];
        if (method === 'sendMessage') {
          assert.equal((body as { chat_id: number }).chat_id, 2);
          return { message_id: 3 };
        }
        throw new Error(method);
      }),
    });
    assert.equal((await api.getMe(TOKEN)).is_bot, true);
    assert.equal((await api.getUpdates(TOKEN, 0))[0]?.update_id, 9);
    assert.equal((await api.sendMessage(TOKEN, 2, 'ok')).message_id, 3);
    assert.deepEqual(calls, ['getMe', 'getUpdates', 'sendMessage']);
  });

  it('401 را AUTH_EXPIRED می‌کند', async () => {
    const api = createTelegramApi({
      origin: ORIGIN,
      fetch: async () => new Response('{"ok":false}', { status: 401 }),
    });
    await assert.rejects(api.getMe(TOKEN), (error: unknown) => error instanceof StudioError && error.code === 'AUTH_EXPIRED');
  });
});
