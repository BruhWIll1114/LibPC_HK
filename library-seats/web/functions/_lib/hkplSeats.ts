import { getClosingAtHk, getHoursBundle, getOpeningHours } from './hkplHours';
import { getLibraryCoordinate } from './libraryCoordinates';
import type {
  LibrarySummary,
  PagesEnv,
  PeriodSummary,
  WorkstationGroupSummary,
} from './types';

interface RawWorkstationGroup {
  groupId?: string | null;
  groupName?: string | null;
  availableWktNumber?: number | null;
}

interface RawSession {
  sessionStart?: string | null;
  sessionEnd?: string | null;
  workstationGroup?: RawWorkstationGroup[] | null;
}

interface RawLibrary {
  libraryCode?: string | null;
  libraryDisplayName?: string | null;
  district?: string | null;
  address?: string | null;
  isOpen?: boolean | null;
  lastUpdateDate?: string | null;
  sessionList?: RawSession[] | null;
}

interface StoredLibraryRecord {
  libraryCode: string;
  libraryDisplayName: string;
  libraryDisplayNameZh: string;
  district: string;
  districtZh: string;
  address: string;
  addressZh: string;
  isOpen: boolean;
  groups: WorkstationGroupSummary[];
  sessionStart: string | null;
  sessionEnd: string | null;
  nextPeriod: PeriodSummary | null;
  sourceUpdatedAt: string | null;
  capturedAt: string;
  latitude: number | null;
  longitude: number | null;
}

interface CachedSeatsSnapshot {
  fetchedAtMs: number;
  libraries: StoredLibraryRecord[];
}

export type CacheStatus = 'HIT-MEM' | 'HIT-KV' | 'MISS-LIVE' | 'STALE-FALLBACK';

export interface LibrariesPayloadResult {
  libraries: LibrarySummary[];
  cacheStatus: CacheStatus;
}

const HKPL_API_BASE =
  'https://sls.hkpl.gov.hk/api/cfm-admin-service/open-api/library/selectLibraryPageInfoForPSI';
const SEATS_KV_KEY = 'seats:v1';
const SEATS_KV_EXPIRATION_SECONDS = 24 * 60 * 60;
const FETCH_TIMEOUT_MS = 15_000;
const HK_OFFSET_MS = 8 * 60 * 60 * 1000;

const DAYTIME_TTL_MS = 3 * 60 * 1000; // 3 minutes for high real-time accuracy
const EXPIRED_SESSION_TTL_MS = 2 * 60 * 1000; // 2 minutes retry when sessionEnd <= now
const OVERNIGHT_TTL_MS = 15 * 60 * 1000; // 15 minutes when overnight & all closed
const HOUR_ROLLOVER_MIN_AGE_MS = 30 * 1000; // avoid refetch storms right at :00

const EXCLUDED_LIBRARY_CODES = new Set([
  'MOCK',
  'MOCKPL',
  'SIM',
  'SIMPL',
  'TEST',
  'TESTPL',
]);

let memorySeats: CachedSeatsSnapshot | null = null;
let inFlightSeats: Promise<CachedSeatsSnapshot> | null = null;

function isExcludedLibrary(
  libraryCode: string,
  displayName: string,
  displayNameZh: string,
): boolean {
  if (EXCLUDED_LIBRARY_CODES.has(libraryCode.trim().toUpperCase())) return true;

  if (
    displayNameZh.includes('模擬圖書館') ||
    displayNameZh.includes('模拟图书馆') ||
    displayNameZh.includes('測試圖書館')
  ) {
    return true;
  }

  const en = displayName.toLowerCase();
  return (
    en.includes('mock library') ||
    en.includes('simulated library') ||
    en.includes('test library') ||
    en.includes('模擬圖書館')
  );
}

function normalizeHkTimestamp(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)) {
    return trimmed.replace(' ', 'T');
  }
  return trimmed;
}

function formatHkNowIso(nowUtcMs: number): string {
  const d = new Date(nowUtcMs + HK_OFFSET_MS);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mi = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}`;
}

function isInDaytimeWindow(nowUtcMs: number): boolean {
  const d = new Date(nowUtcMs + HK_OFFSET_MS);
  const minutes = d.getUTCHours() * 60 + d.getUTCMinutes();
  return minutes >= 8 * 60 + 30 && minutes < 22 * 60;
}

function isSnapshotFresh(
  snapshot: CachedSeatsSnapshot | null,
  nowUtcMs: number,
): boolean {
  if (!snapshot || snapshot.libraries.length === 0) return false;

  const ageMs = nowUtcMs - snapshot.fetchedAtMs;
  if (ageMs < 0) return true;

  const anyOpen = snapshot.libraries.some((lib) => lib.isOpen);
  const daytime = isInDaytimeWindow(nowUtcMs);

  if (!daytime && !anyOpen) {
    return ageMs < OVERNIGHT_TTL_MS;
  }

  // Force an immediate refresh when crossing a full hour boundary (e.g. 15:59 -> 16:00 HKT)
  const snapshotHkHour = Math.floor((snapshot.fetchedAtMs + HK_OFFSET_MS) / 3_600_000);
  const nowHkHour = Math.floor((nowUtcMs + HK_OFFSET_MS) / 3_600_000);
  if (snapshotHkHour < nowHkHour && ageMs >= HOUR_ROLLOVER_MIN_AGE_MS) {
    return false;
  }

  const hkNowIso = formatHkNowIso(nowUtcMs);
  const hasExpiredCurrentSession = snapshot.libraries.some(
    (lib) =>
      lib.isOpen && lib.sessionEnd !== null && lib.sessionEnd <= hkNowIso,
  );

  const ttlMs = hasExpiredCurrentSession ? EXPIRED_SESSION_TTL_MS : DAYTIME_TTL_MS;
  return ageMs < ttlMs;
}

async function fetchFeedLanguage(language: 'en-US' | 'zh-HK'): Promise<RawLibrary[]> {
  const url = `${HKPL_API_BASE}?language=${encodeURIComponent(language)}&reqPage=1&sizePerPage=9999`;
  const response = await fetch(url, {
    headers: {
      'User-Agent': 'HKLibPC-StudyApp/1.0',
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`HKPL feed (${language}) returned HTTP ${response.status}`);
  }

  const data = (await response.json()) as unknown;
  if (!Array.isArray(data)) {
    throw new Error(`HKPL feed (${language}) did not return an array`);
  }

  return data as RawLibrary[];
}

function mapGroups(
  session: RawSession,
  zhGroupNames: Map<string, string>,
): WorkstationGroupSummary[] {
  const rawGroups = session.workstationGroup ?? [];
  const mapped: WorkstationGroupSummary[] = [];

  for (const g of rawGroups) {
    const groupId = (g.groupId ?? '').trim();
    if (!groupId) continue;

    mapped.push({
      groupId,
      groupName: (g.groupName ?? '').trim(),
      groupNameZh: zhGroupNames.get(groupId) ?? '',
      availableCount:
        typeof g.availableWktNumber === 'number' &&
        Number.isFinite(g.availableWktNumber)
          ? g.availableWktNumber
          : 0,
    });
  }

  return mapped;
}

async function fetchFreshSeatsSnapshot(
  env: PagesEnv,
  nowUtcMs: number,
): Promise<CachedSeatsSnapshot> {
  const enPromise = fetchFeedLanguage('en-US');
  const zhPromise = fetchFeedLanguage('zh-HK').catch(() => null);
  const [enLibraries, zhLibraries] = await Promise.all([enPromise, zhPromise]);

  const zhByCode = new Map<string, RawLibrary>();
  if (zhLibraries) {
    for (const item of zhLibraries) {
      const code = item.libraryCode?.trim().toUpperCase();
      if (code && !zhByCode.has(code)) {
        zhByCode.set(code, item);
      }
    }
  }

  const capturedAt = new Date(nowUtcMs).toISOString();
  const records: StoredLibraryRecord[] = [];

  for (const dto of enLibraries) {
    const code = dto.libraryCode?.trim();
    if (!code) continue;

    const zhDto = zhByCode.get(code.toUpperCase());
    const nameEn = (dto.libraryDisplayName ?? '').trim();
    const nameZh = (zhDto?.libraryDisplayName ?? '').trim();
    if (isExcludedLibrary(code, nameEn, nameZh)) continue;

    const zhGroupNames = new Map<string, string>();
    for (const session of zhDto?.sessionList ?? []) {
      for (const group of session.workstationGroup ?? []) {
        const groupId = (group.groupId ?? '').trim();
        const groupName = (group.groupName ?? '').trim();
        if (groupId && groupName && !zhGroupNames.has(groupId)) {
          zhGroupNames.set(groupId, groupName);
        }
      }
    }

    const coord = getLibraryCoordinate(code);
    const sessions = dto.sessionList ?? [];
    const isOpen =
      Boolean(dto.isOpen) &&
      sessions.length > 0 &&
      (sessions[0].workstationGroup?.length ?? 0) > 0;

    let groups: WorkstationGroupSummary[] = [];
    let sessionStart: string | null = null;
    let sessionEnd: string | null = null;
    let nextPeriod: PeriodSummary | null = null;

    if (isOpen) {
      groups = mapGroups(sessions[0], zhGroupNames);
      sessionStart = normalizeHkTimestamp(sessions[0].sessionStart);
      sessionEnd = normalizeHkTimestamp(sessions[0].sessionEnd);

      if (
        sessions.length > 1 &&
        (sessions[1].workstationGroup?.length ?? 0) > 0
      ) {
        const nextGroups = mapGroups(sessions[1], zhGroupNames);
        if (nextGroups.length > 0) {
          nextPeriod = {
            sessionStart: normalizeHkTimestamp(sessions[1].sessionStart),
            sessionEnd: normalizeHkTimestamp(sessions[1].sessionEnd),
            totalFreeSeats: nextGroups.reduce(
              (sum, g) => sum + g.availableCount,
              0,
            ),
            groups: nextGroups,
          };
        }
      }
    }

    records.push({
      libraryCode: code,
      libraryDisplayName: nameEn,
      libraryDisplayNameZh: nameZh,
      district: (dto.district ?? '').trim(),
      districtZh: (zhDto?.district ?? '').trim(),
      address: (dto.address ?? '').trim(),
      addressZh: (zhDto?.address ?? '').trim(),
      isOpen: Boolean(dto.isOpen),
      groups,
      sessionStart,
      sessionEnd,
      nextPeriod,
      sourceUpdatedAt: normalizeHkTimestamp(dto.lastUpdateDate),
      capturedAt,
      latitude: coord?.latitude ?? null,
      longitude: coord?.longitude ?? null,
    });
  }

  records.sort((a, b) =>
    a.libraryDisplayName.localeCompare(b.libraryDisplayName, 'en'),
  );

  const snapshot: CachedSeatsSnapshot = {
    fetchedAtMs: nowUtcMs,
    libraries: records,
  };

  memorySeats = snapshot;

  if (env.SEATS_KV && records.length > 0) {
    try {
      await env.SEATS_KV.put(SEATS_KV_KEY, JSON.stringify(snapshot), {
        expirationTtl: SEATS_KV_EXPIRATION_SECONDS,
      });
    } catch {
      // Non-fatal; in-memory cache still holds fresh data
    }
  }

  return snapshot;
}

export async function getLibrariesPayload(
  env: PagesEnv,
  nowUtcMs: number,
  districtFilter?: string | null,
): Promise<LibrariesPayloadResult> {
  const hoursPromise = getHoursBundle(env, nowUtcMs);

  let snapshot: CachedSeatsSnapshot | null = null;
  let cacheStatus: CacheStatus = 'MISS-LIVE';
  let staleCandidate: CachedSeatsSnapshot | null = memorySeats;

  if (isSnapshotFresh(memorySeats, nowUtcMs)) {
    snapshot = memorySeats;
    cacheStatus = 'HIT-MEM';
  } else {
    if (env.SEATS_KV) {
      try {
        const kvSnapshot = await env.SEATS_KV.get<CachedSeatsSnapshot>(
          SEATS_KV_KEY,
          'json',
        );
        if (kvSnapshot && kvSnapshot.libraries.length > 0) {
          staleCandidate =
            !staleCandidate || kvSnapshot.fetchedAtMs > staleCandidate.fetchedAtMs
              ? kvSnapshot
              : staleCandidate;
          if (isSnapshotFresh(kvSnapshot, nowUtcMs)) {
            memorySeats = kvSnapshot;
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
        if (!inFlightSeats) {
          inFlightSeats = fetchFreshSeatsSnapshot(env, nowUtcMs).finally(() => {
            inFlightSeats = null;
          });
        }
        snapshot = await inFlightSeats;
        cacheStatus = 'MISS-LIVE';
      } catch (err) {
        if (staleCandidate) {
          snapshot = staleCandidate;
          cacheStatus = 'STALE-FALLBACK';
        } else {
          throw err;
        }
      }
    }
  }

  if (!snapshot) {
    throw new Error('Unable to load library availability snapshot.');
  }

  const hoursBundle = await hoursPromise;
  const hkNowIso = formatHkNowIso(nowUtcMs);
  const trimmedDistrict = districtFilter?.trim() ?? '';

  const libraries: LibrarySummary[] = [];
  for (const record of snapshot.libraries) {
    if (trimmedDistrict && record.district !== trimmedDistrict) {
      continue;
    }

    let groups = record.groups;
    let sessionStart = record.isOpen ? record.sessionStart : null;
    let sessionEnd = record.isOpen ? record.sessionEnd : null;
    let nextPeriod = record.isOpen ? record.nextPeriod : null;

    // Promote nextPeriod into current slot immediately if the current period has ended
    if (
      record.isOpen &&
      nextPeriod &&
      nextPeriod.groups.length > 0 &&
      sessionEnd !== null &&
      sessionEnd <= hkNowIso &&
      (nextPeriod.sessionEnd === null || nextPeriod.sessionEnd > hkNowIso)
    ) {
      groups = nextPeriod.groups;
      sessionStart = nextPeriod.sessionStart;
      sessionEnd = nextPeriod.sessionEnd;
      nextPeriod = null;
    }

    libraries.push({
      libraryCode: record.libraryCode,
      libraryDisplayName: record.libraryDisplayName,
      libraryDisplayNameZh: record.libraryDisplayNameZh,
      district: record.district,
      districtZh: record.districtZh,
      address: record.address,
      addressZh: record.addressZh,
      isOpen: record.isOpen,
      totalFreeSeats: groups.reduce((sum, g) => sum + g.availableCount, 0),
      groups,
      sessionStart,
      sessionEnd,
      nextPeriod,
      sourceUpdatedAt: record.sourceUpdatedAt,
      capturedAt: record.capturedAt,
      latitude: record.latitude,
      longitude: record.longitude,
      closingAt: getClosingAtHk(
        hoursBundle,
        record.libraryDisplayName,
        record.isOpen,
        nowUtcMs,
      ),
      openingHours: getOpeningHours(hoursBundle, record.libraryDisplayName),
    });
  }

  return { libraries, cacheStatus };
}
