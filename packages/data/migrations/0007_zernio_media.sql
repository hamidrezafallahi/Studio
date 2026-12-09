-- 0007_zernio_media — ارجاع موقت رسانهٔ آپلودشده به زرنیو (M5.3)
-- نشانی امضاشدهٔ PUT ذخیره نمی‌شود. فایل موقت طبق سند رسمی حدود هفت روز معتبر است.
-- آپلود همزمان روی همان checksum با وضعیت uploading/uploaded قفل می‌شود.

CREATE TABLE zernio_media_uploads (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  workspace_id uuid NOT NULL,
  brand_id uuid NOT NULL,
  connection_id uuid NOT NULL,
  asset_id uuid NOT NULL,
  asset_version integer NOT NULL CHECK (asset_version > 0),
  checksum text NOT NULL CHECK (checksum ~ '^[0-9a-f]{64}$'),
  storage_key text NOT NULL CHECK (length(storage_key) BETWEEN 1 AND 512),
  public_url text NOT NULL CHECK (length(public_url) BETWEEN 8 AND 2048),
  media_type text NOT NULL CHECK (media_type IN ('image', 'video', 'gif')),
  role text NOT NULL CHECK (role IN ('media', 'cover')),
  status text NOT NULL CHECK (status IN ('uploading', 'uploaded', 'failed', 'expired')),
  uploaded_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, brand_id, id),
  CONSTRAINT zernio_media_brand_fkey FOREIGN KEY (workspace_id, brand_id) REFERENCES brands (workspace_id, id),
  CONSTRAINT zernio_media_connection_fkey FOREIGN KEY (workspace_id, brand_id, connection_id)
    REFERENCES connections (workspace_id, brand_id, id),
  CONSTRAINT zernio_media_asset_fkey FOREIGN KEY (workspace_id, brand_id, asset_id)
    REFERENCES assets (workspace_id, brand_id, id)
);
CREATE UNIQUE INDEX zernio_media_inflight_key
  ON zernio_media_uploads (connection_id, checksum, role)
  WHERE status IN ('uploading', 'uploaded');
CREATE INDEX zernio_media_brand_idx ON zernio_media_uploads (brand_id, created_at DESC);
CREATE TRIGGER zernio_media_touch BEFORE UPDATE ON zernio_media_uploads
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

ALTER TABLE zernio_media_uploads ENABLE ROW LEVEL SECURITY;
CREATE POLICY zernio_media_isolation ON zernio_media_uploads
  USING (workspace_id = app.current_workspace_id()
         AND (app.current_brand_id() IS NULL OR brand_id = app.current_brand_id()))
  WITH CHECK (workspace_id = app.current_workspace_id()
              AND (app.current_brand_id() IS NULL OR brand_id = app.current_brand_id()));

GRANT SELECT, INSERT, UPDATE ON zernio_media_uploads TO studio_app;
