/**
 * خشک‌اجرای انتشار اینستاگرام از زرنیو برای مالک — بدون POST /v1/posts و بدون آپلود تازه.
 *
 *   node scripts/probe-zernio-publish.ts --content-id=<uuid>
 *
 * کلید، نشانی امضاشده و راز چاپ نمی‌شود. انتشار زنده از این اسکریپت انجام نمی‌شود.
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

const contentId = flagValue('--content-id');
const config = loadRuntimeConfig();
const studio = createStudioFromConfig({
  config,
  databaseUrl: resolveDatabaseUrls(config).app,
});

try {
  const workspaces = await studio.deps.db.identity(async (tx) => {
    const result = await tx.query<{ id: string }>('SELECT id FROM workspaces ORDER BY created_at LIMIT 1');
    return result.rows;
  });
  const workspaceId = workspaces[0]?.id;
  if (!workspaceId) {
    console.log(JSON.stringify({ ok: false, error: 'workspace missing', posts_called: false }));
    process.exit(1);
  }

  if (!contentId || !UUID.test(contentId)) {
    console.log(
      JSON.stringify({
        ok: false,
        error: 'VALIDATION_FAILED',
        reason: 'content_id',
        posts_called: false,
        hint_fa: 'شناسهٔ محتوا را با --content-id بدهید. این فرمان پست منتشر نمی‌کند.',
      }),
    );
    process.exit(1);
  }

  const located = await studio.deps.db.tenant({ workspaceId }, (tx) =>
    tx.query<{ id: string; brand_id: string }>('SELECT id, brand_id FROM content_items WHERE id = $1', [contentId]),
  );
  const content = located.rows[0];
  if (!content) {
    console.log(JSON.stringify({ ok: false, error: 'NOT_FOUND', reason: 'content_missing', posts_called: false }));
    process.exit(1);
  }

  const found = await studio.deps.db.tenant({ workspaceId, brandId: content.brand_id }, (tx) =>
    tx.query<{ id: string }>(
      `SELECT id FROM connections
        WHERE provider = 'zernio' AND status <> 'revoked' AND brand_id = $1 AND external_account_id IS NOT NULL
        ORDER BY updated_at DESC LIMIT 1`,
      [content.brand_id],
    ),
  );
  const connectionId = found.rows[0]?.id;
  if (!connectionId) {
    console.log(JSON.stringify({ ok: false, error: 'NOT_FOUND', reason: 'zernio_unmapped', posts_called: false }));
    process.exit(1);
  }

  const call = {
    actor: { type: 'user' as const, id: 'owner-probe', role: 'owner' as const },
    workspace_id: workspaceId,
    brand_id: content.brand_id,
    trace_id: 'probe-zernio-publish',
  };

  const preview = await studio.zernioPublish.preview(call, contentId, {
    connection_id: connectionId,
    confirm_publish: false,
  });
  console.log(JSON.stringify({ ...preview, posts_called: false }, null, 2));
} catch (error) {
  const code = isStudioError(error) ? error.code : 'INTERNAL';
  console.log(
    JSON.stringify({
      ok: false,
      error: code,
      message_fa: isStudioError(error) ? error.message_fa : undefined,
      posts_called: false,
    }),
  );
  process.exit(1);
} finally {
  await studio.close();
}
