import { createHash, randomUUID } from 'node:crypto';
import { articleInputFields, articleOutputFields, operationKeyPrefix, suggestArticleFieldRole, suggestArticleTools, validPublishInputMapping, validStatusMapping, type ArticleFieldRole } from '@studio/connector-cms';
import { buildProviderCatalog, guardConnector } from '@studio/connectors';
import {
  StudioError,
  type Capability,
  type ConnectionHealth,
  type ConnectionStatus,
  type ConnectionView,
  type ConnectorContext,
  type ConnectorPort,
  type CreateConnectionBody,
  type DiscoveredAccount,
  type ProviderCatalogEntry,
} from '@studio/contracts';
import { assetRepo, connectionRepo, iso, isUniqueViolation, type ConnectionRow, type Tx } from '@studio/data';
import { processScrubber } from '@studio/security';
import { audit, notFound, type BrandCall, type StudioDeps } from './context.ts';

const secretIdOf = (ref: string | null): string | null => (ref ? ref.slice('secret://vault/'.length) : null);

export function createConnectionService(deps: StudioDeps) {
  function view(row: ConnectionRow, capabilities: Capability[]): ConnectionView {
    const manifest = deps.connectors.has(row.provider) ? deps.connectors.get(row.provider).manifest : null;
    return {
      id: row.id,
      brand_id: row.brand_id,
      provider: row.provider,
      protocol: typeof row.config['protocol'] === 'string' ? row.config['protocol'] : null,
      mcp_article_mapping: (() => {
        const raw = row.config['mcp_article_mapping'];
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
        const map = raw as Record<string, unknown>;
        return typeof map['draft_tool'] === 'string' && typeof map['publish_tool'] === 'string' &&
          typeof map['schema_hash'] === 'string' && typeof map['reviewed_at'] === 'string' &&
          Array.isArray(map['field_paths']) && map['field_paths'].every(value => typeof value === 'string') &&
          map['field_roles'] && typeof map['field_roles'] === 'object' && !Array.isArray(map['field_roles']) &&
          Array.isArray(map['required_paths']) && map['required_paths'].every(value => typeof value === 'string')
          ? { draft_tool: map['draft_tool'], publish_tool: map['publish_tool'], schema_hash: map['schema_hash'],
            reviewed_at: map['reviewed_at'], field_paths: map['field_paths'] as string[],
            field_roles: map['field_roles'] as Record<string, ArticleFieldRole>,
            required_paths: map['required_paths'] as string[],
            ...(typeof map['draft_receipt_path'] === 'string' ? { draft_receipt_path: map['draft_receipt_path'] } : {}),
            ...(typeof map['operation_key_prefix'] === 'string' ? { operation_key_prefix: map['operation_key_prefix'] } : {}),
            ...(map['receipt_paths'] && typeof map['receipt_paths'] === 'object' && !Array.isArray(map['receipt_paths']) &&
              ['draft_id', 'published_id', 'published_url'].every(key =>
                typeof (map['receipt_paths'] as Record<string, unknown>)[key] === 'string')
              ? { receipt_paths: map['receipt_paths'] as { draft_id: string; published_id: string; published_url: string } }
              : {}),
            ...(map['publish_inputs'] && typeof map['publish_inputs'] === 'object' && !Array.isArray(map['publish_inputs']) &&
              typeof (map['publish_inputs'] as Record<string, unknown>)['draft_id'] === 'string' &&
              (typeof (map['publish_inputs'] as Record<string, unknown>)['idempotency_key'] === 'string' ||
                (map['publish_inputs'] as Record<string, unknown>)['idempotency_key'] === undefined)
              ? { publish_inputs: map['publish_inputs'] as { draft_id: string; idempotency_key?: string } }
              : {}),
            ...(map['status_mapping'] && typeof map['status_mapping'] === 'object' && !Array.isArray(map['status_mapping']) &&
              ['tool', 'input_key', 'status', 'external_id', 'external_url', 'success_value'].every(key =>
                typeof (map['status_mapping'] as Record<string, unknown>)[key] === 'string')
              ? { status_mapping: map['status_mapping'] as { tool: string; input_key: string; status: string;
                external_id: string; external_url: string; success_value: string } } : {}) } : null;
      })(),
      title_fa: manifest?.title_fa ?? row.provider,
      label: row.label,
      status: row.status,
      is_sample: row.is_sample,
      auth_kind: row.auth_kind,
      external_account_id: row.external_account_id,
      mapped_profile_id:
        typeof row.config['profile_id'] === 'string' && row.config['profile_id'].trim()
          ? row.config['profile_id'].trim()
          : null,
      // مقدار راز هرگز برنمی‌گردد؛ فقط وجودش اعلام می‌شود.
      has_secret: row.secret_ref !== null,
      health: row.health,
      capabilities: capabilities.filter((item) => item.connection_id === row.id),
      created_at: iso(row.created_at),
      updated_at: iso(row.updated_at),
    };
  }

  /** آنچه adapter می‌بیند. راز فقط هنگام نیاز و فقط داخل adapter باز می‌شود و در scrubber ثبت می‌گردد. */
  function connectorContext(row: ConnectionRow, traceId: string): ConnectorContext {
    return {
      connection: {
        id: row.id,
        workspace_id: row.workspace_id,
        brand_id: row.brand_id,
        provider: row.provider,
        external_account_id: row.external_account_id,
        config: row.config,
      },
      trace_id: traceId,
      now: deps.now,
      async resolveSecret() {
        const secretId = secretIdOf(row.secret_ref);
        if (!secretId) return null;
        const sealed = await deps.db.tenant(
          { workspaceId: row.workspace_id, brandId: row.brand_id },
          (tx) => connectionRepo.getSecret(tx, secretId),
        );
        if (!sealed) return null;
        const value = deps.vault.open(sealed, {
          workspace_id: row.workspace_id,
          brand_id: row.brand_id,
          secret_id: secretId,
        });
        processScrubber.register(value);
        return value;
      },
      async readMedia(ref) {
        const record = await deps.db.tenant(
          { workspaceId: row.workspace_id, brandId: row.brand_id },
          (tx) => assetRepo.getAsset(tx, ref.asset_id),
        );
        if (!record) return null;
        if (record.view.version !== ref.version || record.view.checksum !== ref.checksum) return null;
        try {
          const data = await deps.assets.read(record.storage_key, record.view.checksum);
          return {
            bytes: data,
            filename: record.view.filename,
            mime: record.view.mime,
            kind: record.view.kind,
            metadata: record.metadata,
          };
        } catch {
          return null;
        }
      },
    };
  }

  /** adapter با نگهبان capability؛ قابلیت‌ها از نتیجهٔ آخرین آزمون همان اتصال در پایگاه داده می‌آیند. */
  function guardedPort(row: ConnectionRow): ConnectorPort {
    return guardConnector(deps.connectors.get(row.provider), async () => {
      const capabilities = await deps.db.tenant(
        { workspaceId: row.workspace_id, brandId: row.brand_id },
        (tx) => connectionRepo.listCapabilities(tx, row.brand_id),
      );
      return capabilities.filter((item) => item.connection_id === row.id);
    });
  }

  /** آزمون اتصال: ابتدا validate (فقط خواندن)، سپس کشف قابلیت واقعی. شبکه بیرون از تراکنش انجام می‌شود. */
  async function probe(
    row: ConnectionRow,
    traceId: string,
  ): Promise<{ status: ConnectionStatus; health: ConnectionHealth; capabilities: Awaited<ReturnType<ConnectorPort['discoverCapabilities']>> }> {
    const port = deps.connectors.get(row.provider);
    const ctx = connectorContext(row, traceId);
    const health = await port.validateConnection(ctx);
    const capabilities = await port.discoverCapabilities(ctx);
    const status: ConnectionStatus = health.ok
      ? 'active'
      : health.error_code === 'AUTH_EXPIRED' || health.status === 'not_configured'
        ? 'needs_access'
        : 'error';
    return { status, health, capabilities };
  }

  /** کشف تازه را در پایگاه می‌نویسد تا نگهبان از وضعیت واقعی همان اتصال استفاده کند، نه ادعای ثابت manifest. */
  async function persistProbe(call: BrandCall, row: ConnectionRow) {
    const result = await probe(row, call.trace_id);
    const updated = await deps.db.tenant(
      { workspaceId: call.workspace_id, brandId: call.brand_id },
      async (tx) => {
        const next = await connectionRepo.updateConnectionState(tx, row.id, {
          status: result.status,
          health: result.health,
        });
        await connectionRepo.replaceCapabilities(tx, row, result.capabilities);
        return next;
      },
    );
    return { row: (updated ?? row) as ConnectionRow, result };
  }

  async function loadRow(tx: Tx, connectionId: string): Promise<ConnectionRow> {
    const row = await connectionRepo.getConnection(tx, connectionId);
    if (!row) throw notFound('اتصال');
    return row;
  }

  async function test(call: BrandCall, connectionId: string): Promise<ConnectionView> {
    const scope = { workspaceId: call.workspace_id, brandId: call.brand_id };
    const row = await deps.db.tenant(scope, (tx) => loadRow(tx, connectionId));
    if (row.status === 'revoked') {
      throw new StudioError('CONFLICT', { message_fa: 'این اتصال قطع شده است؛ اتصال تازه بسازید.' });
    }
    const { row: updated, result } = await persistProbe(call, row);
    return deps.db.tenant(scope, async (tx) => {
      await audit(tx, call, {
        action: 'connection.test',
        target_type: 'connection',
        target_id: connectionId,
        outcome: result.health.ok ? 'succeeded' : 'failed',
        metadata: { status: result.status, error_code: result.health.error_code },
      });
      const capabilities = await connectionRepo.listCapabilities(tx, call.brand_id);
      return view(updated, capabilities);
    });
  }

  return {
    connectorContext,
    guardedPort,

    async describeMcpTools(call: BrandCall, connectionId: string) {
      const row = await deps.db.tenant({ workspaceId: call.workspace_id, brandId: call.brand_id }, (tx) =>
        loadRow(tx, connectionId));
      if (row.status === 'revoked' || row.provider !== 'cms' || !['content-article-mcp-v1', 'mcp-generic-v1'].includes(String(row.config['protocol'])))
        throw new StudioError('UNSUPPORTED_CAPABILITY', { message_fa: 'این اتصال MCP قابل کشف نیست.' });
      const port = deps.connectors.get(row.provider);
      if (!port.describeMcpTools) throw new StudioError('UNSUPPORTED_CAPABILITY');
      const tools = await port.describeMcpTools(connectorContext(row, call.trace_id));
      const schema_hash = createHash('sha256').update(JSON.stringify(tools)).digest('hex');
      return { schema_hash, items: tools.map(tool => ({ ...tool, article_fields: articleInputFields(tool)
        .map(field => ({ ...field, suggested_role: suggestArticleFieldRole(field.path) })),
        output_fields: articleOutputFields(tool) })) };
    },

    async reviewMcpArticleMapping(call: BrandCall, connectionId: string,
      body: { draft_tool: string; publish_tool: string; schema_hash: string;
        field_roles: Record<string, ArticleFieldRole>;
        draft_receipt_path?: string;
        receipt_paths?: { draft_id: string; published_id: string; published_url: string };
        publish_inputs?: { draft_id: string; idempotency_key?: string };
        status_mapping?: { tool: string; input_key: string; status: string; external_id: string;
          external_url: string; success_value: string } }): Promise<ConnectionView> {
      if (body.draft_tool === body.publish_tool) throw new StudioError('VALIDATION_FAILED');
      const discovery = await this.describeMcpTools(call, connectionId);
      if (discovery.schema_hash !== body.schema_hash) throw new StudioError('CONFLICT', {
        message_fa: 'ساختار ابزارهای سایت تغییر کرده است؛ فهرست را دوباره بخوانید.',
      });
      const proposed = suggestArticleTools(discovery.items);
      if (!proposed.some(item => item.tool_name === body.draft_tool && item.operation === 'create_draft') ||
          !proposed.some(item => item.tool_name === body.publish_tool && item.operation === 'publish'))
        throw new StudioError('VALIDATION_FAILED', { message_fa: 'ابزارهای انتخابی با ساختار مقاله سازگار تشخیص داده نشدند.' });
      const draftFields = discovery.items.find(item => item.name === body.draft_tool)?.article_fields ?? [];
      if (!draftFields.length) throw new StudioError('VALIDATION_FAILED', { message_fa: 'ساختار ورودی ابزار مقاله فیلد مشخصی ندارد.' });
      const paths = draftFields.map(field => field.path);
      if (Object.keys(body.field_roles).length !== paths.length || paths.some(path => !Object.hasOwn(body.field_roles, path)))
        throw new StudioError('VALIDATION_FAILED', { message_fa: 'نقش همهٔ فیلدهای کشف‌شده باید بررسی شود.' });
      const keyFields = draftFields.filter(field => body.field_roles[field.path] === 'operation_key');
      if (keyFields.length > 1 || keyFields.some(field => field.type !== 'string'))
        throw new StudioError('VALIDATION_FAILED', { message_fa: 'حداکثر یک فیلد رشته‌ای برای کلید عملیات پیش‌نویس مجاز است.' });
      const draftTool = discovery.items.find(item => item.name === body.draft_tool);
      const operationPrefix = keyFields.length && draftTool
        ? operationKeyPrefix(draftTool, keyFields[0]!.path) : null;
      if (body.receipt_paths) {
        const draftOutputs = discovery.items.find(item => item.name === body.draft_tool)?.output_fields ?? [];
        const publishOutputs = discovery.items.find(item => item.name === body.publish_tool)?.output_fields ?? [];
        const hasStringPath = (fields: typeof draftOutputs, path: string) =>
          fields.some(field => field.path === path && field.type === 'string');
        if (!hasStringPath(draftOutputs, body.receipt_paths.draft_id) ||
            !hasStringPath(publishOutputs, body.receipt_paths.published_id) ||
            !hasStringPath(publishOutputs, body.receipt_paths.published_url) ||
            body.receipt_paths.published_id === body.receipt_paths.published_url)
          throw new StudioError('VALIDATION_FAILED', { message_fa: 'مسیر رسید باید از فیلد رشته‌ای خروجی همان ابزار انتخاب شود.' });
      }
      if (body.draft_receipt_path) {
        const outputs = discovery.items.find(item => item.name === body.draft_tool)?.output_fields ?? [];
        const parts = body.draft_receipt_path.split('.');
        const root = outputs.find(field => field.path === parts[0]);
        const advertised = outputs.some(field => field.path === body.draft_receipt_path &&
          ['string', 'integer', 'number'].includes(field.type));
        const opaque = parts.length > 1 && root?.type === 'unknown';
        if (parts.length > 8 || !parts.every(part => /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(part)) ||
            !advertised && !opaque) throw new StudioError('VALIDATION_FAILED', {
          message_fa: 'مسیر شناسهٔ پیش‌نویس باید زیر یک خروجی مبهم یا در schema همان ابزار اعلام شده باشد.',
        });
      }
      if (body.publish_inputs) {
        const publishFields = discovery.items.find(item => item.name === body.publish_tool)?.article_fields ?? [];
        if (!validPublishInputMapping(publishFields, body.publish_inputs))
          throw new StudioError('VALIDATION_FAILED', {
            message_fa: 'همهٔ فیلدهای اجباری انتشار باید به شناسهٔ پیش‌نویس یا کلید عملیات نگاشت شوند.',
          });
      }
      if (body.status_mapping) {
        const tool = discovery.items.find(item => item.name === body.status_mapping!.tool);
        if (!tool || [body.draft_tool, body.publish_tool].includes(tool.name) ||
            !/^[A-Za-z0-9_.-]{1,64}$/.test(body.status_mapping.success_value) ||
            !validStatusMapping(tool, body.status_mapping))
          throw new StudioError('VALIDATION_FAILED', {
            message_fa: 'ابزار پیگیری یا مسیرهای ورودی/خروجی آن با schema فعلی سازگار نیست.',
          });
      }
      const scope = { workspaceId: call.workspace_id, brandId: call.brand_id };
      return deps.db.tenant(scope, async (tx) => {
        const row = await loadRow(tx, connectionId);
        if (row.status === 'revoked' || row.config['protocol'] !== 'mcp-generic-v1')
          throw new StudioError('UNSUPPORTED_CAPABILITY');
        const mapping = { draft_tool: body.draft_tool, publish_tool: body.publish_tool,
          schema_hash: body.schema_hash, reviewed_at: deps.now().toISOString(), reviewed_by: call.actor.id,
          field_paths: paths, field_roles: body.field_roles,
          ...(body.draft_receipt_path ? { draft_receipt_path: body.draft_receipt_path } : {}),
          ...(operationPrefix ? { operation_key_prefix: operationPrefix } : {}),
          ...(body.receipt_paths ? { receipt_paths: body.receipt_paths } : {}),
          ...(body.publish_inputs ? { publish_inputs: body.publish_inputs } : {}),
          ...(body.status_mapping ? { status_mapping: body.status_mapping } : {}),
          required_paths: draftFields.filter(field => field.required).map(field => field.path),
          fields: draftFields.map(({ suggested_role: _suggested_role, ...field }) => field) };
        const updated = await connectionRepo.mergeConnectionConfig(tx, connectionId, { mcp_article_mapping: mapping });
        await audit(tx, call, { action: 'connection.mcp_mapping_review', target_type: 'connection', target_id: connectionId,
          outcome: 'succeeded', metadata: { draft_tool: body.draft_tool, publish_tool: body.publish_tool,
            schema_hash: body.schema_hash } });
        const capabilities = await connectionRepo.listCapabilities(tx, call.brand_id);
        return view(updated ?? row, capabilities);
      });
    },

    async refreshCapabilities(call: BrandCall, connectionId: string): Promise<ConnectionRow> {
      const row = await deps.db.tenant({ workspaceId: call.workspace_id, brandId: call.brand_id }, (tx) =>
        loadRow(tx, connectionId),
      );
      if (row.status === 'revoked') {
        throw new StudioError('CONFLICT', { message_fa: 'این اتصال قطع شده است؛ اتصال تازه بسازید.' });
      }
      const { row: updated } = await persistProbe(call, row);
      return updated;
    },

    catalog(): ProviderCatalogEntry[] {
      return buildProviderCatalog(deps.register, deps.connectors);
    },

    async list(call: BrandCall): Promise<ConnectionView[]> {
      return deps.db.tenant({ workspaceId: call.workspace_id, brandId: call.brand_id }, async (tx) => {
        const rows = await connectionRepo.listConnections(tx, call.brand_id);
        const capabilities = await connectionRepo.listCapabilities(tx, call.brand_id);
        return rows.map((row) => view(row, capabilities));
      });
    },

    async listRows(call: BrandCall): Promise<{ rows: ConnectionRow[]; capabilities: Capability[] }> {
      return deps.db.tenant({ workspaceId: call.workspace_id, brandId: call.brand_id }, async (tx) => ({
        rows: await connectionRepo.listConnections(tx, call.brand_id),
        capabilities: await connectionRepo.listCapabilities(tx, call.brand_id),
      }));
    },

    async create(call: BrandCall, body: CreateConnectionBody): Promise<ConnectionView> {
      if (!deps.connectors.has(body.provider)) {
        const entry = buildProviderCatalog(deps.register, deps.connectors).find(
          (item) => item.manifest.provider_id === body.provider,
        );
        throw new StudioError('UNSUPPORTED_CAPABILITY', {
          message_fa:
            entry?.blocked_reason_fa ??
            `برای «${body.provider}» adapter اجرایی وجود ندارد؛ اتصال ساختگی یا حدسی ساخته نمی‌شود.`,
          action_required: 'تا آماده‌شدن adapter از خروجی دستی استفاده کنید.',
        });
      }
      const manifest = deps.connectors.get(body.provider).manifest;
      if (manifest.is_sample && !deps.settings.sampleData) {
        throw new StudioError('FORBIDDEN', { message_fa: 'اتصال نمونه در این نصب غیرفعال است.' });
      }
      if (body.secret) processScrubber.register(body.secret);

      const created = await deps.db.tenant(
        { workspaceId: call.workspace_id, brandId: call.brand_id },
        async (tx) => {
          let secretRef: string | null = null;
          if (body.secret) {
            const secretId = randomUUID();
            const sealed = deps.vault.seal(body.secret, {
              workspace_id: call.workspace_id,
              brand_id: call.brand_id,
              secret_id: secretId,
            });
            await connectionRepo.insertSecret(tx, {
              id: secretId,
              workspace_id: call.workspace_id,
              brand_id: call.brand_id,
              purpose: `connection:${body.provider}`,
              ...sealed,
            });
            secretRef = `secret://vault/${secretId}`;
          }
          const row = await connectionRepo.insertConnection(tx, {
            workspace_id: call.workspace_id,
            brand_id: call.brand_id,
            provider: body.provider,
            label: body.label?.trim() || manifest.title_fa,
            status: 'needs_access',
            is_sample: manifest.is_sample,
            auth_kind: body.provider === 'cms' && ['content-article-v2', 'content-article-mcp-v1', 'mcp-generic-v1'].includes(String(body.config?.['protocol']))
              ? 'oauth2' : manifest.auth_kind,
            secret_ref: secretRef,
            config: body.config ?? {},
          });
          await audit(tx, call, {
            action: 'connection.create',
            target_type: 'connection',
            target_id: row.id,
            outcome: 'succeeded',
            metadata: { provider: row.provider, is_sample: row.is_sample, has_secret: secretRef !== null },
          });
          return row;
        },
      );
      return test(call, created.id);
    },

    /** Rewrap a same-brand MCP credential into a new Vault record. The source
     * and generic connection can then be revoked independently. */
    async cloneMcpCredential(call: BrandCall, sourceId: string, resourceUrl: string, scope?: string): Promise<ConnectionView> {
      const source = await deps.db.tenant({ workspaceId: call.workspace_id, brandId: call.brand_id },
        tx => loadRow(tx, sourceId));
      if (source.status === 'revoked' || source.provider !== 'cms' ||
          !['content-article-mcp-v1', 'mcp-generic-v1'].includes(String(source.config['protocol'])) ||
          typeof source.config['base_url'] !== 'string' || typeof source.config['client_id'] !== 'string' ||
          !source.secret_ref) throw new StudioError('VALIDATION_FAILED');
      let target: URL, original: URL;
      try { target = new URL(resourceUrl); original = new URL(source.config['base_url']); }
      catch { throw new StudioError('VALIDATION_FAILED'); }
      if (target.protocol !== 'https:' || target.origin !== original.origin || target.search || target.hash ||
          target.pathname === '/' || target.pathname.includes('//')) throw new StudioError('VALIDATION_FAILED');
      const secret = await connectorContext(source, call.trace_id).resolveSecret();
      if (!secret) throw new StudioError('AUTH_EXPIRED');
      return this.create(call, { provider: 'cms', label: `MCP عمومی — ${target.hostname}`, secret,
        config: { protocol: 'mcp-generic-v1', base_url: target.href, client_id: source.config['client_id'],
          ...(scope !== undefined ? { scope } : typeof source.config['scope'] === 'string' ? { scope: source.config['scope'] } : {}) } });
    },

    test,

    async listAccounts(call: BrandCall, connectionId: string): Promise<DiscoveredAccount[]> {
      const row = await deps.db.tenant({ workspaceId: call.workspace_id, brandId: call.brand_id }, (tx) =>
        loadRow(tx, connectionId),
      );
      if (row.status === 'revoked') {
        throw new StudioError('CONFLICT', { message_fa: 'این اتصال قطع شده است؛ اتصال تازه بسازید.' });
      }
      const port = deps.connectors.get(row.provider);
      if (typeof port.listAccounts !== 'function') {
        throw new StudioError('UNSUPPORTED_CAPABILITY', {
          message_fa: 'این ارائه‌دهنده قابلیت کشف حساب ندارد.',
        });
      }
      const listed = await port.listAccounts(connectorContext(row, call.trace_id));
      const rank = (platform: string): number => (platform === 'instagram' ? 0 : platform === 'linkedin' ? 1 : 2);
      return [...listed]
        .sort((a, b) => rank(a.platform) - rank(b.platform) || a.id.localeCompare(b.id))
        .map((item) => ({
          id: item.id,
          platform: item.platform,
          profile_id: item.profile_id,
          profile_name: item.profile_name,
          username: item.username,
          display_name: item.display_name,
          is_active: item.is_active,
          needs_reconnection: item.needs_reconnection,
        }));
    },

    async mapAccount(call: BrandCall, connectionId: string, accountId: string): Promise<ConnectionView> {
      const scope = { workspaceId: call.workspace_id, brandId: call.brand_id };
      const row = await deps.db.tenant(scope, (tx) => loadRow(tx, connectionId));
      if (row.status === 'revoked') {
        throw new StudioError('CONFLICT', { message_fa: 'این اتصال قطع شده است؛ اتصال تازه بسازید.' });
      }
      const port = deps.connectors.get(row.provider);
      if (typeof port.listAccounts !== 'function') {
        throw new StudioError('UNSUPPORTED_CAPABILITY', {
          message_fa: 'این ارائه‌دهنده قابلیت نگاشت حساب ندارد.',
        });
      }
      const listed = await port.listAccounts(connectorContext(row, call.trace_id));
      const account = listed.find((item) => item.id === accountId);
      if (!account) {
        throw new StudioError('NOT_FOUND', { message_fa: 'این حساب در اتصال فعلی یافت نشد.' });
      }
      const taken = await deps.db.tenant({ workspaceId: call.workspace_id }, (tx) =>
        connectionRepo.findActiveAccountMapping(tx, call.workspace_id, row.provider, account.id),
      );
      if (taken && taken.id !== row.id) {
        throw new StudioError('CONFLICT', {
          message_fa: 'این حساب ارائه‌دهنده به برند دیگری در همین فضای کاری نگاشته شده است.',
        });
      }
      const config = {
        ...row.config,
        profile_id: account.profile_id,
        account_platform: account.platform,
      };
      try {
        await deps.db.tenant(scope, async (tx) => {
          const updated = await connectionRepo.mapConnectionAccount(tx, connectionId, {
            external_account_id: account.id,
            config,
          });
          if (!updated) throw notFound('اتصال');
          await audit(tx, call, {
            action: 'connection.map_account',
            target_type: 'connection',
            target_id: connectionId,
            outcome: 'succeeded',
            metadata: { provider: row.provider, platform: account.platform },
          });
        });
      } catch (error) {
        if (isUniqueViolation(error, 'connections_workspace_account_key')) {
          throw new StudioError('CONFLICT', {
            message_fa: 'این حساب ارائه‌دهنده به برند دیگری در همین فضای کاری نگاشته شده است.',
          });
        }
        throw error;
      }
      return test(call, connectionId);
    },

    /** قطع اتصال: راز نابود می‌شود و قابلیت‌ها پاک می‌شوند؛ فقط همین اتصال متوقف می‌شود. */
    async revoke(call: BrandCall, connectionId: string): Promise<ConnectionView> {
      const scope = { workspaceId: call.workspace_id, brandId: call.brand_id };
      const row = await deps.db.tenant(scope, (tx) => loadRow(tx, connectionId));
      if (row.status !== 'revoked' && deps.connectors.has(row.provider)) {
        await deps.connectors
          .get(row.provider)
          .revoke(connectorContext(row, call.trace_id))
          .catch(() => undefined);
      }
      return deps.db.tenant(scope, async (tx) => {
        const secretId = secretIdOf(row.secret_ref);
        if (secretId) await connectionRepo.destroySecret(tx, secretId);
        const updated = await connectionRepo.updateConnectionState(tx, connectionId, {
          status: 'revoked',
          health: null,
          secret_ref: null,
        });
        await connectionRepo.replaceCapabilities(tx, row, []);
        await audit(tx, call, {
          action: 'connection.revoke',
          target_type: 'connection',
          target_id: connectionId,
          outcome: 'succeeded',
          metadata: { provider: row.provider },
        });
        return view(updated as ConnectionRow, []);
      });
    },
  };
}

export type ConnectionService = ReturnType<typeof createConnectionService>;
