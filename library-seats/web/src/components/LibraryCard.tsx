import { useRef } from 'react';
import { useAutoFitScale } from '../hooks/useAutoFitScale';
import {
  MESSAGES,
  formatDistrictName,
  formatLibraryName,
  hasCjk,
  splitEnglishLibraryName,
  type Locale,
} from '../i18n/translations';
import type { LibrarySummary } from '../types/library';
import {
  formatDistance,
  formatDurationUntilClosing,
  formatUpdatedAgo,
  isStale,
} from '../utils/time';

interface LibraryCardProps {
  library: LibrarySummary;
  nowMs: number;
  locale: Locale;
  isSelected?: boolean;
  onSelect: (library: LibrarySummary) => void;
}

export function LibraryCard({
  library,
  nowMs,
  locale,
  isSelected = false,
  onSelect,
}: LibraryCardProps) {
  const t = MESSAGES[locale];
  const updatedAt = library.capturedAt ?? library.sourceUpdatedAt;
  const stale = isStale(updatedAt, nowMs);
  const displayName = formatLibraryName(
    library.libraryDisplayName,
    locale,
    library.libraryDisplayNameZh,
  );
  const districtLabel = formatDistrictName(
    library.district,
    locale,
    library.districtZh,
  );
  const distanceText = formatDistance(library.distanceKm, locale);
  const closingDuration = library.isOpen
    ? formatDurationUntilClosing(library.closingAt, nowMs, locale)
    : null;
  const updatedText = formatUpdatedAgo(updatedAt, nowMs, locale);
  const isLatinTitle = !hasCjk(displayName);
  const enTitle = isLatinTitle ? splitEnglishLibraryName(displayName) : null;

  const zhLengthClass = !isLatinTitle
    ? displayName.length >= 10
      ? 'library-card__title--zh-long'
      : displayName.length === 9
        ? 'library-card__title--zh-medium'
        : displayName.length === 8
          ? 'library-card__title--zh-8'
          : ''
    : '';

  const enMainLengthClass = enTitle
    ? enTitle.main.length >= 19
      ? 'library-card__title-main--xl'
      : enTitle.main.length >= 15
        ? 'library-card__title-main--lg'
        : ''
    : '';

  const titleContainerRef = useRef<HTMLSpanElement>(null);
  const titleContentRef = useRef<HTMLSpanElement>(null);
  const heroContainerRef = useRef<HTMLSpanElement>(null);
  const heroContentRef = useRef<HTMLSpanElement>(null);

  useAutoFitScale(titleContainerRef, titleContentRef, `${locale}:${displayName}`);
  useAutoFitScale(
    heroContainerRef,
    heroContentRef,
    `${locale}:${library.isOpen ? library.totalFreeSeats : 'closed'}`,
  );

  const cardClasses = [
    'library-card',
    locale === 'en' ? 'library-card--en' : 'library-card--zh',
    !library.isOpen ? 'library-card--closed' : '',
    stale && library.isOpen ? 'library-card--stale' : '',
    isSelected ? 'library-card--active' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const statusSummary = library.isOpen
    ? locale === 'en'
      ? `${t.openStatus}, ${library.totalFreeSeats} ${t.countSuffix(library.totalFreeSeats)}`
      : `${t.openStatus}，${t.countPrefix}${library.totalFreeSeats}${t.countSuffix(library.totalFreeSeats)}`
    : t.closedStatus;

  const [enSuffixLine1, enSuffixLine2] = t.countSuffixLines(
    library.totalFreeSeats,
  );

  return (
    <button
      type="button"
      className={cardClasses}
      onClick={() => onSelect(library)}
      aria-label={t.cardAriaLabel(displayName, statusSummary)}
    >
      {!library.isOpen && (
        <span className="library-card__scrim" aria-hidden="true" />
      )}

      <span className="library-card__content">
        <span className="library-card__top">
          {distanceText && (
            <span className="library-card__top-left">
              {t.distancePrefix}
              <strong className="library-card__accent">{distanceText}</strong>
              {t.distanceSuffix}
            </span>
          )}

          <span className="library-card__top-right">
            {library.isOpen ? (
              closingDuration ? (
                <>
                  {t.closingPrefix}
                  <strong className="library-card__accent">
                    {closingDuration}
                  </strong>
                  {t.closingSuffix}
                </>
              ) : (
                t.openStatus
              )
            ) : (
              t.closedTopStatus
            )}
          </span>
        </span>

        {enTitle ? (
          <span
            ref={titleContainerRef}
            className="library-card__title library-card__title--en"
          >
            <span
              ref={titleContentRef}
              className={['library-card__title-main', enMainLengthClass]
                .filter(Boolean)
                .join(' ')}
            >
              {enTitle.main}
            </span>
            {enTitle.sub && (
              <span className="library-card__title-sub">{enTitle.sub}</span>
            )}
          </span>
        ) : (
          <span
            ref={titleContainerRef}
            className={['library-card__title', zhLengthClass]
              .filter(Boolean)
              .join(' ')}
          >
            <span ref={titleContentRef} className="library-card__title-inner">
              {displayName}
            </span>
          </span>
        )}

        <span ref={heroContainerRef} className="library-card__hero">
          {library.isOpen ? (
            locale === 'en' ? (
              <span
                ref={heroContentRef}
                className="library-card__count-lockup library-card__count-lockup--en"
              >
                <span
                  className={`library-card__count ${
                    library.totalFreeSeats === 0
                      ? 'library-card__count--zero'
                      : ''
                  }`}
                >
                  {library.totalFreeSeats}
                </span>
                <span className="library-card__count-suffix-stack">
                  <span>{enSuffixLine1}</span>
                  <span>{enSuffixLine2}</span>
                </span>
              </span>
            ) : (
              <span ref={heroContentRef} className="library-card__count-lockup">
                <span className="library-card__count-prefix">
                  {t.countPrefix}
                </span>
                <span
                  className={[
                    'library-card__count',
                    library.totalFreeSeats === 0
                      ? 'library-card__count--zero'
                      : '',
                    library.totalFreeSeats >= 100
                      ? 'library-card__count--triple'
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                >
                  {library.totalFreeSeats}
                </span>
                <span className="library-card__count-suffix">
                  {t.countSuffix(library.totalFreeSeats)}
                </span>
              </span>
            )
          ) : (
            <span ref={heroContentRef} className="library-card__closed-stamp">
              {t.closedStamp}
            </span>
          )}
        </span>

        <span className="library-card__footer">
          <span className="library-card__district">{districtLabel}</span>
          <span
            className={`library-card__updated ${
              stale && library.isOpen ? 'library-card__updated--stale' : ''
            }`}
          >
            {stale && library.isOpen ? `${t.staleTag} · ` : ''}
            {updatedText}
          </span>
        </span>
      </span>
    </button>
  );
}
