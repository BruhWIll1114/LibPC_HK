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
      return onLibrariesRequest(context);
    }

    if (url.pathname === '/api/health') {
      return onHealthRequest(context);
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not found', { status: 404 });
  },
};
