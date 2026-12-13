import { StudioError } from '@studio/contracts';
import { z } from 'zod';
import { ModelSession, templateProvider, createOpenRouterProvider, type ModelProvider } from './index.ts';

/**
 * Internal, secret-free selection for T03.3.1. Not a public API contract or a
 * stored connection. Only server composition may provide the scoped resolver.
 * Unsupported/local/paid/harness configurations must fail, not fall back.
 */
export const SelectedModelSchema = z.discriminatedUnion('provider', [
  z.strictObject({ provider: z.literal('template') }),
  z.strictObject({
    provider: z.literal('openrouter'),
    connection_id: z.uuid(),
    model_id: z.string().max(200).regex(/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+(?::free)?$/)
      .refine((id) => id === 'openrouter/free' || id.endsWith(':free')),
  }),
]);

export type SelectedModel = z.infer<typeof SelectedModelSchema>;

export interface SelectedModelDependencies {
  /** Caller MUST bind this to the authorized workspace, active connection and Vault.
   * Do not pass an unscoped repository lookup or an environment fallback. */
  resolveOpenRouterKey(connectionId: string): Promise<string>;
  fetch?: typeof fetch;
}

/** One selected provider and model per session. No implicit template or paid
 * fallback. Free cloud completions need explicit finite zero-cost evidence;
 * this is a post-call check, not a substitute for provider-side zero spend limits.
 * Legacy ModelGateway behavior is unchanged until callers explicitly migrate.
 */
export async function createSelectedModelSession(
  selection: unknown,
  deps: SelectedModelDependencies,
): Promise<ModelSession> {
  const parsed = SelectedModelSchema.safeParse(selection);
  if (!parsed.success) {
    throw new StudioError('VALIDATION_FAILED', { message_fa: 'تنظیم مدل انتخاب‌شده معتبر یا پشتیبانی‌شده نیست.' });
  }
  const selected = parsed.data;
  if (selected.provider === 'template') {
    return new ModelSession([templateProvider], {
      spend_mode: 'free_only', allowed_modes: ['template'], max_calls: 40, timeout_ms: 20_000,
    });
  }

  let key: string;
  try {
    key = await deps.resolveOpenRouterKey(selected.connection_id);
    if (typeof key !== 'string' || !key.trim()) throw new Error('missing');
  } catch {
    // A Vault/lookup failure must never disclose its underlying exception.
    throw new StudioError('AUTH_EXPIRED', { message_fa: 'کلید اتصال مدل انتخاب‌شده در دسترس نیست.' });
  }
  const base = createOpenRouterProvider({
    apiKey: key, models: [selected.model_id], fetch: deps.fetch, maxTokens: 6000, requireReportedModel: true,
  });
  const strict: ModelProvider = {
    ...base,
    async complete(prompt, signal) {
      const completion = await base.complete!(prompt, signal);
      if (completion.cost_usd !== 0) {
        throw new StudioError('PAYMENT_REQUIRED', {
          message_fa: 'هزینهٔ صفر پاسخ مدل تأیید نشد؛ تولید متوقف شد.',
        });
      }
      if (selected.model_id !== 'openrouter/free' && completion.model_id !== selected.model_id) {
        throw new StudioError('PROVIDER_UNAVAILABLE', { message_fa: 'مدل پاسخ‌دهنده با مدل انتخاب‌شده یکسان نیست.' });
      }
      return completion;
    },
  };
  return new ModelSession([strict], {
    spend_mode: 'free_only', allowed_modes: ['free_api'], max_calls: 40, timeout_ms: 20_000,
  });
}
