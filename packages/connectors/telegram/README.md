# Telegram کنترل مالک
اتصال با Bot API؛ token محرمانه در vault فضای کاری، owner user_id و chat_id pairشده. polling در worker (local). webhook در M8.

pair: مالک در داشبورد کد یک‌بارمصرف ۱۰ دقیقه‌ای می‌سازد؛ همان فرد در chat خصوصی bot آن را وارد می‌کند. username معیار هویت نیست.

M4.2 mock: ذخیره توکن، pair، رد ناشناس، کد/callback منقضی، dedupe update_id.
M4.3 mock: `/brands` `/brand` زمینهٔ الزامی، `/status`، `/stop` بدون LLM همان `updatePolicy.paused` داشبورد، `/pending` و دکمهٔ تأیید با TTL که `decideApproval` سرور را صدا می‌زند. ربات زنده نیست.

پذیرش زنده روی ربات مالک انجام نشده (`needs_access` / NO_BOT_TOKEN).

منبع S06.
