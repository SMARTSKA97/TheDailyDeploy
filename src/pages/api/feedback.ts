import type { APIRoute } from 'astro';
import { getRuntimeEnv } from '../../lib/studio/env';
import { feedbackTopics, isAllowedPublicPath, normalizePageKey } from '../../lib/traffic/attribution';
import { getTrafficDb } from '../../lib/traffic/db';

export const prerender = false;

const reply = (status: number) =>
  new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });

export const POST: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  if (env.DAILYDEPLOY_FEEDBACK_ENABLED === 'false') return reply(503);
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return reply(403);
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return reply(415);

  const size = Number(request.headers.get('content-length'));
  if (!size || size > 8192) return reply(413);

  let data: Record<string, unknown>;
  try {
    data = (await request.json()) as Record<string, unknown>;
  } catch {
    return reply(400);
  }

  if (data.website) return reply(204); // honeypot
  const topic = String(data.topic || '');
  const message = typeof data.message === 'string' ? data.message.trim() : '';
  const rating = Number(data.rating ?? 0);
  const page = normalizePageKey(typeof data.page === 'string' ? data.page : '/');

  if (
    !(feedbackTopics as readonly string[]).includes(topic) ||
    !isAllowedPublicPath(page) ||
    !message ||
    message.length > 1200 ||
    !Number.isInteger(rating) ||
    rating < 0 ||
    rating > 5
  ) {
    return reply(400);
  }

  const db = await getTrafficDb();
  if (!db) return reply(503);

  try {
    const res = await db.query(
      `INSERT INTO dailydeploy.feedback (page, topic, rating, message)
       SELECT $1, $2, $3, $4
       WHERE (SELECT COUNT(*) FROM dailydeploy.feedback
              WHERE created_at >= (now() AT TIME ZONE 'UTC') - interval '1 minute') < 20`,
      [page, topic, rating || null, message]
    );
    return reply(res.rowCount > 0 ? 201 : 429);
  } catch {
    return reply(503);
  }
};
