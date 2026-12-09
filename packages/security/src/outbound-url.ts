import { StudioError } from '@studio/contracts';

/**
 * محافظ SSRF برای URL سایت و رسانه (T14): فقط https، بدون credential،
 * بدون host لوکال/خصوصی. دامنهٔ ‎.invalid و ‎.test برای آزمون بدون DNS مجاز است.
 */

const BLOCKED_HOSTS = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata.google.internal.',
]);

function octets(host: string): number[] | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!match) return null;
  const parts = match.slice(1).map(Number);
  if (parts.some((n) => n > 255)) return null;
  return parts;
}

function isPrivateOrLocalIPv4(host: string): boolean {
  const parts = octets(host);
  if (!parts) return false;
  const a = parts[0] ?? 0;
  const b = parts[1] ?? 0;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function isBlockedIPv6(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (h === '::1' || h === '::') return true;
  if (h.startsWith('fc') || h.startsWith('fd')) return true;
  if (h.startsWith('fe80:')) return true;
  if (h.startsWith('::ffff:')) {
    const mapped = h.slice('::ffff:'.length);
    return isPrivateOrLocalIPv4(mapped);
  }
  return false;
}

function reject(message_fa: string): never {
  throw new StudioError('VALIDATION_FAILED', {
    message_fa,
    action_required: 'فقط نشانی HTTPS عمومی سایت مالک مجاز است؛ لوکال و شبکهٔ خصوصی رد می‌شود.',
  });
}

/** آیا hostname برای آزمون ساختگی است و نباید به اینترنت برود. */
export function isTestOnlyHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host.endsWith('.invalid') || host.endsWith('.test');
}

export function assertPublicHttpsUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    reject('نشانی سایت نامعتبر است.');
  }
  if (url.protocol !== 'https:') reject('نشانی سایت باید HTTPS باشد.');
  if (url.username || url.password) reject('نشانی سایت نباید نام کاربری یا رمز داشته باشد.');
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host) reject('نشانی سایت میزبان ندارد.');
  if (BLOCKED_HOSTS.has(host) || host.endsWith('.local') || host.endsWith('.localhost')) {
    reject('نشانی لوکال برای اتصال سایت مجاز نیست.');
  }
  if (isPrivateOrLocalIPv4(host) || isBlockedIPv6(host)) {
    reject('نشانی خصوصی یا لینک‌لوکال برای اتصال سایت مجاز نیست.');
  }
  return url;
}

/**
 * مسیر API روی همان origin: نسبی، با / شروع شود، بدون // و بدون scheme.
 * فقط جانشین‌های {id} و {key} مجازند (نگاشت سایت اختصاصی، M4.4).
 */
export function assertRelativeApiPath(raw: string): string {
  const path = raw.trim();
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\') || path.length > 256) {
    reject('مسیر API باید نسبی باشد و با / شروع شود.');
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(path)) reject('مسیر API نباید شامل طرح نشانی باشد.');
  const withoutVars = path.replace(/\{(id|key)\}/gi, 'x');
  if (withoutVars.includes('{') || withoutVars.includes('}')) {
    reject('در مسیر API فقط جانشین {id} یا {key} مجاز است.');
  }
  return path;
}

export function joinUrl(base: URL, path: string): URL {
  const suffix = assertRelativeApiPath(path);
  const url = new URL(suffix, `${base.origin}/`);
  if (url.origin !== base.origin) {
    reject('مسیر API نباید origin دیگری بسازد.');
  }
  return url;
}
