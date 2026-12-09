-- 0006_zernio_account_map — یک حساب Zernio فقط به یک برند فعال در همان فضای کاری نگاشته می‌شود.
-- قطع نگاشت استودیو حساب را در Zernio حذف نمی‌کند.

CREATE UNIQUE INDEX connections_workspace_account_key
  ON connections (workspace_id, provider, external_account_id)
  WHERE status <> 'revoked' AND external_account_id IS NOT NULL;
