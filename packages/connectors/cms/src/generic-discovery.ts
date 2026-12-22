/** A bounded, read-only view of an arbitrary MCP server's advertised tools.
 * Discovery describes a server; it never authorizes execution or infers that a
 * tool creates/publishes articles merely from its name or prose description. */
export interface DiscoveredMcpTool {
  name: string;
  description: string | null;
  input_schema: Record<string, unknown>;
  output_schema: Record<string, unknown> | null;
}

/** Suggestions are evidence for an owner to review, never executable routes. */
export interface ArticleToolSuggestion {
  tool_name: string;
  operation: 'create_draft' | 'publish' | 'unknown';
  fields: readonly string[];
  requires_review: true;
}

export interface ArticleInputField {
  path: string;
  type: string;
  required: boolean;
  min_length: number | null;
  max_length: number | null;
  constant?: string | number | boolean | null;
}

export const ARTICLE_FIELD_ROLES = ['title', 'body', 'slug', 'intro', 'conclusion', 'excerpt',
  'meta_description', 'meta_keywords', 'operation_key', 'content_id', 'revision', 'intent_id',
  'content_hash', 'unmapped'] as const;
export type ArticleFieldRole = typeof ARTICLE_FIELD_ROLES[number];

export function suggestArticleFieldRole(path: string): ArticleFieldRole {
  // A Persian draft must not be copied into a second language as a guessed translation.
  if (path.toLowerCase().split('.').includes('en')) return 'unmapped';
  const part = path.split('.').at(-1)?.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase() ?? '';
  if (['title', 'headline', 'name'].includes(part)) return 'title';
  if (['body', 'content', 'article_body', 'html'].includes(part)) return 'body';
  if (['slug', 'permalink'].includes(part)) return 'slug';
  if (['intro', 'introduction'].includes(part)) return 'intro';
  if (['conclusion', 'closing'].includes(part)) return 'conclusion';
  if (['excerpt', 'summary'].includes(part)) return 'excerpt';
  if (['meta_description', 'seo_description'].includes(part)) return 'meta_description';
  if (['meta_keywords', 'seo_keywords'].includes(part)) return 'meta_keywords';
  if (['idempotency_key', 'operation_key'].includes(part)) return 'operation_key';
  if (['content_id', 'revision', 'intent_id', 'content_hash'].includes(part)) return part as ArticleFieldRole;
  return 'unmapped';
}

/** Build reviewable JSON from an already written article. It never calls MCP. */
export function renderMappedArticleDraft(mapping: {
  fields: readonly ArticleInputField[];
  field_roles: Readonly<Record<string, ArticleFieldRole>>;
}, source: { title: string; text: string; slug: string }): { text: string; issues: string[] } {
  const paragraphs = source.text.split(/\n\s*\n/).map(value => value.trim()).filter(Boolean);
  const intro = paragraphs.find(value => !value.startsWith('عنوان:') && !value.startsWith('##')) ?? '';
  const conclusion = paragraphs.at(-1) ?? '';
  const value: Record<Exclude<ArticleFieldRole, 'unmapped' | 'operation_key' | 'content_id' | 'revision' | 'intent_id' | 'content_hash'>, string> = {
    title: source.title, body: source.text, slug: source.slug, intro, conclusion,
    excerpt: source.text.slice(0, 160), meta_description: source.text.slice(0, 160), meta_keywords: '',
  };
  const output: Record<string, unknown> = {};
  const issues: string[] = [];
  for (const field of mapping.fields) {
    const role = mapping.field_roles[field.path] ?? 'unmapped';
    if (role === 'operation_key' || role === 'content_id' || role === 'revision' ||
        role === 'intent_id' || role === 'content_hash') {
      if (field.type !== (role === 'revision' ? 'integer' : 'string'))
        issues.push(field.path + ': system field type mismatch');
      continue;
    }
    if (Object.hasOwn(field, 'constant')) {
      const parts = field.path.split('.');
      if (parts.some(part => !/^[A-Za-z0-9_-]{1,128}$/.test(part) ||
        ['__proto__', 'constructor', 'prototype'].includes(part))) { issues.push(field.path + ': unsafe path'); continue; }
      let target = output;
      for (const part of parts.slice(0, -1)) {
        target[part] ??= {};
        target = target[part] as Record<string, unknown>;
      }
      target[parts.at(-1)!] = field.constant;
      continue;
    }
    if (role === 'unmapped') { if (field.required) issues.push(field.path + ': no content mapping'); continue; }
    if (field.type !== 'string' && field.type !== 'unknown') {
      issues.push(field.path + ': unsupported field type'); continue;
    }
    const text = value[role];
    if (field.required && !text) issues.push(field.path + ': empty required value');
    if (field.min_length !== null && text.length < field.min_length) issues.push(field.path + ': below minLength');
    if (field.max_length !== null && text.length > field.max_length) issues.push(field.path + ': above maxLength');
    const parts = field.path.split('.');
    if (parts.some(part => !/^[A-Za-z0-9_-]{1,128}$/.test(part) || part === '__proto__' || part === 'constructor')) {
      issues.push(field.path + ': unsafe path');
      continue;
    }
    let target = output;
    for (const part of parts.slice(0, -1)) {
      target[part] ??= {};
      target = target[part] as Record<string, unknown>;
    }
    const leaf = parts.at(-1)!;
    target[leaf] = text;
  }
  return { text: JSON.stringify(output), issues };
}

/** Complete the already generated JSON using a stable ActionIntent provider key.
 * This only prepares arguments; the caller must validate fresh discovery and
 * authority before any tool call. */
export function prepareMappedDraftRequest(mapping: {
  fields: readonly ArticleInputField[];
  field_roles: Readonly<Record<string, ArticleFieldRole>>;
}, draftJson: string, operation: { providerKey: string; contentId: string; revision: number;
  intentId: string; contentHash: string }): Record<string, unknown> {
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(operation.providerKey) ||
      !/^[A-Za-z0-9._:-]{1,128}$/.test(operation.contentId) ||
      !/^[A-Za-z0-9._:-]{1,128}$/.test(operation.intentId) ||
      !/^[a-f0-9]{64}$/.test(operation.contentHash) ||
      !Number.isSafeInteger(operation.revision) || operation.revision < 1) throw Error('Invalid operation context');
  const keyFields = mapping.fields.filter(field => mapping.field_roles[field.path] === 'operation_key');
  if (keyFields.length !== 1 || keyFields[0]?.type !== 'string') throw Error('Exactly one operation key field required');
  const parsed: unknown = JSON.parse(draftJson);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw Error('Invalid draft JSON');
  const output = structuredClone(parsed) as Record<string, unknown>;
  const systemValues: Record<string, string | number> = {
    operation_key: operation.providerKey, content_id: operation.contentId, revision: operation.revision,
    intent_id: operation.intentId, content_hash: operation.contentHash,
  };
  for (const field of mapping.fields) {
    const role = mapping.field_roles[field.path] ?? 'unmapped';
    if (!Object.hasOwn(systemValues, role)) continue;
    if (field.type !== (role === 'revision' ? 'integer' : 'string'))
      throw Error('System field type mismatch');
    const parts = field.path.split('.');
    if (!parts.every(part => /^[A-Za-z0-9_-]{1,128}$/.test(part) &&
        !['__proto__', 'constructor', 'prototype'].includes(part))) throw Error('Unsafe system field path');
    let target = output;
    for (const part of parts.slice(0, -1)) {
      if (target[part] === undefined) target[part] = {};
      if (!target[part] || typeof target[part] !== 'object' || Array.isArray(target[part]))
        throw Error('System field parent is not an object');
      target = target[part] as Record<string, unknown>;
    }
    const leaf = parts.at(-1)!;
    if (Object.hasOwn(target, leaf)) throw Error('Draft already contains system field');
    target[leaf] = systemValues[role];
  }
  for (const field of mapping.fields.filter(field => field.required)) {
    let value: unknown = output;
    for (const part of field.path.split('.')) value = value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)[part] : undefined;
    if (value === undefined || value === null || value === '') throw Error('Missing required draft field');
  }
  return output;
}

/** Extract a compact reviewable field inventory from the draft tool's input.
 * Local refs are resolved as data, never fetched or executed. */
export function articleInputFields(tool: DiscoveredMcpTool): ArticleInputField[] {
  const root = tool.input_schema;
  const seen = new Set<unknown>();
  const fields: ArticleInputField[] = [];
  function deref(value: unknown): Record<string, unknown> | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const row = value as Record<string, unknown>;
    if (typeof row['$ref'] !== 'string') return row;
    if (!row['$ref'].startsWith('#/')) return null;
    let at: unknown = root;
    for (const part of row['$ref'].slice(2).split('/')) {
      const key = part.replace(/~1/g, '/').replace(/~0/g, '~');
      at = at && typeof at === 'object' && !Array.isArray(at) ? (at as Record<string, unknown>)[key] : null;
    }
    return at && typeof at === 'object' && !Array.isArray(at) ? at as Record<string, unknown> : null;
  }
  function walk(raw: unknown, path: string, required: boolean, depth: number): void {
    if (depth > 12 || fields.length > 100) throw Error('Article schema field limit exceeded');
    const schema = deref(raw);
    if (!schema || seen.has(schema)) return;
    seen.add(schema);
    const props = deref(schema['properties']);
    if (props && Object.keys(props).length) {
      const requiredNames = new Set(Array.isArray(schema['required']) ? schema['required'].filter((v): v is string => typeof v === 'string') : []);
      for (const [key, child] of Object.entries(props)) {
        if (!/^[A-Za-z0-9_-]{1,128}$/.test(key)) continue;
        walk(child, path ? path + '.' + key : key, required && requiredNames.has(key), depth + 1);
      }
    } else if (path) {
      const declared = schema['type'];
      const type = typeof declared === 'string' ? declared :
        Array.isArray(declared) && declared.length === 2 && declared.includes('null')
          ? String(declared.find(value => value !== 'null')) : 'unknown';
      const length = (key: string) => Number.isSafeInteger(schema[key]) && Number(schema[key]) >= 0 ? Number(schema[key]) : null;
      const constant = schema['const'];
      fields.push({ path, type, required, min_length: length('minLength'), max_length: length('maxLength'),
        ...(Object.hasOwn(schema, 'const') && (constant === null || ['string', 'number', 'boolean'].includes(typeof constant))
          ? { constant: constant as string | number | boolean | null } : {}) });
    }
    seen.delete(schema);
  }
  walk(root, '', true, 0);
  return fields;
}

/** Output schema is only an advertised shape; selected receipt paths still need
 * review and a live acceptance test before they can authorize a write. */
export function articleOutputFields(tool: DiscoveredMcpTool): ArticleInputField[] {
  return tool.output_schema ? articleInputFields({ ...tool, input_schema: tool.output_schema }) : [];
}

/** Extract only an anchored literal prefix from an advertised key pattern.
 * Never compile or execute a server-supplied regex. */
export function operationKeyPrefix(tool: DiscoveredMcpTool, path: string): string | null {
  let node: unknown = tool.input_schema;
  for (const part of path.split('.')) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return null;
    const props = (node as Record<string, unknown>)['properties'];
    node = props && typeof props === 'object' && !Array.isArray(props)
      ? (props as Record<string, unknown>)[part] : undefined;
  }
  const pattern = node && typeof node === 'object' && !Array.isArray(node)
    ? (node as Record<string, unknown>)['pattern'] : null;
  if (typeof pattern !== 'string' || !pattern.startsWith('^')) return null;
  let literal = '';
  for (const char of pattern.slice(1)) {
    if (!/[A-Za-z0-9._:-]/.test(char)) break;
    literal += char;
    if (literal.length > 32) return null;
  }
  return literal || null;
}

/** Input binding is structural evidence only. Runtime receipt and recovery
 * checks are separate requirements before any generic write can be enabled. */
export function validPublishInputMapping(fields: readonly ArticleInputField[],
  mapping: { draft_id: string; idempotency_key?: string }): boolean {
  const selected = [mapping.draft_id, ...(mapping.idempotency_key ? [mapping.idempotency_key] : [])];
  const stringPaths = new Set(fields.filter(field => field.type === 'string').map(field => field.path));
  return selected.every(path => stringPaths.has(path)) && new Set(selected).size === selected.length &&
    fields.every(field => !field.required || selected.includes(field.path));
}

export function validStatusMapping(tool: DiscoveredMcpTool, mapping: {
  input_key: string; status: string; external_id: string; external_url: string;
}): boolean {
  const inputs = articleInputFields(tool);
  const outputs = articleOutputFields(tool);
  const input = inputs.find(field => field.path === mapping.input_key && field.type === 'string');
  const selectedOutputs = [mapping.status, mapping.external_id, mapping.external_url];
  return Boolean(input) && inputs.every(field => !field.required || field.path === mapping.input_key) &&
    new Set(selectedOutputs).size === selectedOutputs.length &&
    selectedOutputs.every(path => outputs.some(field => field.path === path && field.type === 'string'));
}

/** A remote lookup is evidence of success only when every reviewed value and
 * destination matches. Every other result stays unknown; it never proves that
 * a publish can be safely retried. */
export function interpretStatusReceipt(value: unknown, mapping: {
  status: string; external_id: string; external_url: string; success_value: string;
}, expectedOrigin: string): { status: 'succeeded'; external_id: string; external_url: string } | { status: 'unknown' } {
  function at(path: string): unknown {
    if (!path.split('.').every(part => /^[A-Za-z0-9_-]{1,128}$/.test(part) &&
      part !== '__proto__' && part !== 'constructor' && part !== 'prototype')) return undefined;
    let current: unknown = value;
    for (const part of path.split('.')) {
      if (!current || typeof current !== 'object' || Array.isArray(current)) return undefined;
      current = (current as Record<string, unknown>)[part];
    }
    return current;
  }
  const state = at(mapping.status);
  const externalId = at(mapping.external_id);
  const externalUrl = at(mapping.external_url);
  if (state !== mapping.success_value || typeof externalId !== 'string' || !externalId.trim() ||
      externalId.length > 512 || typeof externalUrl !== 'string' || externalUrl.length > 2048)
    return { status: 'unknown' };
  try {
    const url = new URL(externalUrl);
    if (url.protocol !== 'https:' || url.origin !== expectedOrigin || url.username || url.password)
      return { status: 'unknown' };
    return { status: 'succeeded', external_id: externalId, external_url: url.href };
  } catch { return { status: 'unknown' }; }
}

export function suggestArticleTools(tools: readonly DiscoveredMcpTool[]): ArticleToolSuggestion[] {
  return tools.map(tool => {
    const request = tool.input_schema.properties;
    const direct = request && typeof request === 'object' && !Array.isArray(request)
      ? request as Record<string, unknown> : {};
    const nested = direct['request'];
    const nestedProperties = nested && typeof nested === 'object' && !Array.isArray(nested)
      ? (nested as Record<string, unknown>)['properties'] : undefined;
    const fields = Object.keys(nestedProperties && typeof nestedProperties === 'object' && !Array.isArray(nestedProperties)
      ? nestedProperties : direct);
    const name = tool.name.toLowerCase();
    const operation = /(?:^|[_.-])(?:publish|release)(?:[_.-]|$)/.test(name) ? 'publish'
      : /(?:^|[_.-])(?:create|save|write)(?:[_.-]|$)/.test(name) &&
        /(?:article|post|draft)/.test(name) ? 'create_draft' : 'unknown';
    return { tool_name: tool.name, operation, fields, requires_review: true };
  });
}

export function inspectMcpTools(value: unknown): DiscoveredMcpTool[] {
  if (!Array.isArray(value) || value.length > 100) throw Error('MCP discovery limit exceeded');
  const names = new Set<string>();
  return value.map((item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw Error('Invalid MCP tool');
    const tool = item as Record<string, unknown>;
    if (typeof tool.name !== 'string' || !/^[a-zA-Z0-9_.-]{1,128}$/.test(tool.name) || names.has(tool.name))
      throw Error('Invalid or duplicate MCP tool name');
    names.add(tool.name);
    if (tool.description !== undefined && (typeof tool.description !== 'string' || tool.description.length > 2000))
      throw Error('Invalid MCP tool description');
    const input = tool.inputSchema;
    const output = tool.outputSchema;
    if (!input || typeof input !== 'object' || Array.isArray(input) ||
        (output !== undefined && (!output || typeof output !== 'object' || Array.isArray(output))))
      throw Error('Invalid MCP tool schema');
    for (const schema of [input, output]) if (schema !== undefined) inspectSchema(schema);
    return {
      name: tool.name,
      description: typeof tool.description === 'string' ? tool.description : null,
      input_schema: input as Record<string, unknown>,
      output_schema: output === undefined ? null : output as Record<string, unknown>,
    };
  });
}

function inspectSchema(schema: unknown): void {
  let nodes = 0;
  const visit = (value: unknown, depth: number): void => {
    if (++nodes > 4096 || depth > 32) throw Error('MCP schema limit exceeded');
    if (value === null || typeof value !== 'object') return;
    if (Array.isArray(value)) { for (const child of value) visit(child, depth + 1); return; }
    for (const [key, child] of Object.entries(value)) {
      if (['$id', '$dynamicRef', '$recursiveRef'].includes(key) ||
          (key === '$ref' && (typeof child !== 'string' || !child.startsWith('#/'))))
        throw Error('Remote MCP schema reference denied');
      visit(child, depth + 1);
    }
  };
  visit(schema, 0);
}
