import { editorQa, toRequest } from '@studio/agents';
import { renderSignedArticleDraft, signedArticleSlug } from '@studio/connector-cms';
import {
  StudioError,
  type ContentItemDetail,
  type ContentItemSummary,
  type ContentState,
  type CreateContentRevisionBody,
  type CreateWebsiteArticleBody,
  type Plan,
  type ScheduleEntry,
  type UpdateScheduleEntryBody,
} from '@studio/contracts';
import { assetRepo, contentRepo, planRepo, type Tx } from '@studio/data';
import {
  CONTENT_EDITABLE_STATES,
  assessReadiness,
  assertTransition,
  contentMachine,
  faDate,
  hashContentRevision,
  localToUtc,
  normalizePersian,
  ownerInputMarker,
  todayIn,
  weekStartOf,
  weekdayOf,
} from '@studio/domain';
import type { BrandService } from './brands.ts';
import { audit, notFound, type BrandCall, type StudioDeps } from './context.ts';

export interface PlanningHooks {
  /** در همان تراکنش ویرایش: باطل‌کردن تأییدها و قصدهای ارسال‌نشدهٔ نسخهٔ قبلی (ADR-005). */
  onRevision?: (tx: Tx, call: BrandCall, contentId: string) => Promise<number>;
}

export function createPlanningService(deps: StudioDeps, brands: BrandService, hooks: PlanningHooks = {}) {
  async function contentDetail(tx: Tx, contentId: string): Promise<ContentItemDetail> {
    const item = await contentRepo.getContentItem(tx, contentId);
    const brief = item ? await contentRepo.getBrief(tx, contentId) : null;
    if (!item || !brief) throw notFound('محتوا');
    return { item, brief, revisions: await contentRepo.listRevisions(tx, contentId) };
  }

  return {
    /** شروع هفتهٔ برند برای یک تاریخ دلخواه (یا امروز به وقت برند). */
    async weekStartFor(call: BrandCall, weekOf: string | undefined): Promise<string> {
      return deps.db.tenant({ workspaceId: call.workspace_id, brandId: call.brand_id }, async (tx) => {
        const { profile } = await brands.load(tx, call.brand_id);
        return weekStartOf(weekOf ?? todayIn(profile.timezone, deps.now()), profile.week_start);
      });
    },

    async listPlans(call: BrandCall, weekOf: string | undefined): Promise<Plan[]> {
      return deps.db.tenant({ workspaceId: call.workspace_id, brandId: call.brand_id }, async (tx) => {
        if (weekOf === undefined) return planRepo.listPlans(tx, call.brand_id);
        const { profile } = await brands.load(tx, call.brand_id);
        return planRepo.listPlans(tx, call.brand_id, weekStartOf(weekOf, profile.week_start));
      });
    },

    /**
     * ویرایش آیتم تقویم با بررسی optimistic نسخه. زمان همیشه از تاریخ و ساعت محلی برند به UTC تبدیل می‌شود.
     * آیتم باید درون همان هفتهٔ برنامه بماند؛ جابه‌جایی بین هفته‌ها با ساخت برنامهٔ همان هفته انجام می‌شود.
     */
    async updateEntry(call: BrandCall, entryId: string, body: UpdateScheduleEntryBody): Promise<ScheduleEntry> {
      return deps.db.tenant({ workspaceId: call.workspace_id, brandId: call.brand_id }, async (tx) => {
        const context = await planRepo.getEntryContext(tx, entryId);
        if (!context) throw notFound('آیتم تقویم');
        const { entry } = context;
        if (context.plan_status === 'superseded') {
          throw new StudioError('CONFLICT', { message_fa: 'این آیتم به برنامه‌ای تعلق دارد که جایگزین شده است.' });
        }
        if (entry.version !== body.expected_version) throw new StudioError('STALE_REVISION');
        if (body.status !== undefined && entry.content_id !== null && body.status !== 'planned') {
          throw new StudioError('CONFLICT', {
            message_fa: 'این آیتم پیش‌نویس دارد؛ برای کنارگذاشتن آن ابتدا تکلیف محتوا را روشن کنید.',
          });
        }
        const localDate = body.local_date ?? entry.local_date;
        const localTime = body.local_time ?? entry.local_time;
        if (localDate < context.week_start || localDate > context.week_end) {
          throw new StudioError('VALIDATION_FAILED', {
            message_fa: 'تاریخ باید درون همان هفتهٔ برنامه باشد.',
            details: [{ path: 'local_date', message: `بازهٔ مجاز: ${faDate(context.week_start)} تا ${faDate(context.week_end)}` }],
          });
        }
        const scheduledAt = localToUtc(localDate, localTime, context.timezone);
        const updated = await planRepo.updateEntry(tx, entryId, body.expected_version, {
          topic_fa: body.topic_fa?.trim() ?? entry.topic_fa,
          weekday: weekdayOf(localDate),
          local_date: localDate,
          local_time: localTime,
          scheduled_at_utc: scheduledAt,
          status: body.status ?? (entry.status === 'drafted' ? 'drafted' : entry.status),
        });
        if (!updated) throw new StudioError('STALE_REVISION');
        if (entry.content_id && scheduledAt !== entry.scheduled_at_utc) {
          // محتوا زمان آیتم را دنبال می‌کند. از M2 این تغییر تأیید همان نسخه را هم باطل می‌کند.
          await tx.query('UPDATE content_items SET scheduled_at_utc = $2 WHERE id = $1', [
            entry.content_id,
            scheduledAt,
          ]);
          // تغییر تقویم پس از تأیید، تأیید و قصد ارسال‌نشدهٔ همان محتوا را باطل می‌کند (AGENTS.md).
          await hooks.onRevision?.(tx, call, entry.content_id);
        }
        await audit(tx, call, {
          action: 'schedule_entry.update',
          target_type: 'schedule_entry',
          target_id: entryId,
          outcome: 'succeeded',
          metadata: {
            version: updated.version,
            time_changed: scheduledAt !== entry.scheduled_at_utc,
            topic_changed: updated.topic_fa !== entry.topic_fa,
            status: updated.status,
          },
        });
        return updated;
      });
    },

    async listContent(call: BrandCall, state: ContentState | undefined): Promise<ContentItemSummary[]> {
      return deps.db.tenant({ workspaceId: call.workspace_id, brandId: call.brand_id }, (tx) =>
        contentRepo.listContentItems(tx, call.brand_id, state),
      );
    },

    async getContent(call: BrandCall, contentId: string): Promise<ContentItemDetail> {
      return deps.db.tenant({ workspaceId: call.workspace_id, brandId: call.brand_id }, (tx) =>
        contentDetail(tx, contentId),
      );
    },

    /**
     * ویرایش انسانی: نسخهٔ immutable تازه با هش تازه، QA دوباره و بازگشت به بازبینی.
     * نسخهٔ قبلی دست‌نخورده می‌ماند و تأییدی که به هش آن بسته بوده دیگر با محتوای جاری نمی‌خواند.
     */
    async createRevision(
      call: BrandCall,
      contentId: string,
      body: CreateContentRevisionBody,
    ): Promise<ContentItemDetail> {
      return deps.db.tenant({ workspaceId: call.workspace_id, brandId: call.brand_id }, async (tx) => {
        const current = await contentDetail(tx, contentId);
        const { item, brief } = current;
        if (!CONTENT_EDITABLE_STATES.includes(item.state)) {
          throw new StudioError('INVALID_TRANSITION', {
            message_fa: 'این محتوا در وضعیت فعلی قابل ویرایش نیست.',
          });
        }
        if (item.current_revision !== body.expected_revision) throw new StudioError('STALE_REVISION');
        const text = normalizePersian(body.text).trim();
        const previous = current.revisions[0];
        const assetIds = body.asset_ids ?? previous?.asset_ids ?? [];
        if (new Set(assetIds).size !== assetIds.length) {
          throw new StudioError('VALIDATION_FAILED', { message_fa: 'یک دارایی دو بار در فهرست آمده است.' });
        }
        // RLS همین برند فعال است؛ دارایی برند دیگر یا ناموجود این‌جا دیده نمی‌شود (A07).
        const found = await assetRepo.existingIds(tx, call.brand_id, assetIds);
        if (found.size !== assetIds.length) {
          throw new StudioError('CROSS_BRAND_REFERENCE', {
            message_fa: 'دست‌کم یکی از دارایی‌ها در این برند پیدا نشد.',
          });
        }
        const sameAssets = JSON.stringify(previous?.asset_ids ?? []) === JSON.stringify(assetIds);
        if (previous && previous.text === text && sameAssets) {
          throw new StudioError('CONFLICT', { message_fa: 'متن و دارایی‌ها تغییری نکرده‌اند.' });
        }

        const brand = await brands.load(tx, call.brand_id);
        const qa = await deps.models.session().generate(
          toRequest(editorQa, {
            text,
            format: item.format,
            cta_fa: brief.cta,
            profile: brand.profile,
            pack: brand.pack,
            is_sample: brand.row.is_sample,
            checked_at: deps.now().toISOString(),
          }),
        );
        const finalState: ContentState = qa.output.qa_result.status === 'fail' ? 'needs_revision' : 'ready_for_review';
        assertTransition(contentMachine, item.state, 'validating');
        assertTransition(contentMachine, 'validating', finalState);

        const revision = item.current_revision + 1;
        const sourceRefs = previous?.source_refs ?? [];
        await contentRepo.insertRevision(tx, {
          workspace_id: call.workspace_id,
          brand_id: call.brand_id,
          content_id: contentId,
          revision,
          text,
          asset_ids: assetIds,
          source_refs: sourceRefs,
          claims: qa.output.claims,
          qa_result: qa.output.qa_result,
          hash: hashContentRevision({ text, asset_ids: assetIds, source_refs: sourceRefs, claims: qa.output.claims }),
          generator: { kind: 'human', provider: 'dashboard', role: null, prompt_version: null },
          note: body.note?.trim() || null,
          created_by: call.actor.id,
        });
        const updated = await contentRepo.updateContentState(tx, contentId, item.version, {
          state: finalState,
          current_revision: revision,
          qa_status: qa.output.qa_result.status,
        });
        if (!updated) throw new StudioError('STALE_REVISION');
        const invalidated = (await hooks.onRevision?.(tx, call, contentId)) ?? 0;
        await audit(tx, call, {
          action: 'content.revision.create',
          target_type: 'content',
          target_id: contentId,
          outcome: 'succeeded',
          metadata: {
            revision, state: finalState, qa_status: qa.output.qa_result.status, asset_count: assetIds.length,
            invalidated_intents: invalidated,
          },
        });
        return contentDetail(tx, contentId);
      });
    },

    /**
     * مقالهٔ سایت مستقل از برنامهٔ هفته. اگر مقالهٔ باز همین برند باشد همان برمی‌گردد.
     * متن اولیه فقط فیلدهای پرشدهٔ برند را می‌آورد و برای فیلد خالی علامت 〔…〕 می‌گذارد.
     */
    async createWebsiteArticle(call: BrandCall, body: CreateWebsiteArticleBody): Promise<ContentItemDetail> {
      return deps.db.tenant({ workspaceId: call.workspace_id, brandId: call.brand_id }, async (tx) => {
        const brand = await brands.load(tx, call.brand_id);
        const readiness = assessReadiness(brand.profile, brand.pack);
        if (!readiness.draft_ready) {
          throw new StudioError('BRAND_NOT_READY', {
            message_fa: 'اطلاعات ضروری برند برای ساخت مقاله کامل نیست.',
            details: readiness.missing_for_draft.map((item) => ({ path: 'brand', message: item })),
          });
        }
        const open = (await contentRepo.listContentItems(tx, call.brand_id)).find((item) =>
          item.channel === 'website' && item.format === 'article' && !['published', 'cancelled'].includes(item.state),
        );
        if (open) return contentDetail(tx, open.id);

        const requested = body.pillar
          ? brand.pack.content_pillars.find((pillar) => pillar.id === body.pillar)
          : brand.pack.content_pillars.find((pillar) => pillar.formats.includes('article'));
        if (!requested || !requested.formats.includes('article')) {
          throw new StudioError('VALIDATION_FAILED', {
            message_fa: 'این بستهٔ صنعت ستونی با قالب مقاله ندارد.',
          });
        }

        const offer = brand.profile.offers[0]?.title ?? brand.profile.identity.name;
        const angle = (requested.angles_fa[0] ?? requested.title_fa).replaceAll('{offer}', offer);
        const title = (body.title_fa?.trim() || angle).slice(0, 200);
        const fieldLines = brand.pack.required_fields.map((field) => {
          const value = (brand.profile.pack_fields[field.key] ?? '').trim();
          return `${field.label_fa}: ${value || ownerInputMarker(field.label_fa)}`;
        });
        const catalog = brand.profile.identity.website_url?.trim() || brand.profile.pack_fields['catalog']?.trim();
        const bodyText = [
          title,
          '',
          brand.profile.identity.description?.trim() || ownerInputMarker('توضیح برند'),
          '',
          ...fieldLines,
          catalog ? `نشانی سایت: ${catalog}` : ownerInputMarker('نشانی سایت'),
        ].join('\n');

        const item = await contentRepo.insertContentItem(tx, {
          workspace_id: call.workspace_id,
          brand_id: call.brand_id,
          schedule_entry_id: null,
          channel: 'website',
          format: 'article',
          pillar: requested.id,
          title_fa: title,
          state: 'brief',
          is_sample: brand.row.is_sample,
          scheduled_at_utc: null,
          created_by: call.actor.id,
        });
        const text = renderSignedArticleDraft({ title, text: bodyText, slug: signedArticleSlug(item.id) });
        const cta = brand.profile.channels.website?.goal_fa?.trim() || brand.pack.cta_types[0]?.label_fa || 'مشاهدهٔ سایت';
        await contentRepo.insertBrief(tx, {
          workspace_id: call.workspace_id,
          brand_id: call.brand_id,
          content_id: item.id,
          brief: {
            goal: requested.description_fa,
            audience: brand.profile.audience.summary,
            pillar: requested.id,
            channel: 'website',
            format: 'article',
            source_ids: requested.source_fields,
            cta: cta.slice(0, 300),
            due_at: deps.now().toISOString(),
          },
        });
        const qa = await deps.models.session().generate(
          toRequest(editorQa, {
            text,
            format: 'article',
            cta_fa: cta.slice(0, 300),
            profile: brand.profile,
            pack: brand.pack,
            is_sample: brand.row.is_sample,
            checked_at: deps.now().toISOString(),
          }),
        );
        const finalState: ContentState = qa.output.qa_result.status === 'fail' ? 'needs_revision' : 'ready_for_review';
        const path = ['brief', 'researching', 'drafting', 'validating', finalState] as const;
        for (let index = 1; index < path.length; index += 1) {
          assertTransition(contentMachine, path[index - 1] as (typeof path)[number], path[index] as (typeof path)[number]);
        }
        const sourceRefs = [{
          source_id: 'brand-profile',
          kind: 'brand_profile' as const,
          label: 'فیلدهای ثبت‌شدهٔ برند',
          checked_at: deps.now().toISOString(),
        }];
        await contentRepo.insertRevision(tx, {
          workspace_id: call.workspace_id,
          brand_id: call.brand_id,
          content_id: item.id,
          revision: 1,
          text,
          source_refs: sourceRefs,
          claims: qa.output.claims,
          qa_result: qa.output.qa_result,
          hash: hashContentRevision({ text, asset_ids: [], source_refs: sourceRefs, claims: qa.output.claims }),
          generator: { kind: 'template', provider: 'studio', role: null, prompt_version: null },
          note: 'مقالهٔ سایت از فیلدهای واقعی برند ساخته شد؛ جای خالی را مالک کامل می‌کند.',
          created_by: call.actor.id,
        });
        const updated = await contentRepo.updateContentState(tx, item.id, item.version, {
          state: finalState,
          current_revision: 1,
          qa_status: qa.output.qa_result.status,
        });
        if (!updated) throw new StudioError('STALE_REVISION');
        await audit(tx, call, {
          action: 'content.website_article.create',
          target_type: 'content',
          target_id: item.id,
          outcome: 'succeeded',
          metadata: { pillar: requested.id, state: finalState, qa_status: qa.output.qa_result.status, signed_json: true },
        });
        return contentDetail(tx, item.id);
      });
    },
  };
}

export type PlanningService = ReturnType<typeof createPlanningService>;
