import { iso, type Tx } from '../db.ts';

export type ZernioMediaStatus = 'uploading' | 'uploaded' | 'failed' | 'expired';
export type ZernioMediaRole = 'media' | 'cover';
export type ZernioMediaType = 'image' | 'video' | 'gif';

export interface ZernioMediaRow {
  id: string;
  workspace_id: string;
  brand_id: string;
  connection_id: string;
  asset_id: string;
  asset_version: number;
  checksum: string;
  storage_key: string;
  public_url: string;
  media_type: ZernioMediaType;
  role: ZernioMediaRole;
  status: ZernioMediaStatus;
  uploaded_at: Date | null;
  expires_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

const COLUMNS =
  'id, workspace_id, brand_id, connection_id, asset_id, asset_version, checksum, storage_key, public_url, media_type, role, status, uploaded_at, expires_at, created_at, updated_at';

export async function findLive(
  tx: Tx,
  connectionId: string,
  checksum: string,
  role: ZernioMediaRole,
): Promise<ZernioMediaRow | null> {
  const result = await tx.query<ZernioMediaRow>(
    `SELECT ${COLUMNS} FROM zernio_media_uploads
      WHERE connection_id = $1 AND checksum = $2 AND role = $3
        AND status IN ('uploading', 'uploaded')
      ORDER BY created_at DESC LIMIT 1`,
    [connectionId, checksum, role],
  );
  return result.rows[0] ?? null;
}

export async function insertUploading(
  tx: Tx,
  input: {
    workspace_id: string;
    brand_id: string;
    connection_id: string;
    asset_id: string;
    asset_version: number;
    checksum: string;
    role: ZernioMediaRole;
    media_type: ZernioMediaType;
  },
): Promise<ZernioMediaRow> {
  const result = await tx.query<ZernioMediaRow>(
    `INSERT INTO zernio_media_uploads (
       workspace_id, brand_id, connection_id, asset_id, asset_version, checksum,
       storage_key, public_url, media_type, role, status
     ) VALUES ($1, $2, $3, $4, $5, $6, 'pending', 'https://pending.invalid/pending', $7, $8, 'uploading')
     RETURNING ${COLUMNS}`,
    [
      input.workspace_id,
      input.brand_id,
      input.connection_id,
      input.asset_id,
      input.asset_version,
      input.checksum,
      input.media_type,
      input.role,
    ],
  );
  return result.rows[0] as ZernioMediaRow;
}

export async function completeUpload(
  tx: Tx,
  id: string,
  input: { storage_key: string; public_url: string; uploaded_at: Date; expires_at: Date },
): Promise<ZernioMediaRow | null> {
  const result = await tx.query<ZernioMediaRow>(
    `UPDATE zernio_media_uploads
        SET status = 'uploaded', storage_key = $2, public_url = $3, uploaded_at = $4, expires_at = $5
      WHERE id = $1 AND status = 'uploading'
      RETURNING ${COLUMNS}`,
    [id, input.storage_key, input.public_url, input.uploaded_at, input.expires_at],
  );
  return result.rows[0] ?? null;
}

export async function failUpload(tx: Tx, id: string): Promise<void> {
  await tx.query(
    `UPDATE zernio_media_uploads SET status = 'failed' WHERE id = $1 AND status = 'uploading'`,
    [id],
  );
}

export async function expireUpload(tx: Tx, id: string): Promise<void> {
  await tx.query(`UPDATE zernio_media_uploads SET status = 'expired' WHERE id = $1`, [id]);
}

export function viewExpiresAt(row: ZernioMediaRow): string | null {
  return iso(row.expires_at);
}
