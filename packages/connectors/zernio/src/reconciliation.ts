/**
 * نگاشت وضعیت پست Zernio به نتیجهٔ استودیو.
 * accepted/queued/scheduled اثبات انتشار اینستاگرام نیست (سند posts + README کانکتور).
 */
import type { ConnectorResult } from '@studio/contracts';
import { result } from './errors.ts';

export function mapZernioPostStatus(status: string): ConnectorResult['status'] {
  switch (status) {
    case 'published':
      return 'succeeded';
    case 'failed':
    case 'cancelled':
      return 'failed';
    case 'partial':
      return 'unknown';
    case 'scheduled':
    case 'queued':
    case 'publishing':
    case 'pending':
    case 'processing':
    case 'accepted':
      return 'accepted';
    default:
      return 'unknown';
  }
}

export function unpublishedAccepted(externalId: string | null): ConnectorResult {
  return result({ status: 'accepted', external_id: externalId, external_url: null });
}
