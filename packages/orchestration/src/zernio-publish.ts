import { buildInstagramPost, INSTAGRAM_CAROUSEL_MAX } from '@studio/connector-zernio';
import {
  StudioError,
  type ContentFormat,
  type PreviewZernioPublishBody,
  type PreviewZernioPublishResult,
} from '@studio/contracts';
import { connectionRepo, contentRepo, executionRepo, type ConnectionRow } from '@studio/data';
import { utcToLocal, weekdayOf } from '@studio/domain';
import { evaluatePolicy } from '@studio/policy';
import type { BrandService } from './brands.ts';
import type { ConnectionService } from './connections.ts';
import { notFound, type BrandCall, type StudioDeps } from './context.ts';
import type { ZernioMediaService } from './zernio-media.ts';

function actionTypeFor(format: ContentFormat): string {
  return format === 'post' ? 'feed_publish' : `${format}_publish`;
}

export function createZernioPublishService(
  deps: StudioDeps,
  brands: BrandService,
  connections: ConnectionService,
  zernioMedia: ZernioMediaService,
) {
  const scopeOf = (call: BrandCall) => ({ workspaceId: call.workspace_id, brandId: call.brand_id });

  async function loadZernioConnection(call: BrandCall, connectionId: string): Promise<ConnectionRow> {
    const row = await deps.db.tenant(scopeOf(call), (tx) => connectionRepo.getConnection(tx, connectionId));
    if (!row) throw notFound('اتصال');
    if (row.status === 'revoked') {
      throw new StudioError('CONFLICT', { message_fa: 'این اتصال قطع شده است؛ اتصال تازه بسازید.' });
    }
    if (row.provider !== 'zernio') {
      throw new StudioError('UNSUPPORTED_CAPABILITY', { message_fa: 'پیش‌نمایش انتشار زرنیو فقط برای اتصال زرنیو است.' });
    }
    if (!row.external_account_id) {
      throw new StudioError('UNSUPPORTED_CAPABILITY', {
        message_fa: 'ابتدا حساب اینستاگرام را در صفحهٔ اتصال‌ها صریحاً انتخاب کنید.',
      });
    }
    return row;
  }

  return {
    async preview(
      call: BrandCall,
      contentId: string,
      body: PreviewZernioPublishBody,
    ): Promise<PreviewZernioPublishResult> {
      if (body.confirm_publish !== false) {
        throw new StudioError('VALIDATION_FAILED', { message_fa: 'خشک‌اجرا باید confirm_publish=false باشد.' });
      }
      const row = await loadZernioConnection(call, body.connection_id);
      const loaded = await deps.db.tenant(scopeOf(call), async (tx) => {
        const item = await contentRepo.getContentItem(tx, contentId);
        if (!item) throw notFound('محتوا');
        const revisions = await contentRepo.listRevisions(tx, contentId);
        const latest = revisions[0];
        if (!latest) throw new StudioError('CONFLICT', { message_fa: 'این محتوا هنوز متنی ندارد.' });
        const brand = await brands.load(tx, call.brand_id);
        const live = await executionRepo.findLiveIntent(tx, contentId, row.id, actionTypeFor(item.format));
        const approvals = live ? await executionRepo.listApprovals(tx, [live.id]) : new Map();
        return { item, latest, brand, live, approvals: live ? approvals.get(live.id) ?? [] : [] };
      });

      const health = await deps.connectors.get(row.provider).validateConnection(
        connections.connectorContext(row, call.trace_id),
      );
      if (!health.ok) {
        throw new StudioError(health.error_code ?? 'AUTH_EXPIRED', {
          message_fa: 'اتصال زرنیو برای پیش‌نمایش آماده نیست.',
        });
      }

      const assetIds = loaded.latest.asset_ids;
      if (assetIds.length === 0 || assetIds.length > INSTAGRAM_CAROUSEL_MAX) {
        throw new StudioError('INVALID_MEDIA', { message_fa: 'تعداد فایل‌های این نسخه برای انتشار مجاز نیست.' });
      }

      const prepared = await zernioMedia.prepare(call, row.id, {
        asset_ids: assetIds,
        confirm_upload: false,
      });

      const built = buildInstagramPost({
        action: actionTypeFor(loaded.item.format),
        format: loaded.item.format,
        caption: loaded.latest.text,
        accountId: row.external_account_id as string,
        items: prepared.items,
        expectedCount: prepared.items.length,
        now: deps.now(),
      });
      if (!built.ok) {
        throw new StudioError(built.error_code, { message_fa: 'این نسخه را نمی‌توان به‌صورت ایمن به اینستاگرام فرستاد.' });
      }

      const estimated = { amount_minor: 0, currency: 'IRR' as const };
      const local = utcToLocal(deps.now().toISOString(), loaded.brand.profile.timezone);
      const decision = evaluatePolicy({
        action_type: actionTypeFor(loaded.item.format),
        category: 'external_publish',
        channel: loaded.item.channel,
        actor: call.actor,
        brand: { status: loaded.brand.row.status },
        policy: { revision: loaded.brand.policy.revision, authority: loaded.brand.policy.authority },
        estimated_cost: estimated,
        local: { weekday: weekdayOf(local.date), time: local.time },
      });

      const latestApproval = loaded.approvals[0];
      const valid =
        Boolean(latestApproval) &&
        latestApproval?.decision === 'approved' &&
        latestApproval.payload_hash === loaded.latest.hash &&
        latestApproval.expires_at > deps.now();

      return {
        ok: true,
        dry_run: true,
        posts_called: false,
        charge_risk: false,
        mapped_account_id: row.external_account_id as string,
        account_label: health.account_label,
        content_type: loaded.item.format,
        caption: loaded.latest.text,
        media_count: prepared.items.length,
        media_order: prepared.items.map((item) => ({
          asset_id: item.asset_id,
          role: item.role,
          media_type: item.media_type,
        })),
        content_revision: loaded.latest.revision,
        payload_hash: loaded.latest.hash,
        approval: {
          required: decision.decision === 'needs_approval',
          present: Boolean(latestApproval),
          valid,
          state: loaded.live?.state ?? loaded.item.state,
        },
        budget_policy: {
          decision: decision.decision,
          reason: decision.reason,
          reason_fa: decision.reason_fa,
          spend_mode: loaded.brand.policy.authority.spend_mode,
        },
        sanitized_payload: built.sanitized,
        error_code: null,
      };
    },
  };
}

export type ZernioPublishService = ReturnType<typeof createZernioPublishService>;
