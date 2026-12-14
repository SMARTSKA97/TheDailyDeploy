import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const CF_ASSETS_DIR = path.join(ROOT_DIR, '.cloudflare', 'output', 'v1', 'workers', 'default', 'assets');
const RAW_DIST_DIR = path.join(ROOT_DIR, 'dist');
const DIST_DIR = fs.existsSync(CF_ASSETS_DIR)
  ? CF_ASSETS_DIR
  : fs.existsSync(path.join(RAW_DIST_DIR, 'client'))
    ? path.join(RAW_DIST_DIR, 'client')
    : RAW_DIST_DIR;

const EXPECTED_HTML = [
  'index.html',
  'projects/index.html',
  'journal/index.html',
  'articles/index.html',
  'changelog/index.html',
  'roadmap/index.html',
  'about/index.html',
  'blog/index.html',
  'posts/post-1/index.html',
  '404.html',
];

test('dist build contains all expected routes with valid semantic SEO/accessibility structure', () => {
  assert.ok(fs.existsSync(DIST_DIR), 'dist/ directory must exist (run npm run build first)');
  assert.equal(fs.existsSync(path.join(DIST_DIR, 'preview')), false, 'dist/preview must not exist in production build');

  for (const rel of EXPECTED_HTML) {
    const html = fs.readFileSync(path.join(DIST_DIR, rel), 'utf8');
    assert.ok(html.toLowerCase().includes('<!doctype html>'), `${rel} missing doctype`);
    assert.ok(html.includes('<main id="main-content">'), `${rel} missing main landmark`);
    assert.ok(html.includes('<meta name="description"'), `${rel} missing meta description`);
    assert.ok(html.includes('<meta property="og:title"'), `${rel} missing og:title`);
    assert.ok(html.includes('<link rel="canonical"'), `${rel} missing canonical link`);

    const h1Count = (html.match(/<h1[\s>]/g) || []).length;
    assert.equal(h1Count, 1, `${rel} should have exactly 1 <h1>, found ${h1Count}`);
  }

  const rss = fs.readFileSync(path.join(DIST_DIR, 'rss.xml'), 'utf8');
  assert.ok(rss.includes('<rss version="2.0"'), 'rss.xml must be valid RSS 2.0');
  assert.equal(rss.includes('/preview/'), false, 'rss.xml must not expose /preview/ routes');

  const sitemap = fs.readFileSync(path.join(DIST_DIR, 'sitemap.xml'), 'utf8');
  assert.ok(sitemap.includes('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'), 'sitemap.xml must be valid sitemap');
  assert.equal(sitemap.includes('/preview/'), false, 'sitemap.xml must not expose /preview/ routes');
});
