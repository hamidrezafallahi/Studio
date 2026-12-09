-- 0004_telegram — جفت‌سازی ربات کنترل مالک (M4.2)
-- جدول‌های هویت فضای کاری‌اند نه برند؛ RLS برند ندارند (مثل sessions).
-- دسترسی در سرویس با authorize workspace اعمال می‌شود. راز ربات envelope است؛ user_id تلگرام در متن است نه username.

CREATE TABLE telegram_bots (
  workspace_id uuid PRIMARY KEY REFERENCES workspaces (id),
  token_ciphertext bytea,
  token_wrapped_key bytea,
  token_key_version integer,
  telegram_user_id bigint,
  chat_id bigint,
  poll_offset bigint NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'needs_token'
    CHECK (status IN ('needs_token', 'needs_pair', 'paired', 'error')),
  last_error_code text,
  paired_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (token_ciphertext IS NULL) = (token_wrapped_key IS NULL)
    AND (token_ciphertext IS NULL OR token_key_version IS NOT NULL)
  )
);
CREATE TRIGGER telegram_bots_touch BEFORE UPDATE ON telegram_bots
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

CREATE TABLE telegram_pair_codes (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  workspace_id uuid NOT NULL REFERENCES workspaces (id),
  code_hash text NOT NULL UNIQUE CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX telegram_pair_codes_ws_idx ON telegram_pair_codes (workspace_id, expires_at DESC);

-- dedupe رویداد (T13): update_id ربات برای هر فضای کاری یک‌بار مصرف می‌شود.
CREATE TABLE telegram_seen_updates (
  workspace_id uuid NOT NULL REFERENCES workspaces (id),
  update_id bigint NOT NULL,
  seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, update_id)
);

GRANT SELECT, INSERT, UPDATE ON telegram_bots, telegram_pair_codes, telegram_seen_updates TO studio_app;
GRANT DELETE ON telegram_pair_codes TO studio_app;
