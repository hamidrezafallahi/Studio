const ARTICLE_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ARTICLE_LOCALE_LIMITS = {
  title: 200,
  intro: 1000,
  body: 60000,
  conclusion: 2000,
  excerpt: 160,
  meta_description: 160,
  meta_keywords: 250,
} as const;
const ARTICLE_FIELD_LABEL_FA: Record<keyof typeof ARTICLE_LOCALE_LIMITS, string> = {
  title: 'عنوان',
  intro: 'مقدمه',
  body: 'متن',
  conclusion: 'جمع‌بندی',
  excerpt: 'خلاصه',
  meta_description: 'توضیح متا',
  meta_keywords: 'کلیدواژهٔ متا',
};

function localeIssue(value: unknown, localeName: 'fa' | 'en'): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return `نسخهٔ ${localeName} باید شیء فیلدهای مقاله باشد.`;
  const locale = value as Record<string, unknown>;
  const names = Object.keys(ARTICLE_LOCALE_LIMITS) as (keyof typeof ARTICLE_LOCALE_LIMITS)[];
  if (Object.keys(locale).length !== names.length) return `نسخهٔ ${localeName} فیلد اضافه یا ناقص دارد.`;
  for (const field of names) {
    const text = locale[field];
    if (typeof text !== 'string') return `فیلد ${ARTICLE_FIELD_LABEL_FA[field]} در نسخهٔ ${localeName} باید متن باشد.`;
    if (text.length > ARTICLE_LOCALE_LIMITS[field])
      return `فیلد ${ARTICLE_FIELD_LABEL_FA[field]} در نسخهٔ ${localeName} برابر ${text.length} نویسه است؛ سقف انتشار ${ARTICLE_LOCALE_LIMITS[field]} نویسه است.`;
  }
  if (!String(locale.title).trim() || !String(locale.body).trim()) return `عنوان و متن نسخهٔ ${localeName} نباید خالی باشند.`;
  return null;
}

/** Same publish contract as the server: slug + translations.fa/en and field length limits. */
export function signedArticleJsonIssue(text: string): string | null {
  try {
    const row = JSON.parse(text) as unknown;
    if (!row || typeof row !== 'object' || Array.isArray(row))
      return 'انتشار مقاله روی این اتصال به JSON ساخت‌یافته با slug و translations.fa/en نیاز دارد. متن قالبی کافی نیست.';
    const record = row as Record<string, unknown>;
    if (Object.keys(record).length !== 2 || typeof record.slug !== 'string' || record.slug.length > 200 || !ARTICLE_SLUG.test(record.slug))
      return 'slug مقاله باید فقط حروف کوچک انگلیسی، عدد و خط تیره باشد.';
    const translations = record.translations;
    if (!translations || typeof translations !== 'object' || Array.isArray(translations))
      return 'translations باید دقیقاً fa و en داشته باشد؛ en می‌تواند null باشد.';
    const locales = translations as Record<string, unknown>;
    if (Object.keys(locales).some((key) => key !== 'fa' && key !== 'en') || !Object.hasOwn(locales, 'fa') || !Object.hasOwn(locales, 'en'))
      return 'translations باید دقیقاً fa و en داشته باشد؛ en می‌تواند null باشد.';
    return localeIssue(locales.fa, 'fa') ?? (locales.en == null ? null : localeIssue(locales.en, 'en'));
  } catch {
    return 'انتشار مقاله روی این اتصال به JSON ساخت‌یافته با slug و translations.fa/en نیاز دارد. متن قالبی کافی نیست.';
  }
}

export function signedArticleJsonReady(text: string): boolean {
  return signedArticleJsonIssue(text) === null;
}
