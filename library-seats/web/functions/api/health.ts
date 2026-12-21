import type { PagesFunctionContext } from '../_lib/types';

export function onRequest(context: PagesFunctionContext): Response {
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

  const body =
    request.method === 'HEAD'
      ? null
      : JSON.stringify({
          status: 'ok',
          utcNow: new Date().toISOString(),
          runtime: 'cloudflare-workers',
          kvBound: Boolean(env.SEATS_KV),
        });

  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}
