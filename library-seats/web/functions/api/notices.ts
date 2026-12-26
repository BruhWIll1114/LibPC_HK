import { getNoticesPayload } from '../_lib/hkplNotices';
import type { PagesFunctionContext } from '../_lib/types';

export async function onRequest(
  context: PagesFunctionContext,
): Promise<Response> {
  const { request, env } = context;

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(JSON.stringify({ error: 'Method not allowed.' }), {
      status: 405,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        Allow: 'GET, HEAD',
      },
    });
  }

  try {
    const { notices, cacheStatus } = await getNoticesPayload(env, Date.now());
    const body = request.method === 'HEAD' ? null : JSON.stringify(notices);

    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'private, max-age=300',
        'X-LibPC-Cache': cacheStatus,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    console.error('[api/notices] Failed to load HKPL notices:', err);
    return new Response(JSON.stringify([]), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }
}
