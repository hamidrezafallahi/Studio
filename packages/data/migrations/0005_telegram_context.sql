-- 0005_telegram_context — زمینهٔ برند برای فرمان‌های مالک در تلگرام (M4.3)
-- انتخاب برند روی ربات فضای کاری است؛ FK مرکب مانع ارجاع به برند فضای دیگر می‌شود.

ALTER TABLE telegram_bots
  ADD COLUMN selected_brand_id uuid;
ALTER TABLE telegram_bots
  ADD CONSTRAINT telegram_bots_selected_brand_fkey
  FOREIGN KEY (workspace_id, selected_brand_id) REFERENCES brands (workspace_id, id);
