import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateStudioUpload,
  sanitizeSvgContent,
  validateMediaClearance,
  splitIntoXThread,
} from '../src/lib/studio/media-studio.ts';

test('validateStudioUpload verifies PNG magic bytes and rejects spoofed MIME types', () => {
  const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const okRes = validateStudioUpload({ mimeType: 'image/png', data: validPng });
  assert.equal(okRes.ok, true);
  assert.ok(okRes.sha256 && okRes.sha256.length === 64);

  const spoofedPng = Buffer.from('not really a png', 'utf8');
  const badRes = validateStudioUpload({ mimeType: 'image/png', data: spoofedPng });
  assert.equal(badRes.ok, false);
  assert.match(badRes.error || '', /magic|match/i);
});

test('sanitizeSvgContent strips script, foreignObject, on* handlers, and javascript: URIs', () => {
  const dirty =
    '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>evil()</script><foreignObject><div>x</div></foreignObject><a href="javascript:alert(2)"><rect width="10" height="10"/></a></svg>';
  const clean = sanitizeSvgContent(dirty);
  assert.equal(clean.includes('<script'), false);
  assert.equal(clean.includes('onload='), false);
  assert.equal(clean.includes('foreignObject'), false);
  assert.equal(clean.includes('javascript:'), false);
  assert.ok(clean.includes('<svg'));
});

test('validateMediaClearance requires alt text and immutable public HTTPS URL', () => {
  assert.equal(validateMediaClearance('https://cdn.thedailydeploy.com/a.png', '').ok, false);
  assert.equal(validateMediaClearance('https://cdn.thedailydeploy.com/a.png?sig=1', 'Alt').ok, false);
  assert.equal(validateMediaClearance('https://localhost/a.png', 'Alt').ok, false);
  assert.equal(validateMediaClearance('https://cdn.thedailydeploy.com/a.png', 'Diagram').ok, true);
});

test('splitIntoXThread chunks long posts into <=280 char numbered tweets', () => {
  const longText = Array(15).fill('Engineering notes about static Astro builds and contract validation.').join(' ');
  const chunks = splitIntoXThread(longText);
  assert.ok(chunks.length > 1);
  for (const c of chunks) {
    assert.ok(c.length <= 280, `Chunk exceeded 280 chars: ${c.length}`);
  }
  assert.ok(chunks[0].startsWith('1/'));
});
