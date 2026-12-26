import type { PagesEnv, PagesFunctionContext } from '../_lib/types';

type FeedbackCategory = 'bug' | 'suggestion' | 'other';

interface FeedbackRequestBody {
  category?: unknown;
  message?: unknown;
  contact?: unknown;
  website?: unknown; // Honeypot field
  turnstileToken?: unknown;
  locale?: unknown;
}

const VALID_CATEGORIES = new Set<FeedbackCategory>(['bug', 'suggestion', 'other']);
const MAX_BODY_BYTES = 8192;
const MIN_MESSAGE_LEN = 5;
const MAX_MESSAGE_LEN = 2200;
const MAX_CONTACT_LEN = 120;
const RATE_LIMIT_WINDOW_SECONDS = 30 * 60; // 30 minutes
const RATE_LIMIT_MAX_REQUESTS = 3;
const DELIVERY_TIMEOUT_MS = 10_000;

function jsonResponse(
  payload: Record<string, unknown>,
  status: number,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    },
  });
}

function sanitizeText(value: string, allowNewlines: boolean): string {
  const normalized = value.replace(/\r\n?/g, '\n');
  let out = '';
  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i);
    if (code === 10) {
      out += allowNewlines ? '\n' : ' ';
    } else if (code === 9) {
      out += ' ';
    } else if (code >= 32 && code !== 127) {
      out += normalized[i];
    }
  }
  return allowNewlines
    ? out.replace(/[^\S\n]+/g, ' ').trim()
    : out.replace(/\s+/g, ' ').trim();
}

function isSameOriginRequest(request: Request): boolean {
  const url = new URL(request.url);
  const origin = request.headers.get('Origin');
  if (origin) {
    return origin === url.origin;
  }
  const fetchSite = request.headers.get('Sec-Fetch-Site');
  if (fetchSite) {
    return fetchSite === 'same-origin';
  }
  return false;
}

async function hashIp(ip: string): Promise<string> {
  const data = new TextEncoder().encode(`hklibpc-fb:${ip}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest).slice(0, 12))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function checkRateLimit(
  env: PagesEnv,
  request: Request,
): Promise<boolean> {
  if (!env.SEATS_KV) return true;
  const ip =
    request.headers.get('CF-Connecting-IP') ??
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim();
  if (!ip) return true;

  try {
    const key = `fb:rl:${await hashIp(ip)}`;
    const raw = await env.SEATS_KV.get(key);
    const count = raw ? Number.parseInt(raw, 10) : 0;
    if (Number.isFinite(count) && count >= RATE_LIMIT_MAX_REQUESTS) {
      return false;
    }
    const nextCount = Number.isFinite(count) ? count + 1 : 1;
    await env.SEATS_KV.put(key, String(nextCount), {
      expirationTtl: RATE_LIMIT_WINDOW_SECONDS,
    });
  } catch {
    // Non-fatal: do not block valid feedback on KV hiccup
  }
  return true;
}

async function verifyTurnstile(
  secret: string,
  token: string,
  ip: string | null,
): Promise<boolean> {
  if (!token) return false;
  try {
    const form = new URLSearchParams();
    form.set('secret', secret);
    form.set('response', token);
    if (ip) form.set('remoteip', ip);

    const res = await fetch(
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
      {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
      },
    );
    if (!res.ok) return false;
    const data = (await res.json()) as { success?: boolean };
    return Boolean(data.success);
  } catch {
    return false;
  }
}

function formatFeedbackMessage(params: {
  category: FeedbackCategory;
  message: string;
  contact: string;
  locale: string;
}): string {
  const categoryLabel: Record<FeedbackCategory, string> = {
    bug: 'Bug Report',
    suggestion: 'Suggestion',
    other: 'Other',
  };
  const lines = [
    `[HKLibPC Feedback] ${categoryLabel[params.category]}`,
    `Locale: ${params.locale || 'unknown'}`,
    params.contact ? `Contact: ${params.contact}` : 'Contact: (none)',
    '',
    params.message,
  ];
  return lines.join('\n');
}

async function deliverToResend(params: {
  apiKey: string;
  from: string;
  to: string;
  subject: string;
  text: string;
}): Promise<boolean> {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: params.from,
      to: [params.to],
      subject: params.subject,
      text: params.text,
    }),
    signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
  });
  return res.ok;
}

async function deliverToDiscord(
  webhookUrl: string,
  text: string,
): Promise<boolean> {
  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      content: text.slice(0, 1900),
      allowed_mentions: { parse: [] },
    }),
    signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
  });
  return res.ok;
}

async function deliverToTelegram(
  botToken: string,
  chatId: string,
  text: string,
): Promise<boolean> {
  const res = await fetch(
    `https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: text.slice(0, 3900),
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
    },
  );
  return res.ok;
}

export async function onRequest(
  context: PagesFunctionContext,
): Promise<Response> {
  const { request, env } = context;

  if (request.method === 'GET') {
    const turnstileSiteKey =
      (env.TURNSTILE_SITE_KEY ?? env.VITE_TURNSTILE_SITE_KEY ?? '').trim();
    return jsonResponse(
      {
        turnstileSiteKey: env.TURNSTILE_SECRET_KEY ? turnstileSiteKey : '',
      },
      200,
    );
  }

  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405, {
      Allow: 'GET, POST',
    });
  }

  if (!isSameOriginRequest(request)) {
    return jsonResponse({ error: 'Forbidden origin.' }, 403);
  }

  const contentType = request.headers.get('Content-Type') ?? '';
  if (!contentType.toLowerCase().includes('application/json')) {
    return jsonResponse({ error: 'Expected application/json.' }, 415);
  }

  const contentLength = Number(request.headers.get('Content-Length') ?? '0');
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return jsonResponse({ error: 'Payload too large.' }, 413);
  }

  let bodyText: string;
  try {
    bodyText = await request.text();
  } catch {
    return jsonResponse({ error: 'Invalid request body.' }, 400);
  }

  if (new TextEncoder().encode(bodyText).byteLength > MAX_BODY_BYTES) {
    return jsonResponse({ error: 'Payload too large.' }, 413);
  }

  let body: FeedbackRequestBody;
  try {
    body = JSON.parse(bodyText) as FeedbackRequestBody;
  } catch {
    return jsonResponse({ error: 'Malformed JSON.' }, 400);
  }

  // Honeypot trap: silently accept so automated bots do not retry
  if (typeof body.website === 'string' && body.website.trim().length > 0) {
    return jsonResponse({ ok: true }, 200);
  }

  const categoryRaw =
    typeof body.category === 'string' ? body.category.trim() : '';
  const category: FeedbackCategory = VALID_CATEGORIES.has(
    categoryRaw as FeedbackCategory,
  )
    ? (categoryRaw as FeedbackCategory)
    : 'other';

  const message =
    typeof body.message === 'string' ? sanitizeText(body.message, true) : '';
  if (message.length < MIN_MESSAGE_LEN) {
    return jsonResponse(
      { error: 'Message is too short.', code: 'too_short' },
      400,
    );
  }
  if (message.length > MAX_MESSAGE_LEN) {
    return jsonResponse(
      { error: 'Message is too long.', code: 'too_long' },
      400,
    );
  }

  const contact =
    typeof body.contact === 'string'
      ? sanitizeText(body.contact, false).slice(0, MAX_CONTACT_LEN)
      : '';
  const locale =
    body.locale === 'en' || body.locale === 'zh-HK' ? body.locale : 'unknown';

  if (env.TURNSTILE_SECRET_KEY) {
    const token =
      typeof body.turnstileToken === 'string'
        ? body.turnstileToken.trim()
        : '';
    const ip = request.headers.get('CF-Connecting-IP');
    const valid = await verifyTurnstile(env.TURNSTILE_SECRET_KEY, token, ip);
    if (!valid) {
      return jsonResponse(
        { error: 'Verification failed.', code: 'verification_failed' },
        400,
      );
    }
  }

  const allowed = await checkRateLimit(env, request);
  if (!allowed) {
    return jsonResponse(
      {
        error: 'Too many submissions. Please try again later.',
        code: 'rate_limited',
      },
      429,
    );
  }

  const formatted = formatFeedbackMessage({
    category,
    message,
    contact,
    locale,
  });

  const hasResend = Boolean(
    env.RESEND_API_KEY?.trim() && env.FEEDBACK_EMAIL_TO?.trim(),
  );
  const hasDiscord = Boolean(env.FEEDBACK_DISCORD_WEBHOOK_URL?.trim());
  const hasTelegram = Boolean(
    env.FEEDBACK_TELEGRAM_BOT_TOKEN?.trim() &&
      env.FEEDBACK_TELEGRAM_CHAT_ID?.trim(),
  );

  if (!hasResend && !hasDiscord && !hasTelegram) {
    const host = new URL(request.url).hostname;
    if (host === 'localhost' || host === '127.0.0.1') {
      console.info('[api/feedback] Local dev feedback received:\n' + formatted);
      return jsonResponse({ ok: true }, 200);
    }
    return jsonResponse(
      { error: 'Feedback service is temporarily unavailable.' },
      503,
    );
  }

  try {
    const deliveries: Promise<boolean>[] = [];
    if (hasResend) {
      const subjectMap: Record<FeedbackCategory, string> = {
        bug: '[HKLibPC] Bug Report',
        suggestion: '[HKLibPC] Suggestion',
        other: '[HKLibPC] Feedback',
      };
      deliveries.push(
        deliverToResend({
          apiKey: env.RESEND_API_KEY!.trim(),
          from:
            env.FEEDBACK_EMAIL_FROM?.trim() ||
            'HKLibPC <onboarding@resend.dev>',
          to: env.FEEDBACK_EMAIL_TO!.trim(),
          subject: subjectMap[category],
          text: formatted,
        }),
      );
    }
    if (hasDiscord) {
      deliveries.push(
        deliverToDiscord(env.FEEDBACK_DISCORD_WEBHOOK_URL!.trim(), formatted),
      );
    }
    if (hasTelegram) {
      deliveries.push(
        deliverToTelegram(
          env.FEEDBACK_TELEGRAM_BOT_TOKEN!.trim(),
          env.FEEDBACK_TELEGRAM_CHAT_ID!.trim(),
          formatted,
        ),
      );
    }

    const results = await Promise.all(deliveries);
    if (!results.some(Boolean)) {
      return jsonResponse({ error: 'Failed to deliver feedback.' }, 502);
    }

    return jsonResponse({ ok: true }, 200);
  } catch (err) {
    console.error('[api/feedback] Delivery error:', err);
    return jsonResponse({ error: 'Failed to deliver feedback.' }, 502);
  }
}
