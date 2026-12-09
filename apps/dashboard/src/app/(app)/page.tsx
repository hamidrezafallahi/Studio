'use client';

import { AUTHORITY_MODE_LABEL_FA, type BrandOverview } from '@studio/contracts';
import Link from 'next/link';
import { Badge, Banner, Button, EmptyState, ErrorNote, Field, PageHeader, QueryView, SampleBadge } from '@/components/ui.tsx';
import { api } from '@/lib/api.ts';
import { faNumber, formatDateTime } from '@/lib/format.ts';
import { useMutation, useQuery } from '@/lib/hooks.ts';
import { useState } from 'react';
import { useReadySession, useSession } from '@/lib/session.tsx';

function BrandCard({ item, calendar }: { item: BrandOverview; calendar: 'persian' | 'gregory' }) {
  const { brand, counts } = item;
  return (
    <article className="card stack">
      <div className="card__title">
        <h2>
          <Link href={`/b/${brand.id}`}>{brand.name}</Link>
        </h2>
        <div className="row">
          {brand.is_sample ? <SampleBadge /> : null}
          {item.paused ? <Badge tone="warn">متوقف</Badge> : null}
          <Badge>{AUTHORITY_MODE_LABEL_FA[item.authority_mode]}</Badge>
        </div>
      </div>
      {!brand.readiness.draft_ready ? (
        <Banner tone="warn">
          برای ساخت برنامه و پیش‌نویس هنوز لازم است: {brand.readiness.missing_for_draft.join('، ')}.{' '}
          <Link href={`/b/${brand.id}/profile`}>تکمیل اطلاعات</Link>
        </Banner>
      ) : null}
      <div className="grid grid--tiles">
        <div className="tile">
          <div className="tile__value">{faNumber(counts.entries_this_week)}</div>
          <div className="tile__label">آیتم این هفته</div>
        </div>
        <div className="tile">
          <div className="tile__value">{faNumber(counts.drafts_ready_for_review)}</div>
          <div className="tile__label">آمادهٔ بازبینی</div>
        </div>
        <div className="tile">
          <div className="tile__value">{faNumber(counts.drafts_needing_revision)}</div>
          <div className="tile__label">نیاز به اصلاح</div>
        </div>
        <div className="tile">
          <div className="tile__value">{faNumber(counts.connections_needing_attention)}</div>
          <div className="tile__label">اتصال نیازمند رسیدگی</div>
        </div>
      </div>
      <p className="small muted">
        {item.next_entry
          ? `کار بعدی: ${item.next_entry.topic_fa} — ${formatDateTime(item.next_entry.scheduled_at_utc, calendar, brand.timezone)}`
          : 'کار زمان‌بندی‌شده‌ای در پیش نیست.'}
      </p>
    </article>
  );
}

function TelegramCard({ workspaceId }: { workspaceId: string }) {
  const params = { workspace_id: workspaceId };
  const status = useQuery(`telegram:${workspaceId}`, () => api('telegramStatus', { params }));
  const [token, setToken] = useState('');
  const [pairCode, setPairCode] = useState<string | null>(null);
  const save = useMutation(async () => {
    await api('saveTelegramToken', { params, body: { token } });
    setToken('');
    status.reload();
  });
  const pair = useMutation(async () => {
    const result = await api('createTelegramPairCode', { params });
    setPairCode(result.code);
    status.reload();
  });
  return (
    <div className="card stack">
      <h2>تلگرام مالک</h2>
      <p className="small muted">
        ربات فقط پس از کد یک‌بارمصرف در گفتگوی خصوصی جفت می‌شود. Username معیار هویت نیست. توکن ذخیره می‌شود و نمایش
        داده نمی‌شود.
      </p>
      <QueryView query={status}>
        {(data) => (
          <p className="small">
            وضعیت:{' '}
            {data.paired ? 'جفت‌شده' : data.has_token ? 'نیاز به کد جفت‌سازی' : 'توکن ربات ذخیره نشده'}
            {data.selected_brand_name ? ` — برند چت: ${data.selected_brand_name}` : ''}
            {data.last_error_code ? ` — ${data.last_error_code}` : ''}
          </p>
        )}
      </QueryView>
      <Field label="توکن ربات" hint="فقط از این فرم؛ در گفتگو ننویسید.">
        {(props) => (
          <input
            {...props}
            className="input input--ltr"
            type="password"
            autoComplete="off"
            value={token}
            onChange={(event) => setToken(event.target.value)}
          />
        )}
      </Field>
      <div className="row">
        <Button
          pending={save.pending}
          onClick={() => void save.run()}
          disabledReason={token.trim().length < 20 ? 'توکن ربات را از BotFather در همین فرم وارد کنید.' : undefined}
        >
          ذخیره و آزمون
        </Button>
        <Button pending={pair.pending} onClick={() => void pair.run()}>
          ساخت کد جفت‌سازی
        </Button>
      </div>
      {pairCode ? (
        <Banner tone="info">
          این کد را در گفتگوی خصوصی ربات بفرستید (۱۰ دقیقه، یک‌بار). کد: <span className="ltr">{pairCode}</span>
        </Banner>
      ) : null}
      <ErrorNote error={save.error ?? pair.error} />
    </div>
  );
}

export default function OverviewPage() {
  const { workspaceId, setup } = useReadySession();
  const { calendar, reloadBrands } = useSession();
  const overview = useQuery(`overview:${workspaceId}`, () =>
    api('workspaceOverview', { params: { workspace_id: workspaceId } }),
  );
  const seed = useMutation(async () => {
    await api('seedSampleBrands', { params: { workspace_id: workspaceId } });
    await reloadBrands();
    overview.reload();
  });

  return (
    <>
      <PageHeader
        title="نمای کل برندها"
        description="خلاصهٔ هر برند جدا نشان داده می‌شود؛ داده، اتصال، تقویم و اختیار هر برند مستقل است."
        actions={
          <Link className="btn btn--primary" href="/brands/new">
            برند جدید
          </Link>
        }
      />
      <ErrorNote error={seed.error} />
      <TelegramCard workspaceId={workspaceId} />
      <QueryView query={overview}>
        {(data) =>
          data.brands.length === 0 ? (
            <div className="card">
              <EmptyState
                title="هنوز برندی ساخته نشده است"
                action={
                  <div className="row">
                    <Link className="btn btn--primary" href="/brands/new">
                      ساخت اولین برند
                    </Link>
                    {setup.sample_data ? (
                      <Button pending={seed.pending} onClick={() => void seed.run()}>
                        ساخت چهار برند نمونه
                      </Button>
                    ) : null}
                  </div>
                }
              >
                برای هر کسب‌وکار یک برند مستقل بسازید. برای دیدن روند کار بدون واردکردن اطلاعات، می‌توانید برندهای
                نمونه (با برچسب «نمونه») بسازید.
              </EmptyState>
            </div>
          ) : (
            <div className="stack">
              <div className="grid grid--2">
                {data.brands.map((item) => (
                  <BrandCard key={item.brand.id} item={item} calendar={calendar} />
                ))}
              </div>
              <div className="card card--muted stack stack--tight">
                <h2>هزینه</h2>
                <p>{data.spend.note_fa}</p>
                {setup.sample_data && !data.brands.some((item) => item.brand.is_sample) ? (
                  <div>
                    <Button small pending={seed.pending} onClick={() => void seed.run()}>
                      افزودن چهار برند نمونه
                    </Button>
                  </div>
                ) : null}
              </div>
            </div>
          )
        }
      </QueryView>
    </>
  );
}
