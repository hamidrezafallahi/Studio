import { StudioError, type ConnectorContext } from '@studio/contracts';
import { processScrubber } from '@studio/security';
import { ALLOWED_CREDENTIAL_SOURCES, ZERNIO_ENV_KEY, type ZernioCredentialSource } from './types.ts';

export interface CredentialEnv {
  readonly [key: string]: string | undefined;
}

function asString(config: Readonly<Record<string, unknown>>, key: string): string | null {
  const value = config[key];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export function credentialSource(config: Readonly<Record<string, unknown>>): ZernioCredentialSource {
  const raw = asString(config, 'credential_source') ?? 'vault';
  if ((ALLOWED_CREDENTIAL_SOURCES as readonly string[]).includes(raw)) return raw as ZernioCredentialSource;
  throw new StudioError('VALIDATION_FAILED', {
    message_fa: 'منبع اعتبار Zernio نامعتبر است؛ فقط vault یا env مجاز است.',
  });
}

/**
 * کلید فقط وقتی از محیط خوانده می‌شود که همین اتصال صریحاً `credential_source=env`
 * و `env_key=ZERNIO_API_KEY` داشته باشد. اتصال vault هرگز به محیط برنمی‌گردد.
 * وجود کلید در محیط به معنی مجوز همهٔ برندها نیست.
 */
export async function resolveZernioApiKey(
  ctx: ConnectorContext,
  env: CredentialEnv,
): Promise<{ ok: true; key: string } | { ok: false; reason: 'missing' | 'invalid_source' }> {
  let source: ZernioCredentialSource;
  try {
    source = credentialSource(ctx.connection.config);
  } catch {
    return { ok: false, reason: 'invalid_source' };
  }

  if (source === 'env') {
    const envKey = asString(ctx.connection.config, 'env_key');
    if (envKey !== ZERNIO_ENV_KEY) {
      return { ok: false, reason: 'invalid_source' };
    }
    const value = env[ZERNIO_ENV_KEY]?.trim() ?? '';
    if (!value) return { ok: false, reason: 'missing' };
    processScrubber.register(value);
    return { ok: true, key: value };
  }

  const vault = (await ctx.resolveSecret())?.trim() ?? '';
  if (!vault) return { ok: false, reason: 'missing' };
  processScrubber.register(vault);
  return { ok: true, key: vault };
}
