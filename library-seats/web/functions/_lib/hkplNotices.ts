import type { PagesEnv, SystemNotice } from './types';

interface NoticeScheduleSegment {
  startDay: number;
  endDay: number;
  /** Optional HH:MM (HKT) start/end times for system maintenance windows */
  startTimeHm?: string;
  endTimeHm?: string;
  /** Exact UTC ms when maintenance ends (used to hide immediately once finished) */
  endUtcMs?: number;
}

interface StoredSystemNotice {
  id: string;
  baseTitle: string;
  baseTitleZh: string;
  url: string;
  urlZh: string;
  segments: NoticeScheduleSegment[];
}

interface CachedNoticesSnapshot {
  fetchedAtMs: number;
  notices: StoredSystemNotice[];
}

interface RawRssItem {
  slug: string;
  title: string;
  url: string;
}

export type NoticeCacheStatus =
  | 'HIT-MEM'
  | 'HIT-KV'
  | 'MISS-LIVE'
  | 'STALE-FALLBACK';

export interface NoticesPayloadResult {
  notices: SystemNotice[];
  cacheStatus: NoticeCacheStatus;
}

const RSS_URL_EN = 'https://www.hkpl.gov.hk/en/library-notices/rss.xml';
const RSS_URL_ZH = 'https://www.hkpl.gov.hk/tc/library-notices/rss.xml';
const NOTICES_KV_KEY = 'notices:v3';
const NOTICES_TTL_MS = 30 * 60 * 1000; // 30 minutes
const NOTICES_KV_EXPIRATION_SECONDS = 7 * 24 * 60 * 60;
const FETCH_TIMEOUT_MS = 15_000;
const HK_OFFSET_MS = 8 * 60 * 60 * 1000;
const MS_PER_DAY = 86_400_000;
const ADVANCE_DAYS = 3;

const SYSTEM_OR_HOLIDAY_ZH =
  /(系統維護|電腦維護|系統暫停|電腦預約|電腦設施|公眾假期|節日.*開放時間|特別開放時間)/;
const SYSTEM_OR_HOLIDAY_EN =
  /(maintenance of library system|system maintenance|library system|computer\s+(booking|facilit|system|maintenance)|public holiday|festive day|special opening hours)/i;
const SYSTEM_OR_HOLIDAY_SLUG = /(ngils_suspension|maintenance|ohph)/i;

const HOLIDAY_ZH = /(公眾假期|節日.*開放時間|特別開放時間)/;
const HOLIDAY_EN = /(public holiday|festive day|special opening hours)/i;
const HOLIDAY_SLUG = /ohph/i;

const EXCLUDED_BRANCH_ZH = /(流動圖書館|自助圖書站|公共圖書館)/;
const EXCLUDED_BRANCH_EN =
  /(mobile library|self-service library station|public library\b)/i;

const EN_MONTH_MAP: Record<string, number> = {
  january: 1,
  jan: 1,
  february: 2,
  feb: 2,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  may: 5,
  june: 6,
  jun: 6,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sep: 9,
  sept: 9,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
};

let memoryNotices: CachedNoticesSnapshot | null = null;

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec: string) =>
      String.fromCodePoint(Number.parseInt(dec, 10)),
    )
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeHkplUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const resolved = trimmed.startsWith('/')
      ? new URL(trimmed, 'https://www.hkpl.gov.hk')
      : new URL(trimmed.replace(/^http:\/\//i, 'https://'));
    if (
      resolved.protocol !== 'https:' ||
      resolved.hostname.toLowerCase() !== 'www.hkpl.gov.hk'
    ) {
      return null;
    }
    return resolved.toString();
  } catch {
    return null;
  }
}

function extractSlug(url: string): string {
  try {
    const pathname = new URL(url).pathname;
    const last = pathname.split('/').filter(Boolean).pop() ?? '';
    return last.toLowerCase();
  } catch {
    return '';
  }
}

function parseRssXml(xml: string): RawRssItem[] {
  const items: RawRssItem[] = [];
  const itemRegex = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;

  while ((match = itemRegex.exec(xml)) !== null) {
    const block = match[1];
    const titleMatch = block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const linkMatch = block.match(/<link\b[^>]*>([\s\S]*?)<\/link>/i);
    if (!titleMatch || !linkMatch) continue;

    const title = decodeHtmlEntities(titleMatch[1]);
    const url = normalizeHkplUrl(decodeHtmlEntities(linkMatch[1]));
    if (!title || !url) continue;

    const slug = extractSlug(url);
    if (!slug) continue;

    items.push({ slug, title, url });
  }

  return items;
}

function toDayNumber(year: number, month: number, day: number): number | null {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    year < 2020 ||
    year > 2100 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return null;
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return Math.floor(probe.getTime() / MS_PER_DAY);
}

function getHkTodayDayNumber(nowUtcMs: number): number {
  const hk = new Date(nowUtcMs + HK_OFFSET_MS);
  return Math.floor(
    Date.UTC(hk.getUTCFullYear(), hk.getUTCMonth(), hk.getUTCDate()) / MS_PER_DAY,
  );
}

function formatDayDmy(dayNum: number): string {
  const d = new Date(dayNum * MS_PER_DAY);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function formatDayIso(dayNum: number): string {
  const d = new Date(dayNum * MS_PER_DAY);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function parseDateSegment(segment: string): NoticeScheduleSegment | null {
  const clean = segment.trim();
  if (!clean) return null;

  // 1. Full range: DD.MM.YYYY - DD.MM.YYYY (or /)
  const fullRange = clean.match(
    /^(\d{1,2})[./](\d{1,2})[./](\d{4})\s*(?:-|–|—|至|to)\s*(\d{1,2})[./](\d{1,2})[./](\d{4})$/i,
  );
  if (fullRange) {
    const startDay = toDayNumber(
      Number(fullRange[3]),
      Number(fullRange[2]),
      Number(fullRange[1]),
    );
    const endDay = toDayNumber(
      Number(fullRange[6]),
      Number(fullRange[5]),
      Number(fullRange[4]),
    );
    if (startDay !== null && endDay !== null && endDay >= startDay) {
      return { startDay, endDay };
    }
  }

  // 2. Same-month range: DD - DD.MM.YYYY
  const sameMonthRange = clean.match(
    /^(\d{1,2})\s*(?:-|–|—|至|to)\s*(\d{1,2})[./](\d{1,2})[./](\d{4})$/i,
  );
  if (sameMonthRange) {
    const year = Number(sameMonthRange[4]);
    const month = Number(sameMonthRange[3]);
    const startDay = toDayNumber(year, month, Number(sameMonthRange[1]));
    const endDay = toDayNumber(year, month, Number(sameMonthRange[2]));
    if (startDay !== null && endDay !== null && endDay >= startDay) {
      return { startDay, endDay };
    }
  }

  // 3. Same-year (or year-crossing) day+month range: DD.MM - DD.MM.YYYY
  const dmRange = clean.match(
    /^(\d{1,2})[./](\d{1,2})\s*(?:-|–|—|至|to)\s*(\d{1,2})[./](\d{1,2})[./](\d{4})$/i,
  );
  if (dmRange) {
    const endYear = Number(dmRange[5]);
    const startMonth = Number(dmRange[2]);
    const endMonth = Number(dmRange[4]);
    const startYear = startMonth > endMonth ? endYear - 1 : endYear;
    const startDay = toDayNumber(startYear, startMonth, Number(dmRange[1]));
    const endDay = toDayNumber(endYear, endMonth, Number(dmRange[3]));
    if (startDay !== null && endDay !== null && endDay >= startDay) {
      return { startDay, endDay };
    }
  }

  // 4. Single date: DD.MM.YYYY
  const singleDate = clean.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
  if (singleDate) {
    const day = toDayNumber(
      Number(singleDate[3]),
      Number(singleDate[2]),
      Number(singleDate[1]),
    );
    if (day !== null) {
      return { startDay: day, endDay: day };
    }
  }

  return null;
}

function extractDateSegments(title: string): NoticeScheduleSegment[] {
  const segments: NoticeScheduleSegment[] = [];
  const bracketRegex = /[[［]([^\]］]+)[\]］]/g;
  let match: RegExpExecArray | null;

  while ((match = bracketRegex.exec(title)) !== null) {
    const inner = match[1];
    for (const part of inner.split(/[;；,、]/)) {
      const parsed = parseDateSegment(part);
      if (parsed) {
        segments.push(parsed);
      }
    }
  }

  return segments;
}

function cleanBaseTitle(title: string): string {
  return title
    .replace(/^\(\d{1,2}[./]\d{1,2}[./]\d{4}\)\s*/, '')
    .replace(/\s*[[［][^\]］]+[\]］]\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isSystemOrHolidayNotice(
  slug: string,
  titleEn: string,
  titleZh: string,
): boolean {
  if (EXCLUDED_BRANCH_ZH.test(titleZh) || EXCLUDED_BRANCH_EN.test(titleEn)) {
    return false;
  }

  return (
    SYSTEM_OR_HOLIDAY_ZH.test(titleZh) ||
    SYSTEM_OR_HOLIDAY_EN.test(titleEn) ||
    SYSTEM_OR_HOLIDAY_SLUG.test(slug)
  );
}

function isHolidayNotice(
  slug: string,
  titleEn: string,
  titleZh: string,
): boolean {
  return (
    HOLIDAY_ZH.test(titleZh) ||
    HOLIDAY_EN.test(titleEn) ||
    HOLIDAY_SLUG.test(slug)
  );
}

function parse12hToHm(
  hourRaw: string,
  minRaw: string | undefined,
  ampmRaw: string,
): { hm: string; hour24: number; minute: number } | null {
  const h = Number.parseInt(hourRaw, 10);
  const m = minRaw ? Number.parseInt(minRaw, 10) : 0;
  if (Number.isNaN(h) || Number.isNaN(m) || h < 0 || h > 12 || m < 0 || m > 59) {
    return null;
  }
  const isPm = ampmRaw.toLowerCase().startsWith('p');
  const hour24 = isPm ? (h === 12 ? 12 : h + 12) : h === 12 ? 0 : h;
  return {
    hm: `${String(hour24).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
    hour24,
    minute: m,
  };
}

function stripHtmlToPlainText(html: string): string {
  const withoutHotNews = html.replace(
    /<div\b[^>]*id=["']hot_news["'][^>]*>[\s\S]*?<\/script>/gi,
    ' ',
  );
  const withoutScripts = withoutHotNews.replace(
    /<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>/gi,
    ' ',
  );
  return decodeHtmlEntities(withoutScripts.replace(/<[^>]+>/g, ' '));
}

function extractMaintenanceWindowFromHtml(
  htmlEn: string,
): NoticeScheduleSegment | null {
  const text = stripHtmlToPlainText(htmlEn);

  // Pattern 1: "from 0:30 a.m. on 25 December 2026 to 7:00 a.m. on 27 December 2026"
  const crossDay = text.match(
    /from\s+(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\s+on\s+(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})\s+to\s+(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\s+on\s+(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/i,
  );
  if (crossDay) {
    const startTime = parse12hToHm(crossDay[1], crossDay[2], crossDay[3]);
    const startMonth = EN_MONTH_MAP[crossDay[5].toLowerCase()];
    const startDay = startMonth
      ? toDayNumber(Number(crossDay[6]), startMonth, Number(crossDay[4]))
      : null;
    const endTime = parse12hToHm(crossDay[7], crossDay[8], crossDay[9]);
    const endMonth = EN_MONTH_MAP[crossDay[11].toLowerCase()];
    const endDay = endMonth
      ? toDayNumber(Number(crossDay[12]), endMonth, Number(crossDay[10]))
      : null;

    if (
      startTime &&
      endTime &&
      startDay !== null &&
      endDay !== null &&
      endDay >= startDay
    ) {
      const endUtcMs =
        endDay * MS_PER_DAY +
        (endTime.hour24 * 60 + endTime.minute) * 60_000 -
        HK_OFFSET_MS;
      return {
        startDay,
        endDay,
        startTimeHm: startTime.hm,
        endTimeHm: endTime.hm,
        endUtcMs,
      };
    }
  }

  // Pattern 2: same-day "from 0:30 a.m. to 7:00 a.m. on 1 January 2027"
  const sameDay = text.match(
    /from\s+(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\s+to\s+(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\s+on\s+(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/i,
  );
  if (sameDay) {
    const startTime = parse12hToHm(sameDay[1], sameDay[2], sameDay[3]);
    const endTime = parse12hToHm(sameDay[4], sameDay[5], sameDay[6]);
    const month = EN_MONTH_MAP[sameDay[8].toLowerCase()];
    const day = month
      ? toDayNumber(Number(sameDay[9]), month, Number(sameDay[7]))
      : null;
    if (startTime && endTime && day !== null) {
      const endUtcMs =
        day * MS_PER_DAY +
        (endTime.hour24 * 60 + endTime.minute) * 60_000 -
        HK_OFFSET_MS;
      return {
        startDay: day,
        endDay: day,
        startTimeHm: startTime.hm,
        endTimeHm: endTime.hm,
        endUtcMs,
      };
    }
  }

  return null;
}

function formatSegmentDatePart(seg: NoticeScheduleSegment): string {
  if (seg.startDay === seg.endDay) {
    if (seg.startTimeHm && seg.endTimeHm) {
      return `[${formatDayDmy(seg.startDay)} ${seg.startTimeHm} - ${seg.endTimeHm}]`;
    }
    return `[${formatDayDmy(seg.startDay)}]`;
  }

  if (seg.startTimeHm && seg.endTimeHm) {
    return `[${formatDayDmy(seg.startDay)} ${seg.startTimeHm} - ${formatDayDmy(seg.endDay)} ${seg.endTimeHm}]`;
  }
  return `[${formatDayDmy(seg.startDay)} - ${formatDayDmy(seg.endDay)}]`;
}

function filterActiveNotices(
  stored: StoredSystemNotice[],
  nowUtcMs: number,
): SystemNotice[] {
  const todayHk = getHkTodayDayNumber(nowUtcMs);
  const active: Array<{ notice: SystemNotice; startDay: number }> = [];

  for (const item of stored) {
    const activeSegments = item.segments.filter((seg) => {
      if (todayHk < seg.startDay - ADVANCE_DAYS || todayHk > seg.endDay) {
        return false;
      }
      if (seg.endUtcMs !== undefined && nowUtcMs > seg.endUtcMs) {
        return false;
      }
      return true;
    });
    if (activeSegments.length === 0) continue;

    activeSegments.sort((a, b) => a.startDay - b.startDay);
    const first = activeSegments[0];
    const datePart =
      activeSegments.length === 1
        ? formatSegmentDatePart(first)
        : `[${activeSegments
            .map((s) =>
              s.startDay === s.endDay
                ? formatDayDmy(s.startDay)
                : `${formatDayDmy(s.startDay)} - ${formatDayDmy(s.endDay)}`,
            )
            .join('; ')}]`;
    const maxEnd = Math.max(...activeSegments.map((s) => s.endDay));

    active.push({
      startDay: first.startDay,
      notice: {
        id: item.id,
        title: `${item.baseTitle} ${datePart}`,
        titleZh: `${item.baseTitleZh} ${datePart}`,
        url: item.url,
        urlZh: item.urlZh,
        startDate: formatDayIso(first.startDay),
        endDate: formatDayIso(maxEnd),
      },
    });
  }

  active.sort((a, b) => a.startDay - b.startDay);
  return active.map((entry) => entry.notice);
}

async function fetchText(url: string, accept: string): Promise<string> {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'HKLibPC-StudyApp/1.0',
      Accept: accept,
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`HKPL (${url}) returned HTTP ${res.status}`);
  }
  return res.text();
}

async function fetchRssFeed(url: string): Promise<RawRssItem[]> {
  const xml = await fetchText(
    url,
    'application/rss+xml, application/xml, text/xml',
  );
  return parseRssXml(xml);
}

async function enrichMaintenanceSegments(
  enUrl: string | undefined,
  rssSegments: NoticeScheduleSegment[],
): Promise<NoticeScheduleSegment[]> {
  if (!enUrl) return rssSegments;
  try {
    const html = await fetchText(enUrl, 'text/html');
    const maintWindow = extractMaintenanceWindowFromHtml(html);
    if (maintWindow) {
      return [maintWindow];
    }
  } catch {
    // Non-fatal: fall back to RSS bracket segments
  }
  return rssSegments;
}

async function fetchFreshNoticesSnapshot(
  env: PagesEnv,
  nowUtcMs: number,
): Promise<CachedNoticesSnapshot> {
  const [zhItems, enItems] = await Promise.all([
    fetchRssFeed(RSS_URL_ZH),
    fetchRssFeed(RSS_URL_EN).catch(() => [] as RawRssItem[]),
  ]);

  const enBySlug = new Map<string, RawRssItem>();
  for (const item of enItems) {
    if (!enBySlug.has(item.slug)) {
      enBySlug.set(item.slug, item);
    }
  }

  const seenSlugs = new Set<string>();
  const candidates: Array<{
    zh: RawRssItem;
    en: RawRssItem | undefined;
    holiday: boolean;
    rssSegments: NoticeScheduleSegment[];
  }> = [];

  for (const zh of zhItems) {
    if (seenSlugs.has(zh.slug)) continue;
    seenSlugs.add(zh.slug);

    const en = enBySlug.get(zh.slug);
    const titleEn = en?.title ?? zh.title;
    const titleZh = zh.title;

    if (!isSystemOrHolidayNotice(zh.slug, titleEn, titleZh)) {
      continue;
    }

    const segments = extractDateSegments(titleZh);
    const rssSegments =
      segments.length > 0 ? segments : extractDateSegments(titleEn);
    if (rssSegments.length === 0) {
      continue;
    }

    candidates.push({
      zh,
      en,
      holiday: isHolidayNotice(zh.slug, titleEn, titleZh),
      rssSegments,
    });
  }

  const enriched = await Promise.all(
    candidates.map(async ({ zh, en, holiday, rssSegments }) => {
      const baseTitleZh = cleanBaseTitle(zh.title);
      const baseTitleEn = cleanBaseTitle(en?.title ?? zh.title);
      const segments = holiday
        ? rssSegments
        : await enrichMaintenanceSegments(en?.url, rssSegments);
      return {
        id: zh.slug,
        baseTitle: baseTitleEn || baseTitleZh,
        baseTitleZh: baseTitleZh || baseTitleEn,
        url: en?.url ?? zh.url,
        urlZh: zh.url,
        segments,
      } satisfies StoredSystemNotice;
    }),
  );

  const notices = enriched.filter((n) => n.baseTitle || n.baseTitleZh);

  const snapshot: CachedNoticesSnapshot = {
    fetchedAtMs: nowUtcMs,
    notices,
  };

  memoryNotices = snapshot;

  if (env.SEATS_KV) {
    try {
      await env.SEATS_KV.put(NOTICES_KV_KEY, JSON.stringify(snapshot), {
        expirationTtl: NOTICES_KV_EXPIRATION_SECONDS,
      });
    } catch {
      // Non-fatal
    }
  }

  return snapshot;
}

function isFreshSnapshot(
  snapshot: CachedNoticesSnapshot | null,
  nowUtcMs: number,
): boolean {
  if (!snapshot) return false;
  const ageMs = nowUtcMs - snapshot.fetchedAtMs;
  return ageMs < NOTICES_TTL_MS;
}

export async function getNoticesPayload(
  env: PagesEnv,
  nowUtcMs: number,
): Promise<NoticesPayloadResult> {
  let snapshot: CachedNoticesSnapshot | null = null;
  let cacheStatus: NoticeCacheStatus = 'MISS-LIVE';
  let staleCandidate: CachedNoticesSnapshot | null = memoryNotices;

  const mem = memoryNotices;
  if (mem && isFreshSnapshot(mem, nowUtcMs)) {
    snapshot = mem;
    cacheStatus = 'HIT-MEM';
  } else {
    if (env.SEATS_KV) {
      try {
        const kvSnapshot = await env.SEATS_KV.get<CachedNoticesSnapshot>(
          NOTICES_KV_KEY,
          'json',
        );
        if (kvSnapshot && Array.isArray(kvSnapshot.notices)) {
          staleCandidate =
            !staleCandidate || kvSnapshot.fetchedAtMs > staleCandidate.fetchedAtMs
              ? kvSnapshot
              : staleCandidate;
          if (isFreshSnapshot(kvSnapshot, nowUtcMs)) {
            memoryNotices = kvSnapshot;
            snapshot = kvSnapshot;
            cacheStatus = 'HIT-KV';
          }
        }
      } catch {
        // Proceed to live fetch
      }
    }

    if (!snapshot) {
      try {
        snapshot = await fetchFreshNoticesSnapshot(env, nowUtcMs);
        cacheStatus = 'MISS-LIVE';
      } catch {
        if (staleCandidate) {
          snapshot = staleCandidate;
          cacheStatus = 'STALE-FALLBACK';
        } else {
          return { notices: [], cacheStatus: 'STALE-FALLBACK' };
        }
      }
    }
  }

  return {
    notices: filterActiveNotices(snapshot.notices, nowUtcMs),
    cacheStatus,
  };
}
