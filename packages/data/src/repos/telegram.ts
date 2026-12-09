import type { Tx } from '../db.ts';

export type TelegramBotStatus = 'needs_token' | 'needs_pair' | 'paired' | 'error';

const BOT_COLUMNS = `workspace_id, token_ciphertext, token_wrapped_key, token_key_version,
            telegram_user_id::text, chat_id::text, poll_offset::text, status, last_error_code,
            selected_brand_id, paired_at, updated_at`;

export interface TelegramBotRow {
  workspace_id: string;
  token_ciphertext: Buffer | null;
  token_wrapped_key: Buffer | null;
  token_key_version: number | null;
  telegram_user_id: string | null;
  chat_id: string | null;
  poll_offset: string;
  status: TelegramBotStatus;
  last_error_code: string | null;
  selected_brand_id: string | null;
  paired_at: Date | null;
  updated_at: Date;
}

export async function listBotsWithToken(tx: Tx): Promise<TelegramBotRow[]> {
  const result = await tx.query<TelegramBotRow>(
    `SELECT ${BOT_COLUMNS} FROM telegram_bots WHERE token_ciphertext IS NOT NULL`,
  );
  return result.rows;
}

export async function getBot(tx: Tx, workspaceId: string): Promise<TelegramBotRow | null> {
  const result = await tx.query<TelegramBotRow>(
    `SELECT ${BOT_COLUMNS} FROM telegram_bots WHERE workspace_id = $1`,
    [workspaceId],
  );
  return result.rows[0] ?? null;
}

export async function upsertToken(
  tx: Tx,
  input: {
    workspace_id: string;
    ciphertext: Buffer;
    wrapped_key: Buffer;
    key_version: number;
    status: TelegramBotStatus;
    last_error_code: string | null;
  },
): Promise<TelegramBotRow> {
  const result = await tx.query<TelegramBotRow>(
    `INSERT INTO telegram_bots (
       workspace_id, token_ciphertext, token_wrapped_key, token_key_version, status, last_error_code,
       telegram_user_id, chat_id, paired_at, poll_offset, selected_brand_id
     ) VALUES ($1, $2, $3, $4, $5, $6, NULL, NULL, NULL, 0, NULL)
     ON CONFLICT (workspace_id) DO UPDATE SET
       token_ciphertext = EXCLUDED.token_ciphertext,
       token_wrapped_key = EXCLUDED.token_wrapped_key,
       token_key_version = EXCLUDED.token_key_version,
       status = EXCLUDED.status,
       last_error_code = EXCLUDED.last_error_code,
       telegram_user_id = NULL,
       chat_id = NULL,
       paired_at = NULL,
       poll_offset = 0,
       selected_brand_id = NULL
     RETURNING ${BOT_COLUMNS}`,
    [
      input.workspace_id,
      input.ciphertext,
      input.wrapped_key,
      input.key_version,
      input.status,
      input.last_error_code,
    ],
  );
  return result.rows[0] as TelegramBotRow;
}

export async function setBotState(
  tx: Tx,
  workspaceId: string,
  patch: {
    status?: TelegramBotStatus;
    last_error_code?: string | null;
    telegram_user_id?: string | null;
    chat_id?: string | null;
    paired_at?: Date | null;
    poll_offset?: number;
    selected_brand_id?: string | null;
  },
): Promise<void> {
  await tx.query(
    `UPDATE telegram_bots SET
       status = COALESCE($2, status),
       last_error_code = CASE WHEN $3::boolean THEN $4 ELSE last_error_code END,
       telegram_user_id = CASE WHEN $5::boolean THEN $6 ELSE telegram_user_id END,
       chat_id = CASE WHEN $7::boolean THEN $8 ELSE chat_id END,
       paired_at = CASE WHEN $9::boolean THEN $10 ELSE paired_at END,
       poll_offset = COALESCE($11, poll_offset),
       selected_brand_id = CASE WHEN $12::boolean THEN $13 ELSE selected_brand_id END
     WHERE workspace_id = $1`,
    [
      workspaceId,
      patch.status ?? null,
      patch.last_error_code !== undefined,
      patch.last_error_code ?? null,
      patch.telegram_user_id !== undefined,
      patch.telegram_user_id ?? null,
      patch.chat_id !== undefined,
      patch.chat_id ?? null,
      patch.paired_at !== undefined,
      patch.paired_at ?? null,
      patch.poll_offset ?? null,
      patch.selected_brand_id !== undefined,
      patch.selected_brand_id ?? null,
    ],
  );
}

export async function insertPairCode(
  tx: Tx,
  input: { workspace_id: string; code_hash: string; expires_at: Date },
): Promise<void> {
  await tx.query(
    `INSERT INTO telegram_pair_codes (workspace_id, code_hash, expires_at) VALUES ($1, $2, $3)`,
    [input.workspace_id, input.code_hash, input.expires_at],
  );
}

export async function consumePairCode(
  tx: Tx,
  codeHash: string,
  now: Date,
): Promise<{ workspace_id: string } | 'expired' | 'missing'> {
  const found = await tx.query<{ id: string; workspace_id: string; expires_at: Date; consumed_at: Date | null }>(
    `SELECT id, workspace_id, expires_at, consumed_at FROM telegram_pair_codes WHERE code_hash = $1`,
    [codeHash],
  );
  const row = found.rows[0];
  if (!row || row.consumed_at) return 'missing';
  if (row.expires_at <= now) return 'expired';
  const updated = await tx.query(
    `UPDATE telegram_pair_codes SET consumed_at = $2 WHERE id = $1 AND consumed_at IS NULL`,
    [row.id, now],
  );
  if (!updated.rowCount) return 'missing';
  return { workspace_id: row.workspace_id };
}

export async function tryMarkUpdate(tx: Tx, workspaceId: string, updateId: number): Promise<boolean> {
  const result = await tx.query(
    `INSERT INTO telegram_seen_updates (workspace_id, update_id) VALUES ($1, $2)
     ON CONFLICT DO NOTHING`,
    [workspaceId, updateId],
  );
  return (result.rowCount ?? 0) > 0;
}
