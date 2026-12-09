import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { StudioError } from '@studio/contracts';
import { assertPublicHttpsUrl, assertRelativeApiPath, isTestOnlyHostname, joinUrl } from './outbound-url.ts';

describe('محافظ URL خروجی (SSRF)', () => {
  it('HTTPS عمومی و دامنهٔ آزمون را می‌پذیرد', () => {
    assert.equal(assertPublicHttpsUrl('https://blog.example.com/api').hostname, 'blog.example.com');
    assert.equal(isTestOnlyHostname('articles.example.invalid'), true);
    assert.equal(assertPublicHttpsUrl('https://articles.example.invalid').hostname, 'articles.example.invalid');
  });

  it('http، لوکال، IP خصوصی و credential را رد می‌کند', () => {
    const bad = [
      'http://example.com',
      'https://localhost/x',
      'https://127.0.0.1/x',
      'https://10.0.0.4/x',
      'https://192.168.0.1/x',
      'https://169.254.169.254/latest',
      'https://user:pass@example.com',
      'not-a-url',
    ];
    for (const url of bad) {
      assert.throws(() => assertPublicHttpsUrl(url), (error: unknown) => error instanceof StudioError && error.code === 'VALIDATION_FAILED', url);
    }
  });

  it('join مسیر را روی همان origin نگه می‌دارد', () => {
    const base = assertPublicHttpsUrl('https://site.example.invalid/app');
    assert.equal(joinUrl(base, '/studio/v1/health').href, 'https://site.example.invalid/studio/v1/health');
    assert.equal(assertRelativeApiPath('/api/articles/{id}/publish'), '/api/articles/{id}/publish');
  });

  it('مسیر نسبی نامعتبر و پرش origin را رد می‌کند', () => {
    const bad = ['//evil.example/x', 'https://evil.example/x', 'studio/v1', '/api/{secret}', '\\windows'];
    for (const path of bad) {
      assert.throws(
        () => assertRelativeApiPath(path),
        (error: unknown) => error instanceof StudioError && error.code === 'VALIDATION_FAILED',
        path,
      );
    }
    const base = assertPublicHttpsUrl('https://site.example.invalid');
    assert.throws(
      () => joinUrl(base, '//evil.example/steal'),
      (error: unknown) => error instanceof StudioError && error.code === 'VALIDATION_FAILED',
    );
  });
});
