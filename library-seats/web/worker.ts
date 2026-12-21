import { onRequest as onHealthRequest } from './functions/api/health';
import { onRequest as onLibrariesRequest } from './functions/api/libraries';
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

interface WorkersCacheStorage {
  default?: Cache;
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

function withApiSecurityHeaders(
  response: Response,
  extraHeaders?: ReadonlyArray<readonly [string, string]>,
): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of API_SECURITY_HEADERS) {
    headers.set(name, value);
  }
  if (extraHeaders) {
    for (const [name, value] of extraHeaders) {
      headers.set(name, value);
    }
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function getDefaultCache(): Cache | null {
  if (typeof caches === 'undefined') return null;
  return (caches as unknown as WorkersCacheStorage).default ?? null;
}

function buildLibrariesCacheKey(url: URL): Request | null {
  const rawDistrict = url.searchParams.get('district');
  if (rawDistrict !== null && rawDistrict.length > 64) {
    return null;
  }

  const cacheUrl = new URL('/api/libraries', url.origin);
  const trimmedDistrict = rawDistrict?.trim();
  if (trimmedDistrict) {
    cacheUrl.searchParams.set('district', trimmedDistrict);
  }
  return new Request(cacheUrl.toString(), { method: 'GET' });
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
      const edgeCache = request.method === 'GET' ? getDefaultCache() : null;
      const cacheKey = edgeCache ? buildLibrariesCacheKey(url) : null;

      if (edgeCache && cacheKey) {
        try {
          const cached = await edgeCache.match(cacheKey);
          if (cached) {
            return withApiSecurityHeaders(cached, [
              ['X-LibPC-Cache', 'HIT-EDGE'],
            ]);
          }
        } catch {
          // Non-fatal; proceed to origin handler
        }
      }

      const response = withApiSecurityHeaders(
        await onLibrariesRequest(context),
      );

      if (edgeCache && cacheKey && response.status === 200) {
        try {
          ctx.waitUntil(edgeCache.put(cacheKey, response.clone()));
        } catch {
          // Non-fatal; response is still returned directly
        }
      }

      return response;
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
