/**
 * M4.2 — جفت‌سازی تلگرام با Bot API ساختگی.
 * گواه اتصال به تلگرام واقعی نیست (A25 بخشی از pair و callback منقضی).
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createHarness, type Harness, type TestClient } from '../support/harness.ts';

const BOT_TOKEN = '111111111:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const OWNER_TG = 4242;
const STRANGER_TG = 9999;

function privateMessage(updateId: number, fromId: number, text: string) {
  return {
    update_id: updateId,
    message: {
      message_id: updateId,
      date: 1_700_000_000,
      chat: { id: fromId, type: 'private' as const },
      from: { id: fromId, is_bot: false },
      text,
    },
  };
}

let harness: Harness;
let owner: TestClient;
const ws = (): { workspace_id: string } => ({ workspace_id: owner.workspaceId });

before(async () => {
  harness = await createHarness();
  owner = await harness.owner();
});
after(async () => {
  await harness.close();
});

describe('M4.2 — جفت‌سازی تلگرام (mock)', () => {
  it('توکن در پاسخ بازنمایی نمی‌شود و بدون توکن کد pair ساخته نمی‌شود', async () => {
    const before = await owner.ok('telegramStatus', { params: ws() });
    assert.equal(before.has_token, false);
    assert.equal(before.paired, false);
    await owner.fail('createTelegramPairCode', 'VALIDATION_FAILED', { params: ws() });
    const saved = await owner.ok('saveTelegramToken', { params: ws(), body: { token: BOT_TOKEN } });
    assert.equal(saved.has_token, true);
    assert.equal(saved.status, 'needs_pair');
    assert.equal(JSON.stringify(saved).includes(BOT_TOKEN), false);
    assert.equal(harness.logs.some((line) => line.includes(BOT_TOKEN)), false);
  });

  it('کد pair مالک را جفت می‌کند و تکرار update نادیده گرفته می‌شود', async () => {
    const pair = await owner.ok('createTelegramPairCode', { params: ws() });
    assert.equal(pair.code.length, 8);
    harness.telegram.updates = [privateMessage(10, OWNER_TG, pair.code), privateMessage(10, OWNER_TG, pair.code)];
    const first = await owner.ok('pollTelegram', { params: ws() });
    assert.equal(first.processed, 1);
    assert.equal(first.skipped, 1);
    const status = await owner.ok('telegramStatus', { params: ws() });
    assert.equal(status.paired, true);
    assert.equal(status.telegram_user_id, String(OWNER_TG));
    assert.ok(harness.telegram.sent.some((item) => item.text.includes('جفت‌سازی')));
  });

  it('A25 — کاربر ناشناس و callback منقضی اجرا نمی‌شوند', async () => {
    harness.telegram.sent = [];
    const expired = Math.floor(harness.clock.now.getTime() / 1000) - 60;
    harness.telegram.updates = [
      privateMessage(11, STRANGER_TG, '/stop'),
      {
        update_id: 12,
        callback_query: {
          id: 'cb1',
          from: { id: STRANGER_TG, is_bot: false },
          data: `approve:00000000-0000-4000-8000-000000000099:deadbeef:${expired}`,
          message: { message_id: 1, date: 1, chat: { id: STRANGER_TG, type: 'private' } },
        },
      },
      {
        update_id: 13,
        callback_query: {
          id: 'cb2',
          from: { id: OWNER_TG, is_bot: false },
          data: `approve:00000000-0000-4000-8000-000000000099:deadbeef:${expired}`,
          message: { message_id: 2, date: 1, chat: { id: OWNER_TG, type: 'private' } },
        },
      },
    ];
    await owner.ok('pollTelegram', { params: ws() });
    assert.ok(harness.telegram.sent.some((item) => item.text.includes('مالک جفت‌شده')));
    assert.ok(harness.telegram.sent.some((item) => item.text.includes('منقضی')));
    const status = await owner.ok('telegramStatus', { params: ws() });
    assert.equal(status.telegram_user_id, String(OWNER_TG));
  });

  it('پس از خطای موقت poll، جفت‌سازی حفظ می‌شود و وضعیت paired برمی‌گردد', async () => {
    const before = await owner.ok('telegramStatus', { params: ws() });
    assert.equal(before.paired, true);
    harness.telegram.failGetUpdates = true;
    await owner.ok('pollTelegram', { params: ws() });
    const failed = await owner.ok('telegramStatus', { params: ws() });
    assert.equal(failed.paired, true);
    assert.equal(failed.status, 'error');
    assert.equal(failed.last_error_code, 'PROVIDER_UNAVAILABLE');
    harness.telegram.failGetUpdates = false;
    harness.telegram.updates = [];
    await owner.ok('pollTelegram', { params: ws() });
    const recovered = await owner.ok('telegramStatus', { params: ws() });
    assert.equal(recovered.paired, true);
    assert.equal(recovered.status, 'paired');
    assert.equal(recovered.last_error_code, null);
  });

  it('کد منقضی رد می‌شود', async () => {
    const pair = await owner.ok('createTelegramPairCode', { params: ws() });
    harness.clock.now = new Date(harness.clock.now.getTime() + 11 * 60_000);
    harness.telegram.updates = [privateMessage(20, OWNER_TG, pair.code)];
    await owner.ok('pollTelegram', { params: ws() });
    assert.ok(harness.telegram.sent.some((item) => item.text.includes('منقضی')));
  });
});

describe('M4.3 — فرمان مدیریتی تلگرام (mock)', () => {
  it('توقف بدون زمینهٔ برند اجرا نمی‌شود', async () => {
    const seeded = await owner.ok('seedSampleBrands', { params: ws() });
    assert.ok(seeded.items.length >= 1);
    harness.telegram.sent = [];
    harness.telegram.updates = [privateMessage(30, OWNER_TG, '/stop')];
    await owner.ok('pollTelegram', { params: ws() });
    assert.ok(harness.telegram.sent.some((item) => item.text.includes('زمینهٔ برند')));
    const status = await owner.ok('telegramStatus', { params: ws() });
    assert.equal(status.selected_brand_id, null);
  });

  it('انتخاب برند، وضعیت و توقف سیاست همان برند را عوض می‌کند', async () => {
    const brands = await owner.ok('listBrands', { params: ws() });
    const target = brands.items.find((item) => item.status === 'active');
    assert.ok(target);
    harness.telegram.sent = [];
    harness.telegram.updates = [
      privateMessage(31, OWNER_TG, '/brands'),
      privateMessage(32, OWNER_TG, `/brand ${target.name}`),
    ];
    await owner.ok('pollTelegram', { params: ws() });
    const afterSelect = await owner.ok('telegramStatus', { params: ws() });
    assert.ok(afterSelect.selected_brand_id);
    assert.ok(afterSelect.selected_brand_name);

    harness.telegram.sent = [];
    harness.telegram.updates = [privateMessage(33, OWNER_TG, '/status')];
    await owner.ok('pollTelegram', { params: ws() });
    assert.ok(harness.telegram.sent.some((item) => item.text.includes(afterSelect.selected_brand_name ?? '')));

    const before = await owner.ok('getPolicy', {
      params: { workspace_id: owner.workspaceId, brand_id: afterSelect.selected_brand_id as string },
    });
    assert.equal(before.authority.paused, false);

    harness.telegram.sent = [];
    harness.telegram.updates = [privateMessage(34, OWNER_TG, '/stop')];
    await owner.ok('pollTelegram', { params: ws() });
    assert.ok(harness.telegram.sent.some((item) => item.text.includes('توقف ثبت شد')));

    const after = await owner.ok('getPolicy', {
      params: { workspace_id: owner.workspaceId, brand_id: afterSelect.selected_brand_id as string },
    });
    assert.equal(after.authority.paused, true);
    assert.ok(after.revision > before.revision);

    const other = brands.items.find((item) => item.id !== afterSelect.selected_brand_id && item.status === 'active');
    if (other) {
      const otherPolicy = await owner.ok('getPolicy', {
        params: { workspace_id: owner.workspaceId, brand_id: other.id },
      });
      assert.equal(otherPolicy.authority.paused, false);
    }
  });

  it('دکمهٔ تأیید نامعتبر یا قصد ناموجود اجرا نمی‌شود', async () => {
    harness.telegram.sent = [];
    const future = Math.floor(harness.clock.now.getTime() / 1000) + 600;
    harness.telegram.updates = [
      {
        update_id: 40,
        callback_query: {
          id: 'cb-missing',
          from: { id: OWNER_TG, is_bot: false },
          data: `approve:00000000-0000-4000-8000-000000000001:aaaaaaaaaaaa:${future}`,
          message: { message_id: 9, date: 1, chat: { id: OWNER_TG, type: 'private' } },
        },
      },
    ];
    await owner.ok('pollTelegram', { params: ws() });
    assert.ok(harness.telegram.sent.some((item) => item.text.includes('پیدا نشد')));
  });
});
