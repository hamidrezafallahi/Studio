import assert from 'node:assert/strict';
import { HtmlRenderer } from '../../../packages/media/src/render/browser.ts';

// Disposable synthetic HTML, no credentials, provider calls, DB writes or external assets.
const browserPath = process.env['STUDIO_BROWSER_PATH'];
assert.ok(browserPath, 'STUDIO_BROWSER_PATH required');
const renderer = await HtmlRenderer.launch(browserPath);
try {
  const result = await renderer.render<string>('<!doctype html><html><body><h1>Studio Docker smoke</h1></body></html>', { width: 128, height: 96 }, 'document.querySelector("h1").textContent');
  assert.equal(result.png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(result.png.readUInt32BE(16), 128);
  assert.equal(result.png.readUInt32BE(20), 96);
  assert.equal(result.measure, 'Studio Docker smoke');
  console.log('Studio HTML renderer smoke PASS: PNG 128x96, CDP measurement verified');
} finally {
  await renderer.close();
}
