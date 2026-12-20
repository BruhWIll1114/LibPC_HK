import type { OpeningHourEntry, PagesEnv } from './types';

interface TimeRange {
  openMin: number;
  closeMin: number;
}

interface SerializedSchedule {
  /** Indexed by: 0=Mon, 1=Tue, 2=Wed, 3=Thu, 4=Fri, 5=Sat, 6=Sun, 7=PublicHoliday */
  days: TimeRange[][];
  isCentralLibrary: boolean;
}

export interface HoursBundle {
  refreshedAtMs: number;
  schedules: Record<string, SerializedSchedule>;
  /** Dates in YYYY-MM-DD format */
  holidays: string[];
}

interface HolidayEvent {
  dtstart?: unknown[];
}

interface HolidayCalendar {
  vevent?: HolidayEvent[];
}

interface HolidayJson {
  vcalendar?: HolidayCalendar[];
}

const HOURS_URLS = [
  'https://www.hkpl.gov.hk/en/locations/opening-hours.html',
  'https://www.hkpl.gov.hk/en/locations/opening-hours-02.html',
] as const;

const HOLIDAYS_URL = 'https://www.1823.gov.hk/common/ical/en.json';
const HOURS_KV_KEY = 'hours:v1';
const HOURS_TTL_MS = 12 * 60 * 60 * 1000;
const HOURS_KV_EXPIRATION_SECONDS = 7 * 24 * 60 * 60;
const FETCH_TIMEOUT_MS = 15_000;
const HK_OFFSET_MS = 8 * 60 * 60 * 1000;

const DAY_NAMES_EN = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

const DAY_NAMES_ZH = [
  '星期一',
  '星期二',
  '星期三',
  '星期四',
  '星期五',
  '星期六',
  '星期日',
] as const;

const EMPTY_HOURS_BUNDLE: HoursBundle = {
  refreshedAtMs: 0,
  schedules: {},
  holidays: [],
};

let memoryHours: HoursBundle | null = null;
let inFlightHours: Promise<HoursBundle> | null = null;

function isFreshHours(bundle: HoursBundle | null, nowUtcMs: number): boolean {
  if (!bundle) return false;
  if (Object.keys(bundle.schedules).length === 0) return false;
  return nowUtcMs - bundle.refreshedAtMs < HOURS_TTL_MS;
}

export async function getHoursBundle(
  env: PagesEnv,
  nowUtcMs: number,
): Promise<HoursBundle> {
  if (isFreshHours(memoryHours, nowUtcMs)) {
    return memoryHours as HoursBundle;
  }

  let kvCandidate: HoursBundle | null = null;
  if (env.SEATS_KV) {
    try {
      kvCandidate = await env.SEATS_KV.get<HoursBundle>(HOURS_KV_KEY, 'json');
      if (isFreshHours(kvCandidate, nowUtcMs)) {
        memoryHours = kvCandidate;
        return kvCandidate as HoursBundle;
      }
    } catch {
      // Proceed to live fetch if KV read fails
    }
  }

  if (!inFlightHours) {
    inFlightHours = fetchFreshHoursBundle(env, kvCandidate ?? memoryHours)
      .then((bundle) => {
        if (Object.keys(bundle.schedules).length > 0) {
          memoryHours = bundle;
        }
        return bundle;
      })
      .finally(() => {
        inFlightHours = null;
      });
  }

  return inFlightHours;
}

async function fetchFreshHoursBundle(
  env: PagesEnv,
  fallback: HoursBundle | null,
): Promise<HoursBundle> {
  const merged: Record<string, SerializedSchedule> = {};

  await Promise.all(
    HOURS_URLS.map(async (url) => {
      try {
        const res = await fetch(url, {
          headers: { 'User-Agent': 'HKLibPC-StudyApp/1.0' },
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (!res.ok) return;
        const html = await res.text();
        Object.assign(merged, parseHoursPage(html));
      } catch {
        // Ignore individual page failure and fall back if needed
      }
    }),
  );

  const fetchedHolidays = await fetchHolidays();

  const schedules =
    Object.keys(merged).length > 0 ? merged : (fallback?.schedules ?? {});
  const holidays = fetchedHolidays ?? fallback?.holidays ?? [];

  const bundle: HoursBundle = {
    refreshedAtMs: Object.keys(schedules).length > 0 ? Date.now() : 0,
    schedules,
    holidays,
  };

  if (env.SEATS_KV && Object.keys(merged).length > 0) {
    try {
      await env.SEATS_KV.put(HOURS_KV_KEY, JSON.stringify(bundle), {
        expirationTtl: HOURS_KV_EXPIRATION_SECONDS,
      });
    } catch {
      // Non-fatal; in-memory cache still holds fresh data
    }
  }

  return Object.keys(schedules).length > 0 ? bundle : EMPTY_HOURS_BUNDLE;
}

async function fetchHolidays(): Promise<string[] | null> {
  try {
    const res = await fetch(HOLIDAYS_URL, {
      headers: {
        'User-Agent': 'HKLibPC-StudyApp/1.0',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return null;

    const doc = (await res.json()) as HolidayJson;
    const events = doc.vcalendar?.[0]?.vevent;
    if (!Array.isArray(events)) return [];

    const dates: string[] = [];
    for (const ev of events) {
      const raw = ev.dtstart?.[0];
      if (typeof raw === 'string' && /^\d{8}/.test(raw)) {
        dates.push(`${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`);
      }
    }
    return dates;
  } catch {
    return null;
  }
}

export function normalizeLibraryKey(name: string | null | undefined): string {
  if (!name) return '';
  return name
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .replace(/\s*(?:public\s+)?library$/i, '')
    .trim();
}

export function getClosingAtHk(
  bundle: HoursBundle,
  libraryDisplayName: string,
  isOpen: boolean,
  nowUtcMs: number,
): string | null {
  if (!isOpen) return null;
  const key = normalizeLibraryKey(libraryDisplayName);
  const schedule = bundle.schedules[key];
  if (!schedule) return null;

  const hkDate = new Date(nowUtcMs + HK_OFFSET_MS);
  const year = hkDate.getUTCFullYear();
  const month = hkDate.getUTCMonth() + 1;
  const day = hkDate.getUTCDate();
  const dayOfWeek = hkDate.getUTCDay(); // 0=Sun..6=Sat
  const nowMin = hkDate.getUTCHours() * 60 + hkDate.getUTCMinutes();
  const todayIso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const isHoliday = bundle.holidays.includes(todayIso);

  const dayIndex = isHoliday ? 7 : dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  const blocks = schedule.days[dayIndex];
  if (!blocks || blocks.length === 0) return null;

  // Fixed-date eves (Dec 24, Dec 31): libraries close at 5:00 pm
  // (except non-HKCL on Sunday/PH, which follow Sunday/PH hours per HKPL notice).
  const isFixedEve = (month === 12 && day === 24) || (month === 12 && day === 31);
  const applyEveCap =
    isFixedEve && (schedule.isCentralLibrary || (!isHoliday && dayOfWeek !== 0));
  const eveCapMin = 17 * 60;

  for (const block of blocks) {
    const effectiveClose =
      applyEveCap && block.closeMin > eveCapMin ? eveCapMin : block.closeMin;
    if (effectiveClose <= block.openMin) continue;
    if (nowMin < effectiveClose) {
      const hh = String(Math.floor(effectiveClose / 60)).padStart(2, '0');
      const mm = String(effectiveClose % 60).padStart(2, '0');
      return `${todayIso}T${hh}:${mm}:00`;
    }
  }

  return null;
}

export function getOpeningHours(
  bundle: HoursBundle,
  libraryDisplayName: string,
): OpeningHourEntry[] {
  const key = normalizeLibraryKey(libraryDisplayName);
  const schedule = bundle.schedules[key];
  if (!schedule) return [];
  return formatOpeningHours(schedule);
}

function formatOpeningHours(schedule: SerializedSchedule): OpeningHourEntry[] {
  const runs: Array<{ start: number; end: number; blocks: TimeRange[] }> = [];

  for (let d = 0; d < 7; d++) {
    const blocks = schedule.days[d] ?? [];
    if (runs.length > 0 && sameBlocks(runs[runs.length - 1].blocks, blocks)) {
      runs[runs.length - 1].end = d;
    } else {
      runs.push({ start: d, end: d, blocks });
    }
  }

  const phBlocks = schedule.days[7] ?? [];
  let mergedPhIntoSunday = false;
  const entries: OpeningHourEntry[] = [];

  for (let i = 0; i < runs.length; i++) {
    const { start, end, blocks } = runs[i];
    const isLastSundayOnly = i === runs.length - 1 && start === 6 && end === 6;

    let dayEn: string;
    let dayZh: string;
    if (isLastSundayOnly && sameBlocks(blocks, phBlocks)) {
      mergedPhIntoSunday = true;
      dayEn = 'Sunday & Public Holidays';
      dayZh = '星期日及公眾假期';
    } else if (start === end) {
      dayEn = DAY_NAMES_EN[start];
      dayZh = DAY_NAMES_ZH[start];
    } else {
      dayEn = `${DAY_NAMES_EN[start]} - ${DAY_NAMES_EN[end]}`;
      dayZh = `${DAY_NAMES_ZH[start]}至${DAY_NAMES_ZH[end]}`;
    }

    entries.push({
      dayLabel: dayEn,
      dayLabelZh: dayZh,
      timeText: formatBlocksEn(blocks),
      timeTextZh: formatBlocksZh(blocks),
    });
  }

  if (!mergedPhIntoSunday) {
    entries.push({
      dayLabel: 'Public Holidays',
      dayLabelZh: '公眾假期',
      timeText: formatBlocksEn(phBlocks),
      timeTextZh: formatBlocksZh(phBlocks),
    });
  }

  return entries;
}

function sameBlocks(a: TimeRange[], b: TimeRange[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].openMin !== b[i].openMin || a[i].closeMin !== b[i].closeMin) {
      return false;
    }
  }
  return true;
}

function formatBlocksZh(blocks: TimeRange[]): string {
  if (blocks.length === 0) return '休館';
  return blocks
    .map((b) => `${formatTimeZh(b.openMin)} - ${formatTimeZh(b.closeMin)}`)
    .join('、');
}

function formatBlocksEn(blocks: TimeRange[]): string {
  if (blocks.length === 0) return 'Closed';
  return blocks
    .map((b) => `${formatTimeEn(b.openMin)} - ${formatTimeEn(b.closeMin)}`)
    .join(', ');
}

function formatTimeZh(totalMin: number): string {
  const hour = Math.floor(totalMin / 60);
  const minute = totalMin % 60;
  const mm = String(minute).padStart(2, '0');
  if (hour === 12 && minute === 0) return '中午 12:00';
  if (hour < 12) return `上午 ${String(hour).padStart(2, '0')}:${mm}`;
  const h12 = hour === 12 ? 12 : hour - 12;
  return `下午 ${String(h12).padStart(2, '0')}:${mm}`;
}

function formatTimeEn(totalMin: number): string {
  const hour = Math.floor(totalMin / 60);
  const minute = totalMin % 60;
  const mm = String(minute).padStart(2, '0');
  if (hour === 12 && minute === 0) return '12:00 noon';
  if (hour === 0) return `12:${mm} am`;
  if (hour < 12) return `${hour}:${mm} am`;
  const h12 = hour === 12 ? 12 : hour - 12;
  return `${h12}:${mm} pm`;
}

function parseHoursPage(html: string): Record<string, SerializedSchedule> {
  const result: Record<string, SerializedSchedule> = {};
  const tableMatches = html.matchAll(/<table[\s\S]*?<\/table>/gi);

  for (const tableMatch of tableMatches) {
    const tableHtml = tableMatch[0];
    if (!/MONDAY/i.test(tableHtml) || !/SUNDAY/i.test(tableHtml)) {
      continue;
    }

    const grid: Array<Array<{ rawHtml: string; text: string } | null>> = [];
    let rowIndex = 0;

    for (const rowMatch of tableHtml.matchAll(/<tr[\s\S]*?<\/tr>/gi)) {
      ensureRow(grid, rowIndex, 9);
      let colIndex = 0;

      for (const cellMatch of rowMatch[0].matchAll(
        /<t[hd]([^>]*)>([\s\S]*?)<\/t[hd]>/gi,
      )) {
        while (colIndex < 9 && grid[rowIndex][colIndex] !== null) {
          colIndex++;
        }
        if (colIndex >= 9) break;

        const attrs = cellMatch[1];
        const rawHtml = cellMatch[2];
        const text = cleanText(rawHtml);
        const colspan = parseSpan(attrs, /colspan\s*=\s*["']?(\d+)/i);
        const rowspan = parseSpan(attrs, /rowspan\s*=\s*["']?(\d+)/i);

        for (let r = 0; r < rowspan; r++) {
          ensureRow(grid, rowIndex + r, 9);
          for (let c = 0; c < colspan && colIndex + c < 9; c++) {
            grid[rowIndex + r][colIndex + c] = { rawHtml, text };
          }
        }

        colIndex += colspan;
      }

      rowIndex++;
    }

    for (const row of grid) {
      const header = row[0];
      if (!header || !header.text.trim()) continue;
      if (
        /Major|Small libraries|Self-service Library Stations/i.test(header.text)
      ) {
        continue;
      }

      const links = Array.from(
        header.rawHtml.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi),
      );
      if (links.length === 0) continue;

      if (row[1]?.text && /24 hours/i.test(row[1].text)) {
        continue;
      }

      const days: TimeRange[][] = [];
      let hasAnyBlock = false;
      for (let d = 0; d < 8; d++) {
        const blocks = parseTimeRanges(row[d + 1]?.text ?? '');
        days.push(blocks);
        if (blocks.length > 0) hasAnyBlock = true;
      }

      if (!hasAnyBlock) continue;

      for (const link of links) {
        const rawName = cleanText(link[1]).replace(/\*/g, '').trim();
        const key = normalizeLibraryKey(rawName);
        if (!key) continue;

        result[key] = {
          days,
          isCentralLibrary: key === 'hong kong central',
        };
      }
    }
  }

  return result;
}

function parseTimeRanges(text: string): TimeRange[] {
  if (!text.trim() || /Closed/i.test(text)) return [];

  const list: TimeRange[] = [];
  const regex =
    /(\d{1,2}):(\d{2})\s*(a\.?m\.?|p\.?m\.?|noon)\s*[-–—]\s*(\d{1,2}):(\d{2})\s*(a\.?m\.?|p\.?m\.?|noon)/gi;

  for (const m of text.matchAll(regex)) {
    const openMin = parseTimeMinutes(m[1], m[2], m[3]);
    const closeMin = parseTimeMinutes(m[4], m[5], m[6]);
    if (openMin !== null && closeMin !== null && closeMin > openMin) {
      list.push({ openMin, closeMin });
    }
  }

  list.sort((a, b) => a.openMin - b.openMin);
  return list;
}

function parseTimeMinutes(
  hourStr: string,
  minStr: string,
  meridiem: string,
): number | null {
  let h = Number.parseInt(hourStr, 10);
  const m = Number.parseInt(minStr, 10);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;

  const mer = meridiem.toLowerCase().replace(/\./g, '');
  if (mer === 'noon') {
    h = 12;
  } else if (mer === 'pm' && h < 12) {
    h += 12;
  } else if (mer === 'am' && h === 12) {
    h = 0;
  }

  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

function ensureRow(
  grid: Array<Array<{ rawHtml: string; text: string } | null>>,
  rowIndex: number,
  cols: number,
): void {
  while (grid.length <= rowIndex) {
    grid.push(Array.from({ length: cols }, () => null));
  }
}

function parseSpan(attrs: string, regex: RegExp): number {
  const match = attrs.match(regex);
  if (!match) return 1;
  const n = Number.parseInt(match[1], 10);
  return Number.isNaN(n) || n <= 0 ? 1 : n;
}

function cleanText(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&ndash;/gi, '–')
    .replace(/&mdash;/gi, '—')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec: string) =>
      String.fromCodePoint(Number.parseInt(dec, 10)),
    );
}
