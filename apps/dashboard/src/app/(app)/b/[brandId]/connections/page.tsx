'use client';

import type { ConnectionView, DiscoveredAccount, ProviderCatalogEntry } from '@studio/contracts';
import { useState, type FormEvent } from 'react';
import {
  Badge,
  Banner,
  Button,
  CapabilityBadge,
  Dialog,
  EmptyState,
  ErrorNote,
  Field,
  PageHeader,
  QueryView,
  SampleBadge,
} from '@/components/ui.tsx';
import { api } from '@/lib/api.ts';
import { useBrand } from '@/lib/brand.ts';
import { formatDateTime } from '@/lib/format.ts';
import { useMutation, useQuery } from '@/lib/hooks.ts';

const PLATFORM_FA: Record<string, string> = {
  instagram: 'اینستاگرام',
  linkedin: 'لینکدین',
};

const AUTH_FA: Record<string, string> = {
  none: 'بدون ورود',
  oauth2: 'ورود با حساب (OAuth)',
  bot_token: 'نشانهٔ ربات',
  application_password: 'رمز برنامه',
  api_key: 'کلید API',
  browser_session: 'نشست مرورگر',
  manual: 'دستی',
};

const SCENARIOS = [
  ['happy', 'سالم'],
  ['auth_expired', 'دسترسی منقضی‌شده'],
  ['quota_exhausted', 'سهمیهٔ تمام‌شده'],
  ['rate_limited', 'محدودیت نرخ'],
  ['unknown_outcome', 'نتیجهٔ نامعلوم'],
  ['provider_down', 'سرویس در دسترس نیست'],
] as const;

function ZernioAccountPicker({
  connection,
  onChanged,
}: {
  connection: ConnectionView;
  onChanged: () => void;
}) {
  const { params } = useBrand();
  const path = { ...params, connection_id: connection.id };
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(connection.external_account_id);
  const accounts = useQuery(open ? `zernio-accounts:${connection.id}` : null, () =>
    api('listConnectionAccounts', { params: path }),
  );
  const map = useMutation(async () => {
    if (!selected) return;
    await api('mapConnectionAccount', { params: path, body: { account_id: selected } });
    onChanged();
    setOpen(false);
  });

  return (
    <>
      <Banner tone="info">
        کشف حساب انتشار را «آزموده روی حساب» نمی‌کند. باید حساب اینستاگرام را خودتان انتخاب و ذخیره کنید؛ اولین
        حساب فهرست خودکار انتخاب نمی‌شود.
      </Banner>
      <Button
        small
        onClick={() => {
          map.reset();
          setSelected(connection.external_account_id);
          setOpen(true);
        }}
      >
        {connection.external_account_id ? 'تغییر حساب نگاشته‌شده' : 'انتخاب حساب اینستاگرام'}
      </Button>
      <Dialog
        open={open}
        title="انتخاب حساب زرنیو"
        onClose={() => setOpen(false)}
        footer={
          <>
            <Button onClick={() => setOpen(false)}>انصراف</Button>
            <Button
              variant="primary"
              pending={map.pending}
              disabledReason={selected ? undefined : 'ابتدا یک حساب را از فهرست انتخاب کنید.'}
              onClick={() => void map.run()}
            >
              ذخیرهٔ نگاشت
            </Button>
          </>
        }
      >
        <div className="stack">
          <p className="small muted">
            اینستاگرام اولویت انتشار است. حساب لینکدین هم دیده می‌شود ولی در این برش منتشر نمی‌شود. اتصال تازه‌ای در
            اینستاگرام ساخته نمی‌شود.
          </p>
          <QueryView query={accounts}>
            {(data) =>
              data.items.length === 0 ? (
                <EmptyState title="حسابی روی این کلید نیست">
                  کلید معتبر است ولی فهرستی خالی برگشته؛ این با پاسخ ناقص فرق دارد.
                </EmptyState>
              ) : (
                <ul className="stack">
                  {data.items.map((account: DiscoveredAccount) => {
                    const checked = selected === account.id;
                    const label = account.username ?? account.display_name ?? account.id;
                    return (
                      <li key={account.id}>
                        <label className="row" style={{ cursor: 'pointer', alignItems: 'flex-start', gap: 8 }}>
                          <input
                            type="radio"
                            name={`zernio-account-${connection.id}`}
                            checked={checked}
                            onChange={() => setSelected(account.id)}
                          />
                          <span className="stack stack--tight">
                            <strong>
                              {PLATFORM_FA[account.platform] ?? account.platform} — {label}
                            </strong>
                            <span className="small muted">
                              پروفایل: {account.profile_name ?? account.profile_id} —{' '}
                              {account.is_active ? 'فعال' : 'غیرفعال'}
                              {account.needs_reconnection ? ' — نیاز به اتصال دوباره در زرنیو' : ''}
                            </span>
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )
            }
          </QueryView>
          <ErrorNote error={map.error} />
        </div>
      </Dialog>
    </>
  );
}

function ConnectionCard({
  connection,
  timezone,
  onChanged,
}: {
  connection: ConnectionView;
  timezone: string;
  onChanged: () => void;
}) {
  const { params, calendar } = useBrand();
  const path = { ...params, connection_id: connection.id };
  const test = useMutation(async () => {
    await api('testConnection', { params: path });
    onChanged();
  });
  const revoke = useMutation(async () => {
    await api('revokeConnection', { params: path });
    onChanged();
  });
  const [confirm, setConfirm] = useState(false);
  const revoked = connection.status === 'revoked';

  return (
    <article className="card stack">
      <div className="card__title">
        <h2>{connection.label}</h2>
        <div className="row">
          {connection.is_sample ? <SampleBadge /> : null}
          {revoked ? (
            <Badge>قطع‌شده</Badge>
          ) : connection.status === 'active' ? (
            // اتصال نمونه هرگز علامت سبز «متصل» نمی‌گیرد.
            connection.is_sample ? <Badge tone="sample">فعال در محیط نمونه</Badge> : <Badge tone="ok">آزموده روی حساب</Badge>
          ) : connection.status === 'needs_access' ? (
            <Badge tone="warn">نیاز به دسترسی</Badge>
          ) : (
            <Badge tone="danger">خطا</Badge>
          )}
        </div>
      </div>
      <dl className="kv small">
        <dt>سرویس</dt>
        <dd>{connection.title_fa}</dd>
        <dt>روش ورود</dt>
        <dd>{AUTH_FA[connection.auth_kind] ?? connection.auth_kind}</dd>
        <dt>راز ذخیره‌شده</dt>
        <dd>{connection.has_secret ? 'دارد (رمزگذاری‌شده؛ مقدار آن نمایش داده نمی‌شود)' : 'ندارد'}</dd>
        {connection.external_account_id ? (
          <>
            <dt>حساب نگاشته‌شده</dt>
            <dd className="ltr">{connection.external_account_id}</dd>
          </>
        ) : null}
        {connection.mapped_profile_id ? (
          <>
            <dt>پروفایل زرنیو</dt>
            <dd className="ltr">{connection.mapped_profile_id}</dd>
          </>
        ) : null}
        {connection.health?.account_label ? (
          <>
            <dt>برچسب آزمون</dt>
            <dd>{connection.health.account_label}</dd>
          </>
        ) : null}
        <dt>آخرین آزمون</dt>
        <dd>
          {connection.health
            ? `${formatDateTime(connection.health.checked_at, calendar, timezone)} — ${connection.health.ok ? 'موفق' : `ناموفق (${connection.health.error_code ?? connection.health.status})`}`
            : 'انجام نشده'}
        </dd>
      </dl>
      {!revoked ? (
        <>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>قابلیت</th>
                  <th>وضعیت</th>
                  <th>دلیل</th>
                </tr>
              </thead>
              <tbody>
                {connection.capabilities.map((capability) => (
                  <tr key={capability.action}>
                    <td className="ltr">{capability.action}</td>
                    <td>
                      <CapabilityBadge status={capability.status} sample={connection.is_sample} />
                    </td>
                    <td className="ltr small">{capability.reason_code}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ErrorNote error={test.error ?? revoke.error} />
          {connection.provider === 'zernio' ? (
            <ZernioAccountPicker connection={connection} onChanged={onChanged} />
          ) : null}
          <div className="row">
            <Button small pending={test.pending} onClick={() => void test.run()}>
              آزمون دوباره
            </Button>
            <Button small variant="ghost" onClick={() => setConfirm(true)}>
              قطع اتصال
            </Button>
          </div>
        </>
      ) : null}
      <Dialog
        open={confirm}
        title="قطع اتصال"
        onClose={() => setConfirm(false)}
        footer={
          <>
            <Button onClick={() => setConfirm(false)}>انصراف</Button>
            <Button
              variant="danger"
              pending={revoke.pending}
              onClick={() => void revoke.run().then(() => setConfirm(false))}
            >
              قطع و حذف راز
            </Button>
          </>
        }
      >
        <p>
          اتصال «{connection.label}» قطع و راز ذخیره‌شدهٔ آن نابود می‌شود. فقط همین اتصال متوقف می‌شود؛ برندها و
          اتصال‌های دیگر ادامه می‌دهند. این کار برگشت‌پذیر نیست و برای استفادهٔ دوباره باید اتصال تازه بسازید.
        </p>
      </Dialog>
    </article>
  );
}

const isInternal = (entry: ProviderCatalogEntry): boolean =>
  !entry.manifest.is_sample && entry.register.length > 0 && entry.register.every((row) => row.route === 'internal');

function ProviderRow({ entry, onAdd }: { entry: ProviderCatalogEntry; onAdd: () => void }) {
  const { manifest } = entry;
  const internal = isInternal(entry);
  return (
    <details className="card card--flat">
      <summary className="row row--between" style={{ cursor: 'pointer' }}>
        <span className="row">
          <strong>{manifest.title_fa}</strong>
          {manifest.is_sample ? <SampleBadge /> : null}
          {internal ? null : <span className="small muted">{AUTH_FA[manifest.auth_kind] ?? manifest.auth_kind}</span>}
        </span>
        {entry.connectable ? (
          <Badge tone="accent">قابل افزودن</Badge>
        ) : internal ? (
          <Badge>بدون نیاز به اتصال</Badge>
        ) : (
          <Badge>در این نسخه قابل اتصال نیست</Badge>
        )}
      </summary>
      <div className="stack" style={{ marginBlockStart: 12 }}>
        {entry.connectable ? (
          <div>
            <Button variant="primary" onClick={onAdd}>
              افزودن اتصال
            </Button>
          </div>
        ) : (
          <Banner tone={internal ? 'info' : 'warn'}>{entry.blocked_reason_fa}</Banner>
        )}
        {entry.register.length > 0 ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>قابلیت</th>
                  <th>مسیر</th>
                  <th>وضعیت</th>
                  <th>جایگزین</th>
                  <th>عدم قطعیت</th>
                </tr>
              </thead>
              <tbody>
                {entry.register.map((row) => (
                  <tr key={`${row.route}:${row.action}`}>
                    <td>{row.title_fa}</td>
                    <td className="ltr small">{row.route}</td>
                    <td>
                      <CapabilityBadge status={row.status} sample={manifest.is_sample} internal={row.route === 'internal'} />
                    </td>
                    <td className="small">{row.fallback_fa}</td>
                    <td className="small muted">{row.uncertainty_fa}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    </details>
  );
}

export default function ConnectionsPage() {
  const { params, brandId, summary, sampleDataEnabled } = useBrand();
  const connections = useQuery(`connections:${brandId}`, () => api('listConnections', { params }));
  const providers = useQuery('providers', () => api('listProviders'));
  const [adding, setAdding] = useState<ProviderCatalogEntry | null>(null);
  const emptyForm = {
    label: '',
    scenario: 'happy',
    secret: '',
    base_url: '',
    protocol: 'studio-article-v1',
    client_id: '',
    inspect_path: '',
    draft_path: '',
    publish_path: '',
    status_path: '',
  };
  const [form, setForm] = useState(emptyForm);
  const addingCms = adding?.manifest.provider_id === 'cms';
  const addingMcp = addingCms && form.protocol === 'content-article-mcp-v1';
  const addingSignedContent = addingMcp || (addingCms && form.protocol === 'content-article-v2');
  const addingZernio = adding?.manifest.provider_id === 'zernio';

  const create = useMutation(async () => {
    if (!adding || ((addingCms || addingZernio) && !form.secret.trim()) ||
      (addingSignedContent && !form.client_id.trim())) return;
    const config: Record<string, string> = {};
    if (addingCms) {
      config.base_url = form.base_url.trim();
      config.protocol = form.protocol;
      if (addingSignedContent) {
        config.client_id = form.client_id.trim();
      } else {
        const paths = {
          inspect_path: form.inspect_path,
          draft_path: form.draft_path,
          publish_path: form.publish_path,
          status_path: form.status_path,
        } as const;
        for (const [key, value] of Object.entries(paths)) {
          const trimmed = value.trim();
          if (trimmed) config[key] = trimmed;
        }
      }
    } else if (addingZernio) {
      config.credential_source = 'vault';
    }
    else if (adding.manifest.is_sample) {
      config.scenario = form.scenario;
      config.channel = 'instagram';
    }
    await api('createConnection', {
      params,
      body: {
        provider: adding.manifest.provider_id,
        ...(form.label.trim() ? { label: form.label.trim() } : {}),
        ...(Object.keys(config).length > 0 ? { config } : {}),
        ...(form.secret.trim() ? { secret: form.secret.trim() } : {}),
      },
    });
    // راز پس از ارسال از حافظهٔ صفحه پاک می‌شود و دیگر قابل دیدن نیست.
    setForm(emptyForm);
    setAdding(null);
    connections.reload();
  });

  const closeDialog = (): void => {
    if (create.pending) return;
    setForm(emptyForm);
    create.reset();
    setAdding(null);
  };
  const requiresKey = addingCms || addingZernio;
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    void create.run();
  };
  const timezone = summary?.timezone ?? 'Asia/Tehran';

  return (
    <>
      <PageHeader
        title="اتصال‌ها"
        description="قابلیت هر حساب جدا و فقط پس از آزمون واقعی «آزموده» می‌شود. وجود یک اتصال به معنی امکان همهٔ عملیات آن سرویس نیست."
      />
      <section className="stack">
        <h2>اتصال‌های این برند</h2>
        <QueryView query={connections}>
          {(data) =>
            data.items.length === 0 ? (
              <div className="card">
                <EmptyState title="هیچ حسابی متصل نیست">
                  بدون اتصال هم برنامه و پیش‌نویس ساخته می‌شود و خروجی برای انتشار دستی آماده می‌ماند.
                </EmptyState>
              </div>
            ) : (
              <div className="grid grid--2">
                {data.items.map((connection) => (
                  <ConnectionCard key={connection.id} connection={connection} timezone={timezone} onChanged={connections.reload} />
                ))}
              </div>
            )
          }
        </QueryView>
      </section>

      <section className="stack">
        <h2>سرویس‌ها و وضعیت واقعی هر قابلیت</h2>
        <p className="muted">
          هیچ سرویس بیرونی هنوز روی حساب شما آزموده نشده است؛ پس هیچ‌کدام علامت «آزموده روی حساب» ندارند. برای هر
          قابلیت، مسیر جایگزین دستی و آنچه هنوز نامعلوم است نوشته شده است.
        </p>
        <QueryView query={providers}>
          {(data) => {
            const shown = data.items.filter((entry) => !entry.manifest.is_sample || sampleDataEnabled);
            const row = (entry: ProviderCatalogEntry) => (
              <ProviderRow
                key={entry.manifest.provider_id}
                entry={entry}
                onAdd={() => {
                  create.reset();
                  setForm(emptyForm);
                  setAdding(entry);
                }}
              />
            );
            return (
              <div className="stack">
                <div className="stack stack--tight">{shown.filter((entry) => !isInternal(entry)).map(row)}</div>
                <h3>قابلیت‌های داخلی استودیو</h3>
                <p className="muted small">این بخش‌ها حساب بیرونی نمی‌خواهند؛ وضعیت ساخت و آزمون هر کدام نوشته شده است.</p>
                <div className="stack stack--tight">{shown.filter(isInternal).map(row)}</div>
              </div>
            );
          }}
        </QueryView>
      </section>

      <Dialog
        open={adding !== null}
        title={`افزودن ${adding?.manifest.title_fa ?? 'اتصال'}`}
        onClose={closeDialog}
        footer={
          <>
            <Button disabled={create.pending} onClick={closeDialog}>انصراف</Button>
            <Button variant="primary" pending={create.pending} disabled={(requiresKey && !form.secret.trim()) || (addingCms && !form.base_url.trim()) || (addingSignedContent && !form.client_id.trim())} onClick={() => void create.run()}>
              افزودن و آزمون
            </Button>
          </>
        }
      >
        <form className="stack" onSubmit={submit}>
          {adding?.manifest.is_sample ? (
            <Banner tone="sample">
              این اتصال ساختگی است و به هیچ سرویس بیرونی وصل نمی‌شود. برای دیدن رفتار استودیو در خطاها می‌توانید
              سناریوی دیگری انتخاب کنید.
            </Banner>
          ) : null}
          <Field label="نام نمایشی" optional>
            {(props) => (
              <input {...props} className="input" value={form.label} maxLength={120}
                onChange={(event) => setForm((previous) => ({ ...previous, label: event.target.value }))} />
            )}
          </Field>
          {adding?.manifest.is_sample ? (
            <Field label="سناریو">
              {(props) => (
                <select {...props} className="select" value={form.scenario}
                  onChange={(event) => setForm((previous) => ({ ...previous, scenario: event.target.value }))}>
                  {SCENARIOS.map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              )}
            </Field>
          ) : null}
          {addingCms ? (
            <>
              <Field label="نسخهٔ قرارداد سایت">
                {(props) => (
                  <select {...props} className="select" value={form.protocol}
                    onChange={(event) => setForm((previous) => ({ ...previous, protocol: event.target.value, secret: '' }))}>
                    <option value="studio-article-v1">قرارداد قدیمی v1</option>
                    <option value="content-article-v2">Content API v2 — OAuth سرویس (مسیر موقت)</option>
                    <option value="content-article-mcp-v1">MCP مقاله — OAuth سرویس (آزمایشی)</option>
                  </select>
                )}
              </Field>
              <Field
                label="نشانی پایهٔ HTTPS API"
                hint={addingMcp ? "فقط مبدأ HTTPS مجاز MCP؛ مسیر /mcp/service به‌صورت ثابت توسط سرور انتخاب می‌شود." : addingSignedContent ? "مبدأ HTTPS آزمایشی که اپراتور سرور مجاز کرده است." : "فقط HTTPS عمومی. اگر API همان studio-article-v1 است مسیرها را خالی بگذارید."}
              >
                {(props) => (
                  <input
                    {...props}
                    className="input input--ltr"
                    type="url"
                    dir="ltr"
                    placeholder="https://www.example.com"
                    value={form.base_url}
                    onChange={(event) => setForm((previous) => ({ ...previous, base_url: event.target.value }))}
                  />
                )}
              </Field>
              {addingSignedContent ? (
                <>
                  <Banner tone="info">
                    {addingMcp ? 'شناسه و راز سرویس اختصاصی MCP همین برند را وارد کنید؛ از کلید REST استفاده نکنید.' : 'شناسه و راز سرویس صادرشده برای همین برند را وارد کنید؛ رمز حساب مدیر سایت لازم نیست.'}
                    انتشار فقط پس از تنظیم کلید امضا توسط اپراتور و تأیید انسانی همان نسخه مجاز است؛ آزمون سلامت گواه انتشار نیست.
                  </Banner>
                  <Field label="Client ID">
                    {(props) => (
                      <input {...props} className="input input--ltr" dir="ltr" required
                        maxLength={64} value={form.client_id}
                        onChange={(event) => setForm((previous) => ({ ...previous, client_id: event.target.value }))} />
                    )}
                  </Field>
                </>
              ) : (
              <>
              <Field label="مسیر سلامت" optional hint="پیش‌فرض /studio/v1/health">
                {(props) => (
                  <input
                    {...props}
                    className="input input--ltr"
                    dir="ltr"
                    placeholder="/studio/v1/health"
                    value={form.inspect_path}
                    onChange={(event) => setForm((previous) => ({ ...previous, inspect_path: event.target.value }))}
                  />
                )}
              </Field>
              <Field label="مسیر پیش‌نویس" optional hint="پیش‌فرض /studio/v1/articles">
                {(props) => (
                  <input
                    {...props}
                    className="input input--ltr"
                    dir="ltr"
                    placeholder="/studio/v1/articles"
                    value={form.draft_path}
                    onChange={(event) => setForm((previous) => ({ ...previous, draft_path: event.target.value }))}
                  />
                )}
              </Field>
              <Field label="مسیر انتشار" optional hint="جانشین {id}؛ پیش‌فرض /studio/v1/articles/{id}/publish">
                {(props) => (
                  <input
                    {...props}
                    className="input input--ltr"
                    dir="ltr"
                    placeholder="/studio/v1/articles/{id}/publish"
                    value={form.publish_path}
                    onChange={(event) => setForm((previous) => ({ ...previous, publish_path: event.target.value }))}
                  />
                )}
              </Field>
              <Field label="مسیر وضعیت عملیات" optional hint="جانشین {key}؛ پیش‌فرض /studio/v1/operations/{key}">
                {(props) => (
                  <input
                    {...props}
                    className="input input--ltr"
                    dir="ltr"
                    placeholder="/studio/v1/operations/{key}"
                    value={form.status_path}
                    onChange={(event) => setForm((previous) => ({ ...previous, status_path: event.target.value }))}
                  />
                )}
              </Field>
              </>
              )}
            </>
          ) : null}
          {addingZernio ? (
            <Banner tone="info">
              کلید API زرنیو را مستقیماً وارد کنید. پس از افزودن، حساب مورد نظر را از کارت همین اتصال انتخاب کنید.
              هیچ حسابی خودکار انتخاب و هیچ محتوایی منتشر نمی‌شود.
            </Banner>
          ) : null}
          {adding?.manifest.is_sample ? null : (
            <Field
              label={addingSignedContent ? 'Client Secret' : addingCms ? 'کلید API سایت' : addingZernio ? 'کلید API زرنیو' : 'راز اتصال'}
              required={requiresKey}
              optional={!requiresKey}
              hint="کلید در انبار امن سرور رمزگذاری می‌شود و پس از ذخیره نمایش داده نمی‌شود؛ نیازی به فایل یا مسیر env نیست."
            >
              {(props) => (
                <input {...props} className="input input--ltr" type="password" autoComplete="off"
                  required={requiresKey} maxLength={4000} value={form.secret}
                  onChange={(event) => setForm((previous) => ({ ...previous, secret: event.target.value }))} />
              )}
            </Field>
          )}
          <ErrorNote error={create.error} />
        </form>
      </Dialog>
    </>
  );
}
