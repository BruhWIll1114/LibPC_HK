import type { Locale } from '../i18n/translations';

const STALE_THRESHOLD_MINUTES = 15;

export function parseHkTime(value: string | null | undefined): Date | null {
  if (!value) {
    return null;
  }

  const hasOffset = /([zZ]|[+-]\d{2}:\d{2})$/.test(value);
  const normalized = hasOffset ? value : `${value}+08:00`;
  const parsed = new Date(normalized);

  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function getMinutesAgo(
  sourceUpdatedAt: string | null,
  nowMs: number = Date.now(),
): number | null {
  const updated = parseHkTime(sourceUpdatedAt);
  if (!updated) {
    return null;
  }

  return Math.max(0, Math.floor((nowMs - updated.getTime()) / 60_000));
}

export function isStale(
  sourceUpdatedAt: string | null,
  nowMs: number = Date.now(),
): boolean {
  const minutesAgo = getMinutesAgo(sourceUpdatedAt, nowMs);
  return minutesAgo === null || minutesAgo > STALE_THRESHOLD_MINUTES;
}

export function formatUpdatedAgo(
  sourceUpdatedAt: string | null,
  nowMs: number = Date.now(),
  locale: Locale = 'zh-HK',
): string {
  const minutesAgo = getMinutesAgo(sourceUpdatedAt, nowMs);
  if (minutesAgo === null) {
    return locale === 'zh-HK' ? '暫無更新時間' : 'Update time unavailable';
  }

  if (minutesAgo === 0) {
    return locale === 'zh-HK' ? '剛剛更新' : 'Updated just now';
  }

  if (locale === 'zh-HK') {
    return `${minutesAgo} 分鐘前更新`;
  }

  return `Updated ${minutesAgo} min ago`;
}

export function formatDurationUntilClosing(
  closingAt: string | null | undefined,
  nowMs: number = Date.now(),
  locale: Locale = 'zh-HK',
): string | null {
  const closing = parseHkTime(closingAt);
  if (!closing) {
    return null;
  }

  const totalMinutes = Math.ceil((closing.getTime() - nowMs) / 60_000);
  if (totalMinutes <= 0) {
    return null;
  }

  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (locale === 'zh-HK') {
    if (hours > 0 && minutes > 0) {
      return `${hours}時${minutes}分鐘`;
    }
    if (hours > 0) {
      return `${hours}小時`;
    }
    return `${minutes}分鐘`;
  }

  if (hours > 0 && minutes > 0) {
    return `${hours}h ${minutes}min`;
  }
  if (hours > 0) {
    return `${hours}h`;
  }
  return `${minutes}min`;
}

export function formatDistance(
  distanceKm: number | null | undefined,
  locale: Locale = 'zh-HK',
): string | null {
  if (distanceKm == null || Number.isNaN(distanceKm) || distanceKm < 0) {
    return null;
  }

  if (distanceKm < 1) {
    const meters = Math.round(distanceKm * 1000);
    return locale === 'zh-HK' ? `${meters}米` : `${meters} M`;
  }

  const rounded =
    distanceKm < 10 ? distanceKm.toFixed(1) : Math.round(distanceKm).toString();
  return locale === 'zh-HK' ? `${rounded}公里` : `${rounded} KM`;
}

function parseWallClockHm(
  value: string | null | undefined,
): { hour: number; minute: string } | null {
  if (!value) {
    return null;
  }

  const match = value.match(/[T ](\d{2}):(\d{2})/);
  if (!match) {
    return null;
  }

  const hour = Number.parseInt(match[1], 10);
  if (Number.isNaN(hour) || hour < 0 || hour > 23) {
    return null;
  }

  return { hour, minute: match[2] };
}

export function formatSessionRange(
  sessionStart: string | null | undefined,
  sessionEnd: string | null | undefined,
  locale: Locale = 'zh-HK',
): string | null {
  const start = parseWallClockHm(sessionStart);
  const end = parseWallClockHm(sessionEnd);
  if (!start || !end) {
    return null;
  }

  const startIsPm = start.hour >= 12;
  const endIsPm = end.hour >= 12;
  const startH12 = start.hour % 12 || 12;
  const endH12 = end.hour % 12 || 12;

  if (locale === 'zh-HK') {
    const startText = `${String(startH12).padStart(2, '0')}:${start.minute}`;
    const endText = `${String(endH12).padStart(2, '0')}:${end.minute}`;
    const startPrefix = startIsPm ? '下午' : '上午';
    const endPrefix = !startIsPm && end.hour >= 13 ? '下午' : '';
    return `${startPrefix}${startText} - ${endPrefix}${endText}`;
  }

  const startText = `${startH12}:${start.minute}`;
  const endText = `${endH12}:${end.minute}`;
  if (startIsPm === endIsPm) {
    return `${startText} - ${endText} ${endIsPm ? 'PM' : 'AM'}`;
  }

  return `${startText} ${startIsPm ? 'PM' : 'AM'} - ${endText} ${endIsPm ? 'PM' : 'AM'}`;
}
