import { useEffect, useMemo, useRef, useState } from 'react';
import { fetchLibraries } from './api/libraries';
import { fetchNotices } from './api/notices';
import libpcLogo from './assets/libpc-logo.png';
import { ChangelogModal } from './components/ChangelogModal';
import { DistrictFilter } from './components/DistrictFilter';
import { FeedbackModal } from './components/FeedbackModal';
import { LibraryCard } from './components/LibraryCard';
import { LibraryDetailModal } from './components/LibraryDetailModal';
import { NoticeTicker } from './components/NoticeTicker';
import { PcTypeFilter } from './components/PcTypeFilter';
import { PrivacyModal } from './components/PrivacyModal';
import { SourcesModal } from './components/SourcesModal';
import {
  MESSAGES,
  formatDistrictName,
  formatLibraryName,
  getInitialLocale,
  saveLocale,
  type Locale,
} from './i18n/translations';
import type { LibrarySummary, SystemNotice } from './types/library';
import { getDistanceKm, type Coordinates } from './utils/geo';
import {
  ALL_PC_TYPES,
  DEFAULT_ADULT_PC_TYPES,
  applyPcTypeFilter,
  isSamePcTypeSet,
  resolveActiveLibraryPeriod,
  type PcTypeId,
} from './utils/pcTypes';
import { matchesLibrarySearch } from './utils/search';
import { parseHkTime } from './utils/time';
import './App.css';

interface DistrictOption {
  value: string;
  zh: string | null;
}

const AUTO_REFRESH_INTERVAL_MS = 120_000;
const AUTO_REFRESH_JITTER_MS = 15_000;
const VISIBILITY_REFRESH_MIN_AGE_MS = 60_000;
const GITHUB_REPO_URL = 'https://github.com/BruhWIll1114/LibPC_HK';
const CONTACT_EMAIL = 'contact@hklibpc.com';

const EXCLUDED_LIBRARY_CODES = new Set([
  'MOCK',
  'MOCKPL',
  'SIM',
  'SIMPL',
  'TEST',
  'TESTPL',
]);

function isExcludedLibrary(lib: LibrarySummary): boolean {
  const code = lib.libraryCode?.trim().toUpperCase() ?? '';
  if (EXCLUDED_LIBRARY_CODES.has(code)) return true;
  const zh = lib.libraryDisplayNameZh ?? '';
  if (
    zh.includes('模擬圖書館') ||
    zh.includes('模拟图书馆') ||
    zh.includes('測試圖書館')
  ) {
    return true;
  }
  const en = (lib.libraryDisplayName ?? '').toLowerCase();
  return (
    en.includes('mock library') ||
    en.includes('simulated library') ||
    en.includes('test library') ||
    en.includes('模擬圖書館')
  );
}

function App() {
  const [locale, setLocale] = useState<Locale>(getInitialLocale);
  const [libraries, setLibraries] = useState<LibrarySummary[]>([]);
  const [notices, setNotices] = useState<SystemNotice[]>([]);
  const [districts, setDistricts] = useState<DistrictOption[]>([]);
  const [selectedDistrict, setSelectedDistrict] = useState('');
  const [selectedPcTypes, setSelectedPcTypes] = useState<Set<PcTypeId>>(
    () => new Set(DEFAULT_ADULT_PC_TYPES),
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedLibraryCode, setSelectedLibraryCode] = useState<string | null>(
    null,
  );
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [showSourcesModal, setShowSourcesModal] = useState(false);
  const [showChangelogModal, setShowChangelogModal] = useState(false);
  const [showFeedbackModal, setShowFeedbackModal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [manualReloadTick, setManualReloadTick] = useState(0);
  const [backgroundReloadTick, setBackgroundReloadTick] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [userCoords, setUserCoords] = useState<Coordinates | null>(null);

  const hasLoadedDataRef = useRef(false);
  const librariesRef = useRef<LibrarySummary[]>([]);
  const lastFetchSuccessAtRef = useRef(0);
  const lastNoticesFetchAtRef = useRef(0);
  const lastManualTickRef = useRef(manualReloadTick);

  const t = MESSAGES[locale];

  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = MESSAGES[locale].pageTitle;
    saveLocale(locale);
  }, [locale]);

  useEffect(() => {
    const now = Date.now();
    if (
      lastNoticesFetchAtRef.current > 0 &&
      now - lastNoticesFetchAtRef.current < 15 * 60_000
    ) {
      return;
    }

    const controller = new AbortController();
    fetchNotices(controller.signal)
      .then((data) => {
        lastNoticesFetchAtRef.current = Date.now();
        setNotices(data);
      })
      .catch(() => {
        // Non-fatal: keep existing notices or fallback to standard header divider
      });

    return () => controller.abort();
  }, [backgroundReloadTick, manualReloadTick]);

  // Tick once per minute so relative update times, closing countdowns, and period rollovers stay current
  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);

      if (
        hasLoadedDataRef.current &&
        document.visibilityState === 'visible' &&
        now - lastFetchSuccessAtRef.current >= 45_000
      ) {
        const hasExpiredPeriod = librariesRef.current.some((lib) => {
          if (!lib.isOpen || !lib.sessionEnd) return false;
          const end = parseHkTime(lib.sessionEnd);
          return end !== null && now >= end.getTime();
        });

        if (hasExpiredPeriod) {
          lastFetchSuccessAtRef.current = now;
          setBackgroundReloadTick((tick) => tick + 1);
        }
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Auto-refresh library data periodically (with random jitter to prevent thundering herds),
  // on tab focus, and when coming back online
  useEffect(() => {
    let timerId: number;

    function scheduleNextRefresh() {
      const jitter = Math.floor(Math.random() * AUTO_REFRESH_JITTER_MS);
      timerId = window.setTimeout(() => {
        if (document.visibilityState === 'visible') {
          setBackgroundReloadTick((tick) => tick + 1);
        }
        scheduleNextRefresh();
      }, AUTO_REFRESH_INTERVAL_MS + jitter);
    }

    scheduleNextRefresh();

    function refreshIfStaleOnFocus() {
      if (document.visibilityState !== 'visible') return;
      setNowMs(Date.now());
      if (
        Date.now() - lastFetchSuccessAtRef.current >=
        VISIBILITY_REFRESH_MIN_AGE_MS
      ) {
        setBackgroundReloadTick((tick) => tick + 1);
      }
    }

    function handleOnline() {
      setBackgroundReloadTick((tick) => tick + 1);
    }

    function handlePageShow(event: PageTransitionEvent) {
      if (event.persisted) {
        refreshIfStaleOnFocus();
      }
    }

    document.addEventListener('visibilitychange', refreshIfStaleOnFocus);
    window.addEventListener('focus', refreshIfStaleOnFocus);
    window.addEventListener('online', handleOnline);
    window.addEventListener('pageshow', handlePageShow);

    return () => {
      window.clearTimeout(timerId);
      document.removeEventListener('visibilitychange', refreshIfStaleOnFocus);
      window.removeEventListener('focus', refreshIfStaleOnFocus);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, []);

  // Request optional geolocation on load (only on secure HTTPS/localhost contexts)
  // Coordinates stay strictly in-browser to sort by distance; denying simply hides distance.
  useEffect(() => {
    if (!window.isSecureContext || !('geolocation' in navigator)) {
      return;
    }

    let cancelled = false;
    let permissionStatus: PermissionStatus | null = null;

    function requestCurrentPosition() {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (!cancelled) {
            setUserCoords({
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
            });
          }
        },
        () => {
          // Silently fall back to default ordering when location is unavailable or denied
        },
        { enableHighAccuracy: false, maximumAge: 300_000, timeout: 10_000 },
      );
    }

    function handlePermissionChange() {
      if (cancelled || !permissionStatus) return;
      if (permissionStatus.state === 'granted') {
        requestCurrentPosition();
      } else if (permissionStatus.state === 'denied') {
        setUserCoords(null);
      }
    }

    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' })
        .then((status) => {
          if (cancelled) return;
          permissionStatus = status;
          status.addEventListener('change', handlePermissionChange);
          if (status.state !== 'denied') {
            requestCurrentPosition();
          }
        })
        .catch(() => {
          if (!cancelled) {
            requestCurrentPosition();
          }
        });
    } else {
      requestCurrentPosition();
    }

    return () => {
      cancelled = true;
      permissionStatus?.removeEventListener('change', handlePermissionChange);
    };
  }, []);

  // Fetch all libraries on initial load, manual retry, or background auto-update
  useEffect(() => {
    const controller = new AbortController();
    const manualTriggered = lastManualTickRef.current !== manualReloadTick;
    lastManualTickRef.current = manualReloadTick;

    const isBackground = hasLoadedDataRef.current && !manualTriggered;

    async function load() {
      if (!isBackground) {
        setLoading(true);
        setError(null);
      }

      try {
        const rawData = await fetchLibraries(controller.signal);
        const data = rawData.filter((lib) => !isExcludedLibrary(lib));
        librariesRef.current = data;
        setLibraries(data);
        hasLoadedDataRef.current = true;
        lastFetchSuccessAtRef.current = Date.now();
        setNowMs(Date.now());
        setError(null);

        // Populate district dropdown options from the full payload
        const districtMap = new Map<string, string | null>();
        for (const lib of data) {
          const raw = lib.district?.trim();
          if (!raw) continue;
          if (
            !districtMap.has(raw) ||
            (!districtMap.get(raw) && lib.districtZh)
          ) {
            districtMap.set(raw, lib.districtZh?.trim() || null);
          }
        }
        setDistricts(
          Array.from(districtMap.entries()).map(([value, zh]) => ({
            value,
            zh,
          })),
        );
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
        // Keep displaying existing cards if a silent background refresh fails
        if (!isBackground || !hasLoadedDataRef.current) {
          setError(err instanceof Error ? err.message : '');
        }
      } finally {
        if (!controller.signal.aborted && !isBackground) {
          setLoading(false);
        }
      }
    }

    void load();
    return () => controller.abort();
  }, [manualReloadTick, backgroundReloadTick]);

  const sortedDistrictOptions = useMemo(() => {
    return districts
      .map((item) => ({
        value: item.value,
        label: formatDistrictName(item.value, locale, item.zh),
      }))
      .sort((a, b) => a.label.localeCompare(b.label, locale));
  }, [districts, locale]);

  const filteredEntries = useMemo(() => {
    const entries = libraries
      .filter((lib) => {
        if (selectedDistrict && lib.district?.trim() !== selectedDistrict) {
          return false;
        }
        return matchesLibrarySearch(lib, searchQuery);
      })
      .map((lib) => {
        const withDistance: LibrarySummary =
          userCoords && lib.latitude != null && lib.longitude != null
            ? {
                ...lib,
                distanceKm: getDistanceKm(
                  userCoords,
                  lib.latitude,
                  lib.longitude,
                ),
              }
            : lib;
        return applyPcTypeFilter(
          resolveActiveLibraryPeriod(withDistance, nowMs),
          selectedPcTypes,
        );
      })
      .filter((entry) => entry.matchesFilter);

    return [...entries].sort((a, b) => {
      if (a.library.isOpen !== b.library.isOpen) {
        return a.library.isOpen ? -1 : 1;
      }
      if (userCoords) {
        const da = a.library.distanceKm ?? Number.POSITIVE_INFINITY;
        const db = b.library.distanceKm ?? Number.POSITIVE_INFINITY;
        if (da !== db) return da - db;
      }
      const nameA = formatLibraryName(
        a.library.libraryDisplayName,
        locale,
        a.library.libraryDisplayNameZh,
      );
      const nameB = formatLibraryName(
        b.library.libraryDisplayName,
        locale,
        b.library.libraryDisplayNameZh,
      );
      return nameA.localeCompare(nameB, locale);
    });
  }, [
    libraries,
    selectedDistrict,
    searchQuery,
    userCoords,
    selectedPcTypes,
    locale,
    nowMs,
  ]);

  const selectedEntry = useMemo(
    () =>
      selectedLibraryCode
        ? filteredEntries.find(
            (entry) => entry.library.libraryCode === selectedLibraryCode,
          ) ?? null
        : null,
    [filteredEntries, selectedLibraryCode],
  );

  const hasActiveSearchOrTypeFilter =
    searchQuery.trim().length > 0 ||
    !isSamePcTypeSet(selectedPcTypes, DEFAULT_ADULT_PC_TYPES) ||
    selectedDistrict !== '';

  function handleTogglePcType(id: PcTypeId) {
    setSelectedPcTypes((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  function handleResetFilters() {
    setSearchQuery('');
    setSelectedDistrict('');
    setSelectedPcTypes(new Set(DEFAULT_ADULT_PC_TYPES));
  }

  return (
    <div className={`app ${locale === 'en' ? 'app--en' : 'app--zh'}`}>
      <header
        className={`app-header ${notices.length > 0 ? 'app-header--has-notices' : ''}`}
      >
        <div className="app-header__inner">
          <div className="app-header__top">
            <h1 className="app-tagline">{t.appSubtitle}</h1>
            <img
              src={libpcLogo}
              alt="HKLibPC"
              className="app-header__logo"
              width={160}
              height={160}
            />
          </div>

          <div className="toolbar">
            <div
              className={`search-box ${locale === 'en' ? 'search-box--en' : ''}`}
            >
              <label htmlFor="library-search" className="search-box__prefix">
                {t.searchPrefix}
              </label>
              <div className="search-box__field">
                <input
                  id="library-search"
                  type="search"
                  className="search-box__input"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label={t.searchAria}
                  autoComplete="off"
                  spellCheck={false}
                />
                {!searchQuery && (
                  <span
                    className="search-box__placeholder"
                    aria-hidden="true"
                  >
                    <span>{t.searchPlaceholder}</span>
                    <span className="search-box__cursor">_</span>
                  </span>
                )}
              </div>
              {searchQuery && (
                <button
                  type="button"
                  className="search-box__clear"
                  onClick={() => setSearchQuery('')}
                  aria-label={t.clearSearch}
                >
                  ×
                </button>
              )}
              <img
                src={libpcLogo}
                alt=""
                aria-hidden="true"
                className="search-box__logo"
                width={160}
                height={160}
              />
            </div>

            <div className="toolbar__filters">
              <DistrictFilter
                options={sortedDistrictOptions}
                selectedValue={selectedDistrict}
                locale={locale}
                disabled={loading && districts.length === 0}
                onChange={setSelectedDistrict}
              />

              <PcTypeFilter
                selectedTypes={selectedPcTypes}
                locale={locale}
                onToggleType={handleTogglePcType}
                onSelectTypes={(types) => setSelectedPcTypes(new Set(types))}
              />

              <button
                type="button"
                className="lang-btn"
                onClick={() =>
                  setLocale((prev) => (prev === 'zh-HK' ? 'en' : 'zh-HK'))
                }
                aria-label={t.switchLangAria}
              >
                <span className="lang-btn__text">{t.switchLangLabel}</span>
              </button>
            </div>
          </div>

          <NoticeTicker notices={notices} locale={locale} />
        </div>
      </header>

      <main className="app-main">
        {loading && (
          <div className="state-box" role="status">
            {t.loadingState}
          </div>
        )}

        {!loading && error !== null && (
          <div className="state-box state-box--error" role="alert">
            <p>
              {t.errorPrefix}
              {error || t.errorFallback}
            </p>
            <button
              type="button"
              className="ctrl-btn"
              onClick={() => setManualReloadTick((tick) => tick + 1)}
            >
              {t.retry}
            </button>
          </div>
        )}

        {!loading && error === null && libraries.length === 0 && (
          <div className="state-box">{t.emptyAll}</div>
        )}

        {!loading &&
          error === null &&
          libraries.length > 0 &&
          selectedPcTypes.size === 0 && (
            <div className="state-box state-box--action state-box--warning" role="alert">
              <span>{t.emptyNoPcType}</span>
              <button
                type="button"
                className="ctrl-btn"
                onClick={() => setSelectedPcTypes(new Set(ALL_PC_TYPES))}
              >
                {t.pcTypeSelectAll}
              </button>
            </div>
          )}

        {!loading &&
          error === null &&
          libraries.length > 0 &&
          selectedPcTypes.size > 0 &&
          filteredEntries.length === 0 && (
            <div className="state-box state-box--action">
              <span>{t.emptyFiltered}</span>
              {hasActiveSearchOrTypeFilter && (
                <button
                  type="button"
                  className="ctrl-btn"
                  onClick={handleResetFilters}
                >
                  {t.resetFilters}
                </button>
              )}
            </div>
          )}

        {!loading && error === null && filteredEntries.length > 0 && (
          <section className="card-grid" aria-label={t.librariesAria}>
            {filteredEntries.map((entry) => (
              <LibraryCard
                key={entry.library.libraryCode}
                library={entry.library}
                nowMs={nowMs}
                locale={locale}
                isSelected={selectedLibraryCode === entry.library.libraryCode}
                onSelect={(item) => setSelectedLibraryCode(item.libraryCode)}
              />
            ))}
          </section>
        )}
      </main>

      <footer className="app-footer">
        <div className="app-footer__links">
          <div className="app-footer__group">
            <button
              type="button"
              className="app-footer__policy-btn"
              onClick={() => setShowSourcesModal(true)}
            >
              {t.footerSourcesLabel}
            </button>
            <span className="app-footer__sep" aria-hidden="true">
              ·
            </span>
            <button
              type="button"
              className="app-footer__policy-btn"
              onClick={() => setShowPrivacyModal(true)}
            >
              {t.footerPrivacyLabel}
            </button>
          </div>
          <span
            className="app-footer__sep app-footer__sep--group"
            aria-hidden="true"
          >
            ·
          </span>
          <div className="app-footer__group">
            <button
              type="button"
              className="app-footer__policy-btn"
              onClick={() => setShowFeedbackModal(true)}
            >
              {t.footerFeedbackLabel}
            </button>
            <span className="app-footer__sep" aria-hidden="true">
              ·
            </span>
            <a
              href={`mailto:${CONTACT_EMAIL}`}
              className="app-footer__link"
              aria-label={t.footerContactAria}
            >
              {t.footerContactLabel}
            </a>
            <span className="app-footer__sep" aria-hidden="true">
              ·
            </span>
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="app-footer__link"
              aria-label={t.footerGithubAria}
            >
              {t.footerGithubLabel}
            </a>
          </div>
        </div>

        <div className="app-footer__meta">
          <button
            type="button"
            className="app-footer__version"
            aria-label={t.footerVersionAria}
            onClick={() => setShowChangelogModal(true)}
          >
            v{__APP_VERSION__.replace(/\.0$/, '')}
          </button>
        </div>
      </footer>

      {selectedEntry && (
        <LibraryDetailModal
          key={selectedEntry.library.libraryCode}
          library={selectedEntry.library}
          matchingGroups={selectedEntry.matchingGroups}
          excludedGroups={selectedEntry.excludedGroups}
          nextPeriod={selectedEntry.nextPeriod}
          nowMs={nowMs}
          locale={locale}
          onClose={() => setSelectedLibraryCode(null)}
        />
      )}

      {showSourcesModal && (
        <SourcesModal
          locale={locale}
          onClose={() => setShowSourcesModal(false)}
        />
      )}

      {showPrivacyModal && (
        <PrivacyModal
          locale={locale}
          onClose={() => setShowPrivacyModal(false)}
        />
      )}

      {showChangelogModal && (
        <ChangelogModal
          locale={locale}
          onClose={() => setShowChangelogModal(false)}
        />
      )}

      {showFeedbackModal && (
        <FeedbackModal
          locale={locale}
          onClose={() => setShowFeedbackModal(false)}
        />
      )}
    </div>
  );
}

export default App;
