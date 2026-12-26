import { onRequest as onFeedbackRequest } from './functions/api/feedback';
import { onRequest as onHealthRequest } from './functions/api/health';
import { onRequest as onLibrariesRequest } from './functions/api/libraries';
import { onRequest as onNoticesRequest } from './functions/api/notices';
import type { PagesEnv } from './functions/_lib/types';

interface AssetsBinding {
  fetch: (request: Request) => Promise<Response>;
}

interface WorkerEnv extends PagesEnv {
  ASSETS?: AssetsBinding;
}

interface ExecutionContext {
  waitUntil: (promise: Promise<unknown>) => void;
}

const API_SECURITY_HEADERS: ReadonlyArray<readonly [string, string]> = [
  ['X-Content-Type-Options', 'nosniff'],
  ['X-Frame-Options', 'DENY'],
  ['Referrer-Policy', 'strict-origin-when-cross-origin'],
  [
    'Permissions-Policy',
    'camera=(), microphone=(), payment=(), usb=(), geolocation=()',
  ],
  ['Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'"],
];

function withApiSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of API_SECURITY_HEADERS) {
    headers.set(name, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(
    request: Request,
    env: WorkerEnv,
    ctx: ExecutionContext,
  ): Promise<Response> {
    const url = new URL(request.url);
    const context = {
      request,
      env,
      waitUntil: (promise: Promise<unknown>) => ctx.waitUntil(promise),
    };

    if (url.pathname === '/api/libraries') {
      return withApiSecurityHeaders(await onLibrariesRequest(context));
    }

    if (url.pathname === '/api/notices') {
      return withApiSecurityHeaders(await onNoticesRequest(context));
    }

    if (url.pathname === '/api/feedback') {
      return withApiSecurityHeaders(await onFeedbackRequest(context));
    }

    if (url.pathname === '/api/health') {
      return withApiSecurityHeaders(onHealthRequest(context));
    }

    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      return withApiSecurityHeaders(
        new Response(JSON.stringify({ error: 'Not found.' }), {
          status: 404,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        }),
      );
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not found', { status: 404 });
  },
};
