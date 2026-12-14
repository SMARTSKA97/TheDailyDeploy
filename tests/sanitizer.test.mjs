import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeMarkdownToHtml,
  sanitizeLinkHref,
  sanitizeImageSrc,
  estimateReadingTimeMinutes,
} from '../src/lib/publishing/sanitizer.mjs';

test('sanitizeMarkdownToHtml escapes raw HTML tags', () => {
  const html = sanitizeMarkdownToHtml('Hello <script>alert(1)</script> **world**');
  assert.equal(html.includes('<script>'), false);
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('<strong>world</strong>'));
});

test('sanitizeLinkHref blocks javascript: and data: URIs', () => {
  assert.equal(sanitizeLinkHref('javascript:alert(1)'), null);
  assert.equal(sanitizeLinkHref('data:text/html,<script>'), null);
  assert.equal(sanitizeLinkHref('https://thedailydeploy.com/projects/'), 'https://thedailydeploy.com/projects/');
  assert.equal(sanitizeLinkHref('/journal/'), '/journal/');
});

test('sanitizeImageSrc blocks private/query URLs and allows local /media/ or clean HTTPS', () => {
  assert.equal(sanitizeImageSrc('https://127.0.0.1/secret.png'), null);
  assert.equal(sanitizeImageSrc('https://cdn.example.com/a.png?token=123'), null);
  assert.equal(sanitizeImageSrc('data:image/png;base64,AAA'), null);
  assert.equal(sanitizeImageSrc('/media/publications/1/img.png'), '/media/publications/1/img.png');
  assert.equal(sanitizeImageSrc('https://cdn.example.com/a.png'), 'https://cdn.example.com/a.png');
});

test('estimateReadingTimeMinutes returns at least 1 minute', () => {
  assert.equal(estimateReadingTimeMinutes('short'), 1);
  const words450 = Array(450).fill('word').join(' ');
  assert.equal(estimateReadingTimeMinutes(words450), 3);
});
