import { AssetStore, sniffMedia } from '@studio/media';
import {
  INSTAGRAM_CAROUSEL_MAX,
  TEMP_MEDIA_TTL_MS,
  classifyLocal,
} from '@studio/connector-zernio';
import {
  StudioError,
  type MediaRef,
  type PreparedMediaItem,
  type PrepareZernioMediaBody,
  type PrepareZernioMediaResult,
} from '@studio/contracts';
import {
  connectionRepo,
  isUniqueViolation,
  zernioMediaRepo,
  type AssetRecord,
  type ConnectionRow,
} from '@studio/data';
import type { AssetService } from './assets.ts';
import { audit, notFound, type BrandCall, type StudioDeps } from './context.ts';
import type { ConnectionService } from './connections.ts';

const REUSE_MARGIN_MS = 12 * 60 * 60 * 1000;
const MAX_LEAD_MS = 6 * 24 * 60 * 60 * 1000;
const STALE_LOCK_MS = 2 * 60 * 1000;
const DRY_RUN_KEY = 'dry-run';
const DRY_RUN_URL = 'https://dry-run.invalid/not-uploaded';

const invalid = (message_fa: string): StudioError => new StudioError('INVALID_MEDIA', { message_fa });

type EligibleLocal = {
  record: AssetRecord;
  classified: { role: 'media' | 'cover'; media_type: PreparedMediaItem['media_type'] };
};

export function createZernioMediaService(
  deps: StudioDeps,
  connections: ConnectionService,
  assets: AssetService,
) {
  const scopeOf = (call: BrandCall) => ({ workspaceId: call.workspace_id, brandId: call.brand_id });

  async function loadConnection(call: BrandCall, connectionId: string): Promise<ConnectionRow> {
    const row = await deps.db.tenant(scopeOf(call), (tx) => connectionRepo.getConnection(tx, connectionId));
    if (!row) throw notFound('اتصال');
    if (row.status === 'revoked') {
      throw new StudioError('CONFLICT', { message_fa: 'این اتصال قطع شده است؛ اتصال تازه بسازید.' });
    }
    if (row.provider !== 'zernio') {
      throw new StudioError('UNSUPPORTED_CAPABILITY', { message_fa: 'آپلود رسانه فقط برای اتصال زرنیو است.' });
    }
    if (!row.external_account_id) {
      throw new StudioError('UNSUPPORTED_CAPABILITY', {
        message_fa: 'ابتدا حساب اینستاگرام را در صفحهٔ اتصال‌ها صریحاً انتخاب کنید.',
      });
    }
    return row;
  }

  async function entitlement(call: BrandCall, row: ConnectionRow): Promise<{
    charge_risk: false;
    account_label: string | null;
    mapped_account_id: string;
  }> {
    const health = await deps.connectors.get(row.provider).validateConnection(
      connections.connectorContext(row, call.trace_id),
    );
    if (!health.ok) {
      throw new StudioError(health.error_code ?? 'AUTH_EXPIRED', {
        message_fa: 'اتصال زرنیو برای آپلود آماده نیست.',
      });
    }
    return {
      charge_risk: false,
      account_label: health.account_label,
      mapped_account_id: row.external_account_id as string,
    };
  }

  async function resolveEligible(call: BrandCall, assetIds: readonly string[]): Promise<EligibleLocal[]> {
    if (assetIds.length === 0 || assetIds.length > INSTAGRAM_CAROUSEL_MAX) {
      throw invalid('تعداد فایل‌ها برای این قالب مجاز نیست.');
    }
    const eligible: EligibleLocal[] = [];
    for (const id of assetIds) {
      const { record, data } = await assets.loadStored(call, id);
      const sniffed = sniffMedia(data);
      if (!sniffed && record.view.kind !== 'subtitle') {
        throw invalid('فایل دارایی آسیب دیده یا خوانا نیست.');
      }
      if (AssetStore.checksum(data) !== record.view.checksum) {
        throw invalid('checksum فایل با ثبت پایگاه داده نمی‌خواند.');
      }
      const local = {
        bytes: data,
        filename: record.view.filename,
        mime: sniffed?.mime ?? record.view.mime,
        kind: record.view.kind,
        metadata: record.metadata,
      };
      const classified = classifyLocal(local);
      if (classified === 'skip') continue;
      if (classified === 'reject') {
        throw invalid('این نوع فایل برای اینستاگرام از مسیر زرنیو مجاز نیست.');
      }
      if (sniffed && sniffed.mime !== record.view.mime) {
        throw invalid('نوع واقعی فایل با ثبت دارایی نمی‌خواند.');
      }
      eligible.push({ record, classified });
    }
    if (eligible.length === 0) {
      throw invalid('فایل قابل آپلود برای اینستاگرام در این فهرست نیست.');
    }
    return eligible;
  }

  function dryRunItem(record: AssetRecord, classified: EligibleLocal['classified'], now: Date): PreparedMediaItem {
    return {
      asset_id: record.view.id,
      checksum: record.view.checksum,
      provider_key: DRY_RUN_KEY,
      public_url: DRY_RUN_URL,
      media_type: classified.media_type,
      role: classified.role,
      expires_at: new Date(now.getTime() + TEMP_MEDIA_TTL_MS).toISOString(),
    };
  }

  return {
    async prepare(call: BrandCall, connectionId: string, body: PrepareZernioMediaBody): Promise<PrepareZernioMediaResult> {
      const row = await loadConnection(call, connectionId);
      const entitled = await entitlement(call, row);
      const eligible = await resolveEligible(call, body.asset_ids);

      if (!body.confirm_upload) {
        const items = eligible.map((item) => dryRunItem(item.record, item.classified, deps.now()));
        return {
          ok: true,
          dry_run: true,
          charge_risk: false,
          account_label: entitled.account_label,
          mapped_account_id: entitled.mapped_account_id,
          items,
          provider_media_ids: [],
          error_code: null,
        };
      }

      const synced = await connections.refreshCapabilities(call, row.id);
      if (!synced.health?.ok) {
        throw new StudioError(synced.health?.error_code ?? 'AUTH_EXPIRED', {
          message_fa: 'اتصال زرنیو برای آپلود آماده نیست.',
        });
      }

      const now = deps.now();
      if (body.scheduled_at_utc) {
        const scheduled = new Date(body.scheduled_at_utc).getTime();
        if (scheduled - now.getTime() > MAX_LEAD_MS) {
          throw new StudioError('VALIDATION_FAILED', {
            message_fa: 'آپلود برای انتشار دورتر از شش روز انجام نمی‌شود؛ نزدیک زمان اجرا دوباره تلاش کنید.',
          });
        }
      }

      const refs: MediaRef[] = [];
      const byAsset = new Map<string, PreparedMediaItem>();
      const pendingLocks: string[] = [];
      const uploadOrder: string[] = [];

      try {
        for (const item of eligible) {
          const record = item.record;
          const live = await deps.db.tenant(scopeOf(call), (tx) =>
            zernioMediaRepo.findLive(tx, synced.id, record.view.checksum, item.classified.role),
          );
          if (live?.status === 'uploaded' && live.expires_at && live.expires_at.getTime() - now.getTime() > REUSE_MARGIN_MS) {
            byAsset.set(record.view.id, {
              asset_id: record.view.id,
              checksum: record.view.checksum,
              provider_key: live.storage_key,
              public_url: live.public_url,
              media_type: live.media_type,
              role: live.role,
              expires_at: live.expires_at.toISOString(),
            });
            continue;
          }
          if (live?.status === 'uploading') {
            if (now.getTime() - live.updated_at.getTime() < STALE_LOCK_MS) {
              throw new StudioError('CONFLICT', { message_fa: 'آپلود همین فایل هنوز در جریان است.' });
            }
            await deps.db.tenant(scopeOf(call), (tx) => zernioMediaRepo.failUpload(tx, live.id));
          }
          if (live?.status === 'uploaded') {
            await deps.db.tenant(scopeOf(call), (tx) => zernioMediaRepo.expireUpload(tx, live.id));
          }

          const lock = await deps.db.tenant(scopeOf(call), async (tx) => {
            try {
              return await zernioMediaRepo.insertUploading(tx, {
                workspace_id: call.workspace_id,
                brand_id: call.brand_id,
                connection_id: synced.id,
                asset_id: record.view.id,
                asset_version: record.view.version,
                checksum: record.view.checksum,
                role: item.classified.role,
                media_type: item.classified.media_type,
              });
            } catch (error) {
              if (isUniqueViolation(error, 'zernio_media_inflight_key')) {
                throw new StudioError('CONFLICT', { message_fa: 'آپلود همین فایل هنوز در جریان است.' });
              }
              throw error;
            }
          });
          pendingLocks.push(lock.id);
          uploadOrder.push(record.view.id);
          refs.push({
            asset_id: record.view.id,
            version: record.view.version,
            checksum: record.view.checksum,
            mime: record.view.mime,
          });
        }

        if (refs.length === 0 && byAsset.size === 0) {
          throw invalid('فایل قابل آپلود برای اینستاگرام در این فهرست نیست.');
        }

        let uploaded: PreparedMediaItem[] = [];
        if (refs.length > 0) {
          const prepared = await connections
            .guardedPort(synced)
            .prepareMedia(connections.connectorContext(synced, call.trace_id), {
              action: 'media_upload',
              media: refs,
            });
          if (!prepared.ok) {
            throw new StudioError(prepared.error_code ?? 'UNKNOWN_OUTCOME', {
              message_fa: 'آپلود رسانه به زرنیو انجام نشد.',
            });
          }
          uploaded = prepared.items;
          await deps.db.tenant(scopeOf(call), async (tx) => {
            for (let index = 0; index < pendingLocks.length; index += 1) {
              const lockId = pendingLocks[index] as string;
              const preparedItem = uploaded[index];
              if (!preparedItem) {
                await zernioMediaRepo.failUpload(tx, lockId);
                continue;
              }
              byAsset.set(uploadOrder[index] as string, preparedItem);
              await zernioMediaRepo.completeUpload(tx, lockId, {
                storage_key: preparedItem.provider_key,
                public_url: preparedItem.public_url,
                uploaded_at: now,
                expires_at: new Date(now.getTime() + TEMP_MEDIA_TTL_MS),
              });
            }
          });
          pendingLocks.length = 0;
        }

        const items = body.asset_ids.flatMap((id) => {
          const found = byAsset.get(id);
          return found ? [found] : [];
        });
        if (items.length === 0) {
          throw invalid('فایل قابل آپلود برای اینستاگرام در این فهرست نیست.');
        }
        await deps.db.tenant(scopeOf(call), (tx) =>
          audit(tx, call, {
            action: 'zernio.media.prepare',
            target_type: 'connection',
            target_id: synced.id,
            outcome: 'succeeded',
            metadata: { asset_count: items.length, dry_run: false },
          }),
        );

        return {
          ok: true,
          dry_run: false,
          charge_risk: false,
          account_label: entitled.account_label,
          mapped_account_id: entitled.mapped_account_id,
          items,
          provider_media_ids: items.map((entry) => entry.provider_key),
          error_code: null,
        };
      } catch (error) {
        if (pendingLocks.length > 0) {
          await deps.db.tenant(scopeOf(call), async (tx) => {
            for (const id of pendingLocks) await zernioMediaRepo.failUpload(tx, id);
          });
        }
        throw error;
      }
    },
  };
}

export type ZernioMediaService = ReturnType<typeof createZernioMediaService>;
