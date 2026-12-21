import { getLibrariesPayload } from '../_lib/hkplSeats';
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

  const url = new URL(request.url);
  const district = url.searchParams.get('district');
  if (district !== null && district.length > 64) {
    return new Response(
      JSON.stringify({ error: 'District filter is too long.' }),
      {
        status: 400,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      },
    );
  }

  try {
    const { libraries, cacheStatus } = await getLibrariesPayload(
      env,
      Date.now(),
      district,
    );
    const body = request.method === 'HEAD' ? null : JSON.stringify(libraries);

    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'private, no-cache, no-store, must-revalidate',
        'X-LibPC-Cache': cacheStatus,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    console.error('[api/libraries] Failed to load library availability:', err);
    return new Response(
      JSON.stringify({
        error: 'Failed to load library availability from HKPL.',
      }),
      {
        status: 502,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      },
    );
  }
}
