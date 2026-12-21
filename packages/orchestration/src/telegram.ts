import { randomBytes } from 'node:crypto';
import type { TelegramApi, TelegramUpdate } from '@studio/connector-telegram';
import { StudioError, isStudioError, type TelegramOwnerStatus } from '@studio/contracts';
import { identityRepo, iso, telegramRepo } from '@studio/data';
import { processScrubber, sha256Hex } from '@studio/security';
import type { BrandService } from './brands.ts';
import { audit, type BrandCall, type StudioDeps, type WorkspaceCall } from './context.ts';
import type { ExecutionService } from './execution.ts';

const PAIR_TTL_MS = 10 * 60 * 1000;
const CALLBACK_TTL_MS = 10 * 60 * 1000;
const PAIR_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PAIR_LENGTH = 8;
const APPROVE_CALLBACK = /^approve:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):([0-9a-f]{8,64}):(\d+)$/i;

const HELP_FA = [
  'فرمان‌ها بدون مدل زبانی اجرا می‌شوند.',
  '/brands — فهرست برندها',
  '/brand شماره یا نام — انتخاب زمینه (الزامی برای وضعیت و توقف)',
  '/status — وضعیت برند انتخاب‌شده',
  '/stop — توقف انتشار تازهٔ همان برند (سیاست، نه میان‌بر)',
  '/pending — قصدهای منتظر تأیید؛ دکمهٔ تأیید ۱۰ دقیقه اعتبار دارد',
].join('\n');

function tokenBinding(workspaceId: string, secretId = 'telegram-bot') {
  return { workspace_id: workspaceId, brand_id: workspaceId, secret_id: secretId };
}

function randomPairCode(): string {
  const bytes = randomBytes(PAIR_LENGTH);
  let code = '';
  for (let i = 0; i < PAIR_LENGTH; i += 1) {
    code += PAIR_ALPHABET[(bytes[i] ?? 0) % PAIR_ALPHABET.length];
  }
  return code;
}

function normalizeCode(text: string): string | null {
  const trimmed = text.trim().replace(/\s+/g, '').toUpperCase();
  if (trimmed.length !== PAIR_LENGTH) return null;
  if (![...trimmed].every((ch) => PAIR_ALPHABET.includes(ch))) return null;
  return trimmed;
}

function latinDigits(text: string): string {
  return text.replace(/[۰-۹]/g, (ch) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(ch)));
}

function parseCommand(text: string): { name: string; arg: string } | null {
  const match = /^\/([a-zA-Z_]+)(?:@[A-Za-z0-9_]+)?(?:\s+([\s\S]+))?$/.exec(text.trim());
  if (!match?.[1]) return null;
  return { name: match[1].toLowerCase(), arg: (match[2] ?? '').trim() };
}

function parseApproveCallback(data: string): { intentId: string; hashPrefix: string; exp: number } | null {
  const match = APPROVE_CALLBACK.exec(data.trim());
  if (!match?.[1] || !match[2] || !match[3]) return null;
  return { intentId: match[1], hashPrefix: match[2].toLowerCase(), exp: Number(match[3]) };
}

function approvalCallbackData(intentId: string, payloadHash: string, now: Date): string {
  const exp = Math.floor((now.getTime() + CALLBACK_TTL_MS) / 1000);
  return `approve:${intentId}:${payloadHash.slice(0, 12)}:${exp}`;
}

export function createTelegramService(
  deps: StudioDeps,
  api: TelegramApi,
  services: { brands: BrandService; execution: ExecutionService },
) {
  function openToken(row: {
    workspace_id: string;
    token_ciphertext: Buffer | null;
    token_wrapped_key: Buffer | null;
    token_key_version: number | null;
  }): string | null {
    if (!row.token_ciphertext || !row.token_wrapped_key || row.token_key_version === null) return null;
    const token = deps.vault.open(
      {
        ciphertext: row.token_ciphertext,
        wrapped_key: row.token_wrapped_key,
        key_version: row.token_key_version,
      },
      tokenBinding(row.workspace_id),
    );
    processScrubber.register(token);
    return token;
  }

  async function selectedName(workspaceId: string, brandId: string | null): Promise<string | null> {
    if (!brandId) return null;
    try {
      const detail = await services.brands.get(
        { trace_id: 'telegram-status', workspace_id: workspaceId, brand_id: brandId, actor: { type: 'user', id: 'system', role: 'owner' } },
      );
      return detail.brand.name;
    } catch {
      return null;
    }
  }

  async function view(row: Awaited<ReturnType<typeof telegramRepo.getBot>>): Promise<TelegramOwnerStatus> {
    if (!row) {
      return {
        status: 'needs_token',
        has_token: false,
        paired: false,
        telegram_user_id: null,
        selected_brand_id: null,
        selected_brand_name: null,
        last_error_code: null,
        paired_at: null,
      };
    }
    const selected = row.selected_brand_id;
    return {
      status: row.status,
      has_token: row.token_ciphertext !== null,
      paired: row.telegram_user_id !== null && row.status !== 'needs_token' && row.status !== 'needs_pair',
      telegram_user_id: row.telegram_user_id == null ? null : String(row.telegram_user_id),
      selected_brand_id: selected,
      selected_brand_name: await selectedName(row.workspace_id, selected),
      last_error_code: row.last_error_code,
      paired_at: row.paired_at ? iso(row.paired_at) : null,
    };
  }

  async function reply(
    token: string,
    chatId: number,
    text: string,
    replyMarkup?: Record<string, unknown>,
  ): Promise<void> {
    try {
      await api.sendMessage(token, chatId, text, replyMarkup);
    } catch (error) {
      deps.logger.warn({ err: error }, 'telegram reply failed');
    }
  }

  async function ownerCall(workspaceId: string, brandId: string, traceId: string): Promise<BrandCall> {
    const userId = await deps.db.identity((tx) => identityRepo.findOwnerUserId(tx, workspaceId));
    if (!userId) {
      throw new StudioError('FORBIDDEN', { message_fa: 'مالک فضای کاری پیدا نشد.' });
    }
    return {
      trace_id: traceId,
      workspace_id: workspaceId,
      brand_id: brandId,
      actor: { type: 'user', id: userId, role: 'owner' },
    };
  }

  async function workspaceCall(workspaceId: string, traceId: string): Promise<WorkspaceCall> {
    const userId = await deps.db.identity((tx) => identityRepo.findOwnerUserId(tx, workspaceId));
    if (!userId) {
      throw new StudioError('FORBIDDEN', { message_fa: 'مالک فضای کاری پیدا نشد.' });
    }
    return {
      trace_id: traceId,
      workspace_id: workspaceId,
      actor: { type: 'user', id: userId, role: 'owner' },
    };
  }

  async function activeBrands(call: WorkspaceCall) {
    return (await services.brands.list(call)).filter((item) => item.status !== 'archived');
  }

  async function requireBrand(
    workspaceId: string,
    selectedBrandId: string | null,
    token: string,
    chatId: number,
  ): Promise<string | null> {
    if (selectedBrandId) return selectedBrandId;
    await reply(token, chatId, 'ابتدا برند را با /brands و /brand انتخاب کنید. زمینهٔ برند برای وضعیت و توقف الزامی است.');
    return null;
  }

  async function handleCommand(
    workspaceId: string,
    token: string,
    chatId: number,
    selectedBrandId: string | null,
    command: { name: string; arg: string },
    traceId: string,
  ): Promise<void> {
    const now = deps.now();
    if (command.name === 'start' || command.name === 'help') {
      await reply(token, chatId, HELP_FA);
      return;
    }
    const ws = await workspaceCall(workspaceId, traceId);
    if (command.name === 'brands' || (command.name === 'brand' && !command.arg)) {
      const items = await activeBrands(ws);
      if (items.length === 0) {
        await reply(token, chatId, 'برندی در این فضای کاری نیست.');
        return;
      }
      const lines = items.map((item, index) => `${index + 1}. ${item.name}${item.id === selectedBrandId ? ' (انتخاب‌شده)' : ''}`);
      await reply(token, chatId, `برندها:\n${lines.join('\n')}\n\nبا /brand شماره یا نام انتخاب کنید.`);
      return;
    }
    if (command.name === 'brand') {
      const items = await activeBrands(ws);
      const needle = latinDigits(command.arg).trim();
      const byIndex = /^\d+$/.test(needle) ? items[Number(needle) - 1] : undefined;
      const lower = needle.toLowerCase();
      const byId = items.find((item) => item.id === needle);
      const byName = items.filter((item) => item.name.toLowerCase() === lower);
      const byPrefix = items.filter((item) => item.name.toLowerCase().startsWith(lower));
      const picked = byIndex ?? byId ?? (byName.length === 1 ? byName[0] : undefined) ?? (byPrefix.length === 1 ? byPrefix[0] : undefined);
      if (!picked) {
        await reply(token, chatId, 'برند پیدا نشد. /brands را بفرستید.');
        return;
      }
      await deps.db.identity((tx) => telegramRepo.setBotState(tx, workspaceId, { selected_brand_id: picked.id }));
      await deps.db.tenant({ workspaceId, brandId: picked.id }, (tx) =>
        audit(tx, { ...ws, brand_id: picked.id }, {
          action: 'telegram.command.brand',
          target_type: 'brand',
          target_id: picked.id,
          outcome: 'succeeded',
          metadata: { llm: false },
        }),
      );
      await reply(token, chatId, `زمینه: ${picked.name}. /status و /stop روی همین برند اعمال می‌شوند.`);
      return;
    }
    if (command.name === 'status') {
      const brandId = await requireBrand(workspaceId, selectedBrandId, token, chatId);
      if (!brandId) return;
      const call = await ownerCall(workspaceId, brandId, traceId);
      const detail = await services.brands.get(call);
      const policy = await services.brands.getPolicy(call);
      const paused = policy.authority.paused || detail.brand.status === 'paused';
      await reply(
        token,
        chatId,
        [
          `برند: ${detail.brand.name}`,
          `وضعیت: ${detail.brand.status}`,
          `سیاست: ${policy.authority.mode}${paused ? ' — متوقف' : ''}`,
          paused ? 'انتشار تازه از worker شروع نمی‌شود تا توقف برداشته شود.' : 'توقف نیست؛ انتشار همچنان از مسیر تأیید ثبت‌شده است.',
        ].join('\n'),
      );
      return;
    }
    if (command.name === 'stop') {
      const brandId = await requireBrand(workspaceId, selectedBrandId, token, chatId);
      if (!brandId) return;
      const call = await ownerCall(workspaceId, brandId, traceId);
      const policy = await services.brands.getPolicy(call);
      if (policy.authority.paused) {
        await reply(token, chatId, 'این برند از قبل در سیاست متوقف است. ادامه از داشبورد.');
        return;
      }
      await services.brands.updatePolicy(call, { expected_revision: policy.revision, paused: true });
      await deps.db.tenant({ workspaceId, brandId }, (tx) =>
        audit(tx, call, {
          action: 'telegram.command.stop',
          target_type: 'brand',
          target_id: brandId,
          outcome: 'succeeded',
          metadata: { llm: false, maps_to: 'policy.paused' },
        }),
      );
      await reply(token, chatId, 'توقف ثبت شد. انتشار تازه برای این برند شروع نمی‌شود تا در داشبورد ادامه دهید.');
      return;
    }
    if (command.name === 'pending') {
      const brandId = await requireBrand(workspaceId, selectedBrandId, token, chatId);
      if (!brandId) return;
      const call = await ownerCall(workspaceId, brandId, traceId);
      const pending = await services.execution.listIntents(call, { state: 'awaiting_approval' });
      if (pending.length === 0) {
        await reply(token, chatId, 'قصد منتظر تأییدی برای این برند نیست.');
        return;
      }
      const shown = pending.slice(0, 5);
      for (const intent of shown) {
        await reply(token, chatId, `قصد ${intent.action_type} — ${intent.state_fa}`, {
          inline_keyboard: [[{ text: 'تأیید این نسخه', callback_data: approvalCallbackData(intent.id, intent.payload_hash, now) }]],
        });
      }
      return;
    }
    await reply(token, chatId, `فرمان ناشناخته است.\n${HELP_FA}`);
  }

  async function handleApproveCallback(
    workspaceId: string,
    token: string,
    chatId: number | undefined,
    fromId: string,
    pairedUserId: string | null,
    data: string,
    traceId: string,
  ): Promise<void> {
    const parsed = parseApproveCallback(data);
    const now = deps.now();
    if (!chatId) return;
    if (!pairedUserId || fromId !== pairedUserId) {
      await reply(token, chatId, 'این ربات فقط به مالک جفت‌شده پاسخ می‌دهد.');
      return;
    }
    if (!parsed) return;
    if (parsed.exp * 1000 <= now.getTime()) {
      await reply(token, chatId, 'این تأیید منقضی شده است و اجرا نشد.');
      return;
    }
    const ws = await workspaceCall(workspaceId, traceId);
    const intent = await services.execution.findIntentInWorkspace(ws, parsed.intentId);
    if (!intent) {
      await reply(token, chatId, 'این قصد پیدا نشد یا به این فضای کاری تعلق ندارد.');
      return;
    }
    if (!intent.payload_hash.startsWith(parsed.hashPrefix)) {
      await reply(token, chatId, 'نسخه تغییر کرده است؛ تأیید از این دکمه معتبر نیست.');
      return;
    }
    const call = await ownerCall(workspaceId, intent.brand_id, traceId);
    try {
      const updated = await services.execution.decideApproval(call, intent.id, {
        decision: 'approved',
        payload_hash: intent.payload_hash,
      });
      await reply(token, chatId, `تأیید ثبت شد. وضعیت قصد: ${updated.state_fa}. اجرا فقط از worker پس از سیاست است.`);
    } catch (error) {
      const message = isStudioError(error) ? error.message_fa : 'تأیید ثبت نشد.';
      await reply(token, chatId, message);
    }
  }

  async function handleUpdate(workspaceId: string, token: string, update: TelegramUpdate): Promise<void> {
    const bot = await deps.db.identity((tx) => telegramRepo.getBot(tx, workspaceId));
    const pairedUserId = bot?.telegram_user_id == null ? null : String(bot.telegram_user_id);
    const selectedBrandId = bot?.selected_brand_id ?? null;
    const now = deps.now();
    const callback = update.callback_query;
    if (callback) {
      const chatId = callback.message?.chat.id;
      const fromId = String(callback.from.id);
      if (callback.data) {
        await handleApproveCallback(
          workspaceId,
          token,
          chatId,
          fromId,
          pairedUserId,
          callback.data,
          `tg-${update.update_id}`,
        );
      }
      return;
    }
    const message = update.message;
    if (!message || message.chat.type !== 'private' || !message.from || message.from.is_bot) return;
    const chatId = message.chat.id;
    const fromId = String(message.from.id);
    const text = message.text?.trim() ?? '';
    const command = parseCommand(text);

    if (!pairedUserId || fromId !== pairedUserId) {
      if (command) {
        await reply(token, chatId, 'این ربات فقط به مالک جفت‌شده پاسخ می‌دهد.');
        return;
      }
      const code = normalizeCode(text);
      if (!code) return;
      const result = await deps.db.identity((tx) => telegramRepo.consumePairCode(tx, sha256Hex(code), now));
      if (result === 'expired') {
        await reply(token, chatId, 'این کد منقضی شده است. از داشبورد کد تازه بسازید.');
        return;
      }
      if (result === 'missing' || result.workspace_id !== workspaceId) {
        await reply(token, chatId, 'کد نامعتبر است.');
        return;
      }
      await deps.db.identity((tx) =>
        telegramRepo.setBotState(tx, workspaceId, {
          status: 'paired',
          telegram_user_id: fromId,
          chat_id: String(chatId),
          paired_at: now,
          last_error_code: null,
        }),
      );
      await deps.db.tenant({ workspaceId }, (tx) =>
        audit(
          tx,
          {
            trace_id: `tg-${update.update_id}`,
            workspace_id: workspaceId,
            actor: { type: 'user', id: fromId, role: 'owner' },
          },
          {
            action: 'telegram.pair.complete',
            target_type: 'telegram_bot',
            target_id: workspaceId,
            outcome: 'succeeded',
            metadata: { telegram_user_id: fromId },
          },
        ),
      );
      await reply(token, chatId, `جفت‌سازی انجام شد.\n${HELP_FA}`);
      return;
    }

    if (command) {
      await handleCommand(workspaceId, token, chatId, selectedBrandId, command, `tg-${update.update_id}`);
      return;
    }

    const code = normalizeCode(text);
    if (code) {
      const result = await deps.db.identity((tx) => telegramRepo.consumePairCode(tx, sha256Hex(code), now));
      if (result === 'expired') {
        await reply(token, chatId, 'این کد منقضی شده است. از داشبورد کد تازه بسازید.');
      } else if (result === 'missing') {
        await reply(token, chatId, 'کد نامعتبر است.');
      } else {
        await reply(token, chatId, 'این گفتگو از قبل جفت شده است.');
      }
      return;
    }

    await reply(token, chatId, HELP_FA);
  }

  async function pollWorkspace(workspaceId: string): Promise<{ processed: number; skipped: number }> {
    const row = await deps.db.identity((tx) => telegramRepo.getBot(tx, workspaceId));
    if (!row) return { processed: 0, skipped: 0 };
    const token = openToken(row);
    if (!token) return { processed: 0, skipped: 0 };
    let updates: TelegramUpdate[];
    try {
      const stored = Number(row.poll_offset);
      updates = await api.getUpdates(token, stored === 0 ? 0 : stored + 1);
    } catch (error) {
      const code = error instanceof StudioError ? error.code : 'PROVIDER_UNAVAILABLE';
      await deps.db.identity((tx) =>
        telegramRepo.setBotState(tx, workspaceId, {
          status: row.status === 'paired' ? 'error' : row.status,
          last_error_code: code,
        }),
      );
      return { processed: 0, skipped: 0 };
    }
    let processed = 0;
    let skipped = 0;
    let maxId = Number(row.poll_offset);
    for (const update of updates) {
      maxId = Math.max(maxId, update.update_id);
      const fresh = await deps.db.identity((tx) => telegramRepo.tryMarkUpdate(tx, workspaceId, update.update_id));
      if (!fresh) {
        skipped += 1;
        continue;
      }
      processed += 1;
      await handleUpdate(workspaceId, token, update);
    }
    const recovered = row.telegram_user_id != null;
    await deps.db.identity((tx) =>
      telegramRepo.setBotState(tx, workspaceId, {
        ...(maxId > Number(row.poll_offset) ? { poll_offset: maxId } : {}),
        last_error_code: null,
        ...(recovered ? { status: 'paired' as const } : {}),
      }),
    );
    return { processed, skipped };
  }

  return {
    async status(call: WorkspaceCall): Promise<TelegramOwnerStatus> {
      const row = await deps.db.identity((tx) => telegramRepo.getBot(tx, call.workspace_id));
      return view(row);
    },

    async saveToken(call: WorkspaceCall, token: string): Promise<TelegramOwnerStatus> {
      const trimmed = token.trim();
      if (trimmed.length < 20 || trimmed.length > 200) {
        throw new StudioError('VALIDATION_FAILED', { message_fa: 'توکن ربات نامعتبر است.' });
      }
      processScrubber.register(trimmed);
      try {
        const me = await api.getMe(trimmed);
        if (!me.is_bot) {
          throw new StudioError('VALIDATION_FAILED', { message_fa: 'این توکن متعلق به ربات نیست.' });
        }
      } catch (error) {
        if (error instanceof StudioError) throw error;
        throw new StudioError('PROVIDER_UNAVAILABLE', { message_fa: 'آزمون ربات تلگرام شکست خورد.' });
      }
      const sealed = deps.vault.seal(trimmed, tokenBinding(call.workspace_id));
      const row = await deps.db.identity((tx) =>
        telegramRepo.upsertToken(tx, {
          workspace_id: call.workspace_id,
          ciphertext: sealed.ciphertext,
          wrapped_key: sealed.wrapped_key,
          key_version: sealed.key_version,
          status: 'needs_pair',
          last_error_code: null,
        }),
      );
      await deps.db.tenant({ workspaceId: call.workspace_id }, (tx) =>
        audit(tx, call, {
          action: 'telegram.token.save',
          target_type: 'telegram_bot',
          target_id: call.workspace_id,
          outcome: 'succeeded',
        }),
      );
      return view(row);
    },

    async createPairCode(call: WorkspaceCall): Promise<{ code: string; expires_at: string }> {
      const row = await deps.db.identity((tx) => telegramRepo.getBot(tx, call.workspace_id));
      if (!row?.token_ciphertext) {
        throw new StudioError('VALIDATION_FAILED', {
          message_fa: 'ابتدا توکن ربات را از فرم امن ذخیره کنید.',
        });
      }
      const code = randomPairCode();
      const expires = new Date(deps.now().getTime() + PAIR_TTL_MS);
      await deps.db.identity((tx) =>
        telegramRepo.insertPairCode(tx, {
          workspace_id: call.workspace_id,
          code_hash: sha256Hex(code),
          expires_at: expires,
        }),
      );
      await deps.db.tenant({ workspaceId: call.workspace_id }, (tx) =>
        audit(tx, call, {
          action: 'telegram.pair.create',
          target_type: 'telegram_bot',
          target_id: call.workspace_id,
          outcome: 'succeeded',
        }),
      );
      return { code, expires_at: iso(expires) };
    },

    pollWorkspace,

    async pollAll(): Promise<{ workspaces: number; processed: number }> {
      const bots = await deps.db.identity((tx) => telegramRepo.listBotsWithToken(tx));
      let processed = 0;
      for (const bot of bots) {
        processed += (await pollWorkspace(bot.workspace_id)).processed;
      }
      return { workspaces: bots.length, processed };
    },
  };
}

export type TelegramService = ReturnType<typeof createTelegramService>;
