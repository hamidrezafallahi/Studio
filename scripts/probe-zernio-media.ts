/**
 * آزمون اختیاری مالک برای آپلود یک تصویر موجود به زرنیو — بدون انتشار پست.
 * پیش‌فرض فقط اتصال و سهمیه را گزارش می‌کند و PUT نمی‌کند.
 *
 *   node scripts/probe-zernio-media.ts
 *   node scripts/probe-zernio-media.ts --asset-id=<uuid>
 *   node scripts/probe-zernio-media.ts --confirm-upload --asset-id=<uuid>
 *
 * کلید چاپ نمی‌شود. حساب تازه در زرنیو ساخته نمی‌شود.
 */
import { loadRuntimeConfig, resolveDatabaseUrls } from '@studio/config';
import { isStudioError } from '@studio/contracts';
import { createStudioFromConfig } from '@studio/orchestration';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function flagValue(name: string): string {
  const prefix = `${name}=`;
  const inline = process.argv.find((item) => item.startsWith(prefix));
  if (inline) return inline.slice(prefix.length).trim();
  const index = process.argv.indexOf(name);
  if (index >= 0) return (process.argv[index + 1] ?? '').trim();
  return '';
}

const confirm = process.argv.includes('--confirm-upload');
const assetId = flagValue('--asset-id');

const config = loadRuntimeConfig();
const studio = createStudioFromConfig({
  config,
  databaseUrl: resolveDatabaseUrls(config).app,
});

try {
  const workspaces = await studio.deps.db.identity(async (tx) => {
    const result = await tx.query<{ id: string }>(
      'SELECT id FROM workspaces ORDER BY created_at LIMIT 1',
    );
    return result.rows;
  });
  const workspaceId = workspaces[0]?.id;
  if (!workspaceId) {
    console.log(JSON.stringify({ ok: false, error: 'workspace missing' }));
    process.exit(1);
  }

  if (assetId && !UUID.test(assetId)) {
    console.log(JSON.stringify({ ok: false, error: 'VALIDATION_FAILED', reason: 'asset_id' }));
    process.exit(1);
  }

  let brandId: string | undefined;
  if (assetId) {
    const located = await studio.deps.db.tenant({ workspaceId }, (tx) =>
      tx.query<{ id: string; brand_id: string }>(
        'SELECT id, brand_id FROM assets WHERE id = $1',
        [assetId],
      ),
    );
    const asset = located.rows[0];
    if (!asset) {
      console.log(JSON.stringify({ ok: false, error: 'NOT_FOUND', reason: 'asset_missing' }));
      process.exit(1);
    }
    brandId = asset.brand_id;
  }

  const found = await studio.deps.db.tenant({ workspaceId, brandId: brandId ?? null }, (tx) =>
    tx.query<{ id: string; brand_id: string; external_account_id: string | null; status: string }>(
      brandId
        ? `SELECT id, brand_id, external_account_id, status FROM connections
            WHERE provider = 'zernio' AND status <> 'revoked' AND brand_id = $1
            ORDER BY updated_at DESC LIMIT 1`
        : `SELECT id, brand_id, external_account_id, status FROM connections
            WHERE provider = 'zernio' AND status <> 'revoked'
            ORDER BY updated_at DESC LIMIT 1`,
      brandId ? [brandId] : [],
    ),
  );
  const row = found.rows[0];
  if (!row) {
    console.log(JSON.stringify({ ok: false, error: 'no zernio connection' }));
    process.exit(1);
  }

  const call = {
    actor: { type: 'user' as const, id: 'owner-probe', role: 'owner' as const },
    workspace_id: workspaceId,
    brand_id: row.brand_id,
    trace_id: 'probe-zernio-media',
  };

  if (!assetId) {
    const listed = await studio.connections.list(call);
    const match = listed.find((item) => item.id === row.id);
    console.log(
      JSON.stringify(
        {
          ok: true,
          dry_run: true,
          charge_risk: false,
          mapped: Boolean(row.external_account_id),
          status: match?.status ?? row.status,
          account_label: match?.health?.account_label ?? null,
          media_upload: match?.capabilities.find((item) => item.action === 'media_upload')?.status ?? null,
          feed_publish: match?.capabilities.find((item) => item.action === 'feed_publish')?.status ?? null,
          posts_called: false,
          hint_fa:
            'برای آپلود یک تصویر موجود: --asset-id=<uuid> سپس در صورت تأیید --confirm-upload. پست منتشر نمی‌شود.',
        },
        null,
        2,
      ),
    );
    process.exit(0);
  }

  const result = await studio.zernioMedia.prepare(call, row.id, {
    asset_ids: [assetId],
    confirm_upload: confirm,
  });
  if (!result.ok || result.items.length === 0) {
    console.log(
      JSON.stringify({
        ok: false,
        error: result.error_code ?? 'INVALID_MEDIA',
        reason: 'zero_items',
        dry_run: result.dry_run,
        posts_called: false,
      }),
    );
    process.exit(1);
  }
  console.log(
    JSON.stringify(
      {
        ok: result.ok,
        dry_run: result.dry_run,
        charge_risk: result.charge_risk,
        account_label: result.account_label,
        item_count: result.items.length,
        items: result.items.map((item) => ({
          asset_id: item.asset_id,
          media_type: item.media_type,
          role: item.role,
          checksum: item.checksum,
          expires_at: item.expires_at,
          public_url: item.public_url,
        })),
        posts_called: false,
      },
      null,
      2,
    ),
  );
} catch (error) {
  const code = isStudioError(error) ? error.code : 'INTERNAL';
  console.log(
    JSON.stringify({
      ok: false,
      error: code,
      message_fa: isStudioError(error) ? error.message_fa : undefined,
      action_required: isStudioError(error) ? error.action_required : undefined,
      details: isStudioError(error) ? error.details : undefined,
      posts_called: false,
    }),
  );
  process.exit(1);
} finally {
  await studio.close();
}
