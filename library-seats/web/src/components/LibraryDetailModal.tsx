import { useEffect, useRef, useState } from 'react';
import { useModalTransition } from '../hooks/useModalTransition';
import {
  MESSAGES,
  formatGroupName,
  formatLibraryName,
  type Locale,
  type Messages,
} from '../i18n/translations';
import type { LibrarySummary, WorkstationGroupSummary } from '../types/library';
import type { FilteredPeriodResult } from '../utils/pcTypes';
import {
  formatSessionRange,
  formatUpdatedAgo,
  isStale,
  parseHkTime,
} from '../utils/time';

interface LibraryDetailModalProps {
  library: LibrarySummary;
  matchingGroups: WorkstationGroupSummary[];
  excludedGroups: WorkstationGroupSummary[];
  nextPeriod: FilteredPeriodResult | null;
  nowMs: number;
  locale: Locale;
  onClose: () => void;
}

function renderPeriodBreakdown(
  matching: WorkstationGroupSummary[],
  excluded: WorkstationGroupSummary[],
  locale: Locale,
  t: Messages,
) {
  return (
    <>
      <div className="modal-period__section">
        <h4 className="modal-period__group-heading">{t.modalWorkstations}</h4>
        {matching.length > 0 ? (
          <ul className="modal-period__list">
            {matching.map((group) => (
              <li key={group.groupId} className="modal-period__item">
                <span className="modal-period__item-name">
                  {formatGroupName(group.groupName, locale, group.groupNameZh)}
                </span>
                <span className="modal-period__item-count">
                  {t.modalSeatsUnit(group.availableCount)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="modal__note">{t.modalNoGroupsOpen}</p>
        )}
      </div>

      {excluded.length > 0 && (
        <div className="modal-period__section modal-period__section--muted">
          <h4 className="modal-period__group-heading">
            {t.modalOtherWorkstations}
          </h4>
          <ul className="modal-period__list">
            {excluded.map((group) => (
              <li key={group.groupId} className="modal-period__item">
                <span className="modal-period__item-name">
                  {formatGroupName(group.groupName, locale, group.groupNameZh)}
                </span>
                <span className="modal-period__item-count">
                  {t.modalSeatsUnit(group.availableCount)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

function PeriodChevron({ up = false }: { up?: boolean }) {
  return (
    <svg
      className={`modal-period__chevron ${up ? 'modal-period__chevron--up' : ''}`}
      viewBox="0 0 24 12"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M0 0h24L12 12z" />
    </svg>
  );
}

export function LibraryDetailModal({
  library,
  matchingGroups,
  excludedGroups,
  nextPeriod,
  nowMs,
  locale,
  onClose,
}: LibraryDetailModalProps) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const [isNextExpanded, setIsNextExpanded] = useState(false);
  const { isClosing, requestClose } = useModalTransition(onClose);
  const t = MESSAGES[locale];
  const updatedAt = library.capturedAt ?? library.sourceUpdatedAt;
  const stale = isStale(updatedAt, nowMs);
  const updatedText = formatUpdatedAgo(updatedAt, nowMs, locale);

  const displayName = formatLibraryName(
    library.libraryDisplayName,
    locale,
    library.libraryDisplayNameZh,
  );
  const isLongZhTitle = locale === 'zh-HK' && displayName.length >= 9;
  const addressText =
    locale === 'zh-HK' && library.addressZh?.trim()
      ? library.addressZh.trim()
      : library.address;
  const mapQuery = [displayName, addressText].filter(Boolean).join(', ');
  const mapUrl = mapQuery
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`
    : library.latitude != null && library.longitude != null
      ? `https://www.google.com/maps/search/?api=1&query=${library.latitude},${library.longitude}`
      : null;
  const openingHours = library.openingHours ?? [];
  const currentRange = formatSessionRange(
    library.sessionStart,
    library.sessionEnd,
    locale,
  );
  const nextRange = nextPeriod
    ? formatSessionRange(nextPeriod.sessionStart, nextPeriod.sessionEnd, locale)
    : null;
  const sessionEndTime = parseHkTime(library.sessionEnd);
  const closingTime = parseHkTime(library.closingAt);
  const isNextPeriodUpdating =
    !nextPeriod &&
    sessionEndTime !== null &&
    closingTime !== null &&
    sessionEndTime.getTime() < closingTime.getTime();

  useEffect(() => {
    closeButtonRef.current?.focus();
  }, []);

  return (
    <div
      className={`modal-backdrop ${isClosing ? 'modal-backdrop--closing' : ''}`}
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          requestClose();
        }
      }}
    >
      <div
        className={`modal modal--detail ${locale === 'en' ? 'modal--en' : 'modal--zh'}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="library-modal-title"
      >
        <div className="modal__inner">
          <header className="modal__header">
            <div className="modal__header-text">
              <h2
                id="library-modal-title"
                className={`modal__title ${isLongZhTitle ? 'modal__title--zh-long' : ''}`}
              >
                {displayName}
              </h2>
              {addressText &&
                (mapUrl ? (
                  <a
                    href={mapUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="modal__address-link"
                    aria-label={`${addressText} (${t.modalOpenMapHint})`}
                  >
                    <span className="modal__address-text">{addressText}</span>
                    {'\u2060'}
                    <span className="modal__address-ext" aria-hidden="true">
                      ↗
                    </span>
                  </a>
                ) : (
                  <p className="modal__address">{addressText}</p>
                ))}
            </div>

            <button
              ref={closeButtonRef}
              type="button"
              className="modal__close"
              onClick={requestClose}
              aria-label={t.modalClose}
            >
              <svg
                className="modal__close-icon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.8"
                strokeLinecap="square"
                aria-hidden="true"
              >
                <path d="M4.5 4.5L19.5 19.5M19.5 4.5L4.5 19.5" />
              </svg>
            </button>
          </header>

          {library.isOpen ? (
            <>
              <section className="modal-period modal-period--current">
                <div className="modal-period__header">
                  <div className="modal-period__heading-group">
                    <h3 className="modal-period__heading">
                      {currentRange ? (
                        <>
                          {t.modalCurrentPeriodPrefix}{' '}
                          <span className="modal-period__time">
                            {currentRange}
                          </span>{' '}
                          {t.modalPeriodAvailableSuffix}
                        </>
                      ) : (
                        t.modalCurrentPeriodFallback
                      )}
                    </h3>
                    <p className="modal-period__sub">{t.modalFilteredNotice}</p>
                  </div>
                  <span className="modal-period__total">
                    {t.modalSeatsUnit(library.totalFreeSeats)}
                  </span>
                </div>

                <div className="modal-period__body">
                  {renderPeriodBreakdown(
                    matchingGroups,
                    excludedGroups,
                    locale,
                    t,
                  )}
                </div>
              </section>

              {nextPeriod ? (
                <section
                  className={`modal-period modal-period--next ${
                    isNextExpanded ? 'modal-period--expanded' : ''
                  }`}
                >
                  <button
                    type="button"
                    className="modal-period__trigger"
                    aria-expanded={isNextExpanded}
                    aria-controls="next-period-body"
                    onClick={() => setIsNextExpanded((prev) => !prev)}
                  >
                    <span className="modal-period__header">
                      <span className="modal-period__heading-group">
                        <span className="modal-period__heading">
                          {nextRange ? (
                            <>
                              {t.modalNextPeriodPrefix}{' '}
                              <span className="modal-period__time">
                                {nextRange}
                              </span>{' '}
                              {t.modalPeriodAvailableSuffix}
                            </>
                          ) : (
                            t.modalNextPeriodFallback
                          )}
                        </span>
                        <span className="modal-period__sub">
                          {t.modalFilteredNotice}
                        </span>
                      </span>
                      <span className="modal-period__total">
                        {t.modalSeatsUnit(nextPeriod.filteredFreeSeats)}
                      </span>
                    </span>
                  </button>

                  <div
                    id="next-period-body"
                    className="modal-period__collapse"
                    aria-hidden={!isNextExpanded}
                  >
                    <div className="modal-period__collapse-inner">
                      <div className="modal-period__body modal-period__body--next">
                        {renderPeriodBreakdown(
                          nextPeriod.matchingGroups,
                          nextPeriod.excludedGroups,
                          locale,
                          t,
                        )}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="modal-period__chevron-btn"
                    aria-expanded={isNextExpanded}
                    aria-controls="next-period-body"
                    aria-label={
                      isNextExpanded
                        ? t.modalCollapseNextPeriod
                        : t.modalExpandNextPeriod
                    }
                    onClick={() => setIsNextExpanded((prev) => !prev)}
                  >
                    <PeriodChevron up={isNextExpanded} />
                  </button>
                </section>
              ) : (
                isNextPeriodUpdating && (
                  <section
                    className="modal-period modal-period--next modal-period--updating"
                    role="status"
                    aria-live="polite"
                  >
                    <p className="modal-period__updating-text">
                      {t.modalNextPeriodUpdating}
                    </p>
                  </section>
                )
              )}
            </>
          ) : (
            <div className="modal__closed-box">
              <p className="modal__closed-heading">{t.modalClosedNote}</p>
              {openingHours.length > 0 && (
                <ul className="modal__hours-list">
                  {openingHours.map((entry) => {
                    const shifts = (
                      locale === 'zh-HK'
                        ? entry.timeTextZh.split('、')
                        : entry.timeText.split(', ')
                    )
                      .map((part) => part.trim())
                      .filter(Boolean);
                    return (
                      <li key={entry.dayLabel} className="modal__hours-row">
                        <span className="modal__hours-day">
                          {locale === 'zh-HK'
                            ? `${entry.dayLabelZh}：`
                            : `${entry.dayLabel}: `}
                        </span>
                        <span className="modal__hours-times">
                          {shifts.map((shift) => (
                            <span key={shift} className="modal__hours-time">
                              {shift}
                            </span>
                          ))}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          <div className="modal__actions">
            <a
              href={t.modalBookUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="modal__book-btn"
            >
              <span className="modal__book-btn__text">{t.modalBookPc}</span>
              <svg
                className="modal__book-btn__chevron"
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.8"
                strokeLinecap="square"
                strokeLinejoin="miter"
                aria-hidden="true"
              >
                <path d="M8.5 4.5L16 12L8.5 19.5" />
              </svg>
            </a>
          </div>

          <footer
            className={`modal__footer ${stale && library.isOpen ? 'modal__footer--stale' : ''}`}
          >
            {stale && library.isOpen ? `${t.staleTag} · ` : ''}
            {updatedText}
          </footer>
        </div>
      </div>
    </div>
  );
}
