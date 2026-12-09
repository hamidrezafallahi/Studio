import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  APP_ROLE,
  MAIN_DATABASE,
  MIGRATOR_ROLE,
  PACKS_DIR,
  REPO_ROOT,
  loadIndustryPacks,
  loadRuntimeConfig,
  resolveDatabaseUrls,
} from './index.ts';

describe('تنظیمات اجرا', () => {
  it('پیش‌فرض‌ها: local، دادهٔ نمونه روشن، بدون نیاز به هیچ کلید', () => {
    const config = loadRuntimeConfig({});
    assert.equal(config.profile, 'local');
    assert.equal(config.sampleData, true);
    assert.equal(config.apiHost, '127.0.0.1');
    assert.equal(config.secureCookies, false);
    assert.equal(config.databaseUrl, undefined);
    assert.ok(config.home.length > 0);
    assert.equal(config.textModel, 'template');
  });

  it('تولید متن: auto فقط با کلید OpenRouter به مدل می‌رود و کلید در تنظیمات نمی‌ماند', () => {
    const key = 'sk-or-v1-test-only-not-a-real-key';
    const withKey = loadRuntimeConfig({ OPENROUTER_API_KEY: key });
    assert.equal(withKey.textModel, 'openrouter');
    assert.ok(withKey.openrouterModels.length > 0);
    assert.ok(withKey.openrouterModels.every((model) => model.endsWith(':free')));
    assert.equal(JSON.stringify(withKey).includes(key), false);
    assert.equal(loadRuntimeConfig({ OPENROUTER_API_KEY: key, STUDIO_TEXT_MODEL: 'template' }).textModel, 'template');
    assert.deepEqual(
      loadRuntimeConfig({ STUDIO_OPENROUTER_MODELS: 'a/b:free, c/d:free' }).openrouterModels,
      ['a/b:free', 'c/d:free'],
    );
  });

  it('HTTPS کوکی Secure را روشن می‌کند و مقدار نامعتبر رد می‌شود', () => {
    assert.equal(loadRuntimeConfig({ STUDIO_PUBLIC_URL: 'https://studio.example.test/' }).secureCookies, true);
    assert.throws(() => loadRuntimeConfig({ STUDIO_API_PORT: 'abc' }));
    assert.throws(() => loadRuntimeConfig({ STUDIO_PROFILE: 'cloud' }));
    assert.throws(() => loadRuntimeConfig({ STUDIO_PROFILE: 'server' }), /STUDIO_DATABASE_URL/);
  });
});

describe('نشانی پایگاه داده', () => {
  it('پروفایل local بدون STUDIO_DATABASE_URL نقش برنامه را از STUDIO_HOME می‌سازد', () => {
    const home = mkdtempSync(join(tmpdir(), 'studio-local-db-'));
    const appPassword = 'app-secret-test-only';
    const migratorPassword = 'migrator-secret-test-only';
    try {
      writeFileSync(
        join(home, 'local-secrets.json'),
        JSON.stringify({
          superuser_password: 'super-secret-test-only',
          migrator_password: migratorPassword,
          app_password: appPassword,
        }),
      );
      const config = loadRuntimeConfig({
        STUDIO_PROFILE: 'local',
        STUDIO_HOME: home,
        STUDIO_PG_PORT: '54329',
      });
      assert.equal(config.databaseUrl, undefined);
      const urls = resolveDatabaseUrls(config);
      assert.equal(urls.app.startsWith(`postgres://${APP_ROLE}:`), true);
      assert.equal(urls.app.includes(`@127.0.0.1:54329/${MAIN_DATABASE}`), true);
      assert.equal(urls.app.includes(appPassword), true);
      assert.equal(urls.migrator.startsWith(`postgres://${MIGRATOR_ROLE}:`), true);
      assert.equal(urls.migrator.includes(migratorPassword), true);
      assert.equal(urls.app.includes(migratorPassword), false);
      assert.equal(JSON.stringify(config).includes(appPassword), false);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('پروفایل server نشانی تزریق‌شده را بدون ساخت خوشهٔ محلی نگه می‌دارد', () => {
    const injected = 'postgres://studio_app:injected-secret-test-only@db.example.invalid:5432/studio';
    const config = loadRuntimeConfig({
      STUDIO_PROFILE: 'server',
      STUDIO_DATABASE_URL: injected,
    });
    const urls = resolveDatabaseUrls(config);
    assert.equal(urls.app, injected);
    assert.equal(urls.migrator, injected);
  });

  it('probe رسانه همان نقش برنامه را می‌گیرد و به STUDIO_DATABASE_URL اجباری وابسته نیست', () => {
    const source = readFileSync(join(REPO_ROOT, 'scripts', 'probe-zernio-media.ts'), 'utf8');
    assert.match(source, /resolveDatabaseUrls\(config\)\.app/);
    assert.equal(source.includes('STUDIO_DATABASE_URL missing'), false);
    assert.equal(/if\s*\(\s*!config\.databaseUrl\s*\)/.test(source), false);
  });
});

describe('بسته‌های صنعت به‌عنوان داده', () => {
  it('A01 — صنعت تازه فقط با یک پوشه و pack.json اضافه می‌شود، بدون تغییر کد', () => {
    const dir = mkdtempSync(join(tmpdir(), 'studio-packs-'));
    try {
      cpSync(PACKS_DIR, dir, { recursive: true });
      const source = JSON.parse(readFileSync(join(dir, 'generic', 'pack.json'), 'utf8')) as Record<string, unknown>;
      cpSync(join(dir, 'generic'), join(dir, 'bakery'), { recursive: true });
      writeFileSync(
        join(dir, 'bakery', 'pack.json'),
        JSON.stringify({ ...source, id: 'bakery', name_fa: 'نانوایی و شیرینی', is_generic: false }),
      );
      const packs = loadIndustryPacks(dir);
      assert.equal(packs.size, loadIndustryPacks().size + 1);
      assert.equal(packs.get('bakery')?.name_fa, 'نانوایی و شیرینی');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('pack ناسازگار با پیام روشن رد می‌شود', () => {
    const dir = mkdtempSync(join(tmpdir(), 'studio-packs-'));
    try {
      cpSync(PACKS_DIR, dir, { recursive: true });
      const file = join(dir, 'generic', 'pack.json');
      const pack = JSON.parse(readFileSync(file, 'utf8')) as { default_cadence: { pillar: string }[] };
      (pack.default_cadence[0] as { pillar: string }).pillar = 'missing_pillar';
      writeFileSync(file, JSON.stringify(pack));
      assert.throws(() => loadIndustryPacks(dir), /missing_pillar/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
