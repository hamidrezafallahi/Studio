import type { ConnectorResult, ErrorCode } from '@studio/contracts';
import type { ZernioErrorBody } from './types.ts';

export function result(partial: Partial<ConnectorResult> & Pick<ConnectorResult, 'status'>): ConnectorResult {
  return {
    external_id: null,
    external_url: null,
    provider_request_id: null,
    retry_after: null,
    error_code: null,
    cost_actual: null,
    evidence_ref: null,
    ...partial,
  };
}

export const failed = (error_code: ErrorCode, retry_after: number | null = null): ConnectorResult =>
  result({ status: 'failed', error_code, retry_after });

export function retryAfterHeader(response: Response): number | null {
  const raw = response.headers.get('retry-after');
  if (!raw) return null;
  const seconds = Number(raw);
  return Number.isFinite(seconds) ? Math.max(1, Math.round(seconds)) : 30;
}

export function providerRequestId(response: Response, body: ZernioErrorBody | null): string | null {
  const header = response.headers.get('x-request-id');
  if (header) return header.slice(0, 256);
  if (body && typeof body === 'object' && typeof body['requestId' as never] === 'string') {
    return String((body as { requestId: string }).requestId).slice(0, 256);
  }
  return null;
}

/** نگاشت وضعیت/کد مستند Zernio به ErrorCode استودیو. */
export function mapHttpError(response: Response, body: ZernioErrorBody | null = null): ConnectorResult {
  const code = body && typeof body.code === 'string' ? body.code : '';
  const retry = retryAfterHeader(response);
  const requestId = providerRequestId(response, body);
  const withId = (item: ConnectorResult): ConnectorResult =>
    requestId ? { ...item, provider_request_id: requestId } : item;

  if (response.status === 401 || response.status === 403) return withId(failed('AUTH_EXPIRED'));
  if (response.status === 402 || code === 'ad_account_payment_required' || code === 'payment_required') {
    return withId(failed('QUOTA_EXHAUSTED'));
  }
  if (response.status === 400 && code === 'media_empty_or_corrupt') return withId(failed('INVALID_MEDIA'));
  if (response.status === 400) return withId(failed('VALIDATION_FAILED'));
  if (response.status === 404) return withId(failed('NOT_FOUND'));
  if (response.status === 429) return withId(failed('RATE_LIMITED', retry ?? 30));
  if (response.status === 409 && code === 'idempotency_conflict') {
    return withId(failed('RATE_LIMITED', retry ?? 5));
  }
  if (response.status === 409) return withId(failed('CONFLICT'));
  if (response.status >= 500) return withId(failed('PROVIDER_UNAVAILABLE', retry ?? 60));
  return withId(failed('UNKNOWN_OUTCOME'));
}

export function parseJsonBody(text: string): unknown | null {
  if (!text.trim()) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}
