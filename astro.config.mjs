// @ts-check
import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import { syncPreviewFromNotion } from './src/lib/publishing/preview-sync.mjs';

if (process.env.NODE_ENV === 'production' && process.env.DAILY_DEPLOY_PREVIEW === 'true') {
  throw new Error('FATAL: DAILY_DEPLOY_PREVIEW=true is forbidden during production builds.');
}

const site = process.env.SITE_URL || 'https://thedailydeploy.com';

function dailyDeployPreviewPlugin() {
  return {
    name: 'daily-deploy-private-preview',
    apply: 'serve',
    configureServer(server) {
      if (process.env.DAILY_DEPLOY_PREVIEW !== 'true') return;

      syncPreviewFromNotion({ force: false }).catch((err) => {
        console.warn('[preview] Initial Notion sync failed:', err instanceof Error ? err.message : err);
      });

      server.middlewares.use('/__preview/refresh', async (req, res, next) => {
        if (req.method !== 'POST') return next();
        try {
          const result = await syncPreviewFromNotion({ force: true });
          res.statusCode = result.diagnostics.notionConnectivity === 'connected' ? 200 : 502;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify(result.diagnostics));
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
        }
      });
    },
  };
}

function studioDevBridgePlugin() {
  return {
    name: 'daily-deploy-studio-dev-bridge',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__studio/snapshot', async (req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'POST') return next();
        try {
          const { getStudioSnapshot } = await import('./src/lib/studio/notion-studio.ts');
          const forceRefresh = req.method === 'POST' || (req.url || '').includes('refresh=1');
          const snapshot = await getStudioSnapshot({ forceRefresh });
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify(snapshot));
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ connected: false, error: err instanceof Error ? err.message : String(err) }));
        }
      });

      server.middlewares.use('/__studio/write', async (req, res, next) => {
        if (req.method !== 'POST') return next();
        try {
          const chunks = [];
          for await (const c of req) chunks.push(c);
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
          const { updateNotionRecord } = await import('./src/lib/studio/notion-writer.ts');
          const result = await updateNotionRecord(body);
          if (result.ok) {
            const { getStudioSnapshot } = await import('./src/lib/studio/notion-studio.ts');
            await getStudioSnapshot({ forceRefresh: true });
          }
          res.statusCode = result.statusCode || 200;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify(result));
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ ok: false, statusCode: 500, error: err instanceof Error ? err.message : String(err) }));
        }
      });

      server.middlewares.use('/__studio/approve', async (req, res, next) => {
        if (req.method !== 'POST') return next();
        try {
          const chunks = [];
          for await (const c of req) chunks.push(c);
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
          const { approveWebsitePublication } = await import('./src/lib/studio/notion-writer.ts');
          const result = await approveWebsitePublication(body);
          if (result.ok) {
            const { getStudioSnapshot } = await import('./src/lib/studio/notion-studio.ts');
            await getStudioSnapshot({ forceRefresh: true });
          }
          res.statusCode = result.statusCode || 200;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify(result));
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ ok: false, statusCode: 500, error: err instanceof Error ? err.message : String(err) }));
        }
      });

      server.middlewares.use('/__studio/di-media', async (req, res, next) => {
        if (req.method !== 'GET') return next();
        try {
          const { loadDeveloperIntelligenceMediaManifest } = await import('./src/lib/studio/media-studio.ts');
          const items = loadDeveloperIntelligenceMediaManifest();
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify(items));
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify([]));
        }
      });

      server.middlewares.use('/__studio/di-media-file', async (req, res, next) => {
        if (req.method !== 'GET') return next();
        try {
          const fs = await import('node:fs');
          const path = await import('node:path');
          const u = new URL(req.url || '', 'http://127.0.0.1');
          const sha = (u.searchParams.get('sha256') || '').toLowerCase();
          const { loadDeveloperIntelligenceMediaManifest } = await import('./src/lib/studio/media-studio.ts');
          const entry = loadDeveloperIntelligenceMediaManifest().find((e) => e.sha256.toLowerCase() === sha);
          if (!entry || !entry.localAvailable) {
            res.statusCode = 404;
            res.end('Not found');
            return;
          }
          const diRoot = path.resolve(process.cwd(), '..', 'DeveloperIntelligence');
          const filePath = path.resolve(diRoot, entry.file);
          const ext = path.extname(filePath).toLowerCase();
          const mime = ext === '.png' ? 'image/png' : ext === '.svg' ? 'image/svg+xml' : ext === '.gif' ? 'image/gif' : 'application/octet-stream';
          res.statusCode = 200;
          res.setHeader('Content-Type', mime);
          res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.end(fs.readFileSync(filePath));
        } catch (err) {
          res.statusCode = 500;
          res.end('Error');
        }
      });
    },
  };
}

// Public pages are static HTML; private /studio/* and /api/studio/* opt into on-demand SSR (prerender = false).
export default defineConfig({
  site,
  output: 'static',
  session: false,
  adapter: cloudflare({
    imageService: 'compile',
  }),
  trailingSlash: 'always',
  build: {
    format: 'directory',
  },
  vite: {
    plugins: [dailyDeployPreviewPlugin(), studioDevBridgePlugin()],
  },
});
