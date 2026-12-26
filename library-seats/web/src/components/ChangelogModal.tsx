import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import changelogData from '../data/changelog.json';
import { useModalTransition } from '../hooks/useModalTransition';
import { MESSAGES, type Locale } from '../i18n/translations';

interface ChangelogEntry {
  version: string;
  date?: string;
  notes: readonly string[] | Record<Locale, readonly string[]>;
}

const CHANGELOG_ENTRIES = changelogData as readonly ChangelogEntry[];

function getNotesForLocale(entry: ChangelogEntry, locale: Locale): readonly string[] {
  if (Array.isArray(entry.notes)) {
    return entry.notes;
  }
  const localized = entry.notes as Record<Locale, readonly string[]>;
  return localized[locale] ?? localized['zh-HK'] ?? localized.en ?? [];
}

interface ChangelogRowProps {
  entry: ChangelogEntry;
  locale: Locale;
  isExpanded: boolean;
  onToggle: () => void;
  buttonRef?: React.RefObject<HTMLButtonElement | null>;
}

function ChangelogRow({
  entry,
  locale,
  isExpanded,
  onToggle,
  buttonRef,
}: ChangelogRowProps) {
  const trackRef = useRef<HTMLSpanElement>(null);
  const titleRef = useRef<HTMLSpanElement>(null);
  const notes = getNotesForLocale(entry, locale);
  const panelId = `changelog-panel-${entry.version.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  useLayoutEffect(() => {
    const track = trackRef.current;
    const title = titleRef.current;
    if (!track || !title) return;

    function updateShift() {
      const trackEl = trackRef.current;
      const titleEl = titleRef.current;
      if (!trackEl || !titleEl) return;

      const shiftPx = Math.max(0, trackEl.clientWidth - titleEl.offsetWidth);
      titleEl.style.setProperty('--title-shift', `${shiftPx.toFixed(2)}px`);
    }

    updateShift();

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(updateShift);
      observer.observe(track);
      observer.observe(title);
    }

    let cancelled = false;
    document.fonts?.ready
      .then(() => {
        if (!cancelled) updateShift();
      })
      .catch(() => {
        // Ignore font readiness errors
      });

    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [entry.version]);

  return (
    <section
      className={`changelog-row ${isExpanded ? 'changelog-row--expanded' : ''}`}
    >
      <button
        ref={buttonRef}
        type="button"
        className="changelog-row__trigger"
        aria-expanded={isExpanded}
        aria-controls={panelId}
        onClick={onToggle}
      >
        <span ref={trackRef} className="changelog-row__title-track">
          {entry.date && (
            <span
              className="changelog-row__date"
              aria-hidden={!isExpanded}
            >
              {entry.date}
            </span>
          )}
          <span ref={titleRef} className="changelog-row__title">
            {entry.version}
          </span>
        </span>
      </button>

      <div
        id={panelId}
        className="changelog-row__collapse"
        aria-hidden={!isExpanded}
      >
        <div className="changelog-row__collapse-inner">
          <ul className="changelog-row__body">
            {notes.map((line, index) => (
              <li key={index} className="changelog-row__note">
                {line}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

interface ChangelogModalProps {
  locale: Locale;
  onClose: () => void;
}

export function ChangelogModal({ locale, onClose }: ChangelogModalProps) {
  const firstTriggerRef = useRef<HTMLButtonElement>(null);
  const [expandedVersion, setExpandedVersion] = useState<string | null>(null);
  const { isClosing, requestClose } = useModalTransition(onClose);
  const t = MESSAGES[locale];

  useEffect(() => {
    firstTriggerRef.current?.focus();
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
        className={`modal modal--changelog ${locale === 'en' ? 'modal--en' : 'modal--zh'}`}
        role="dialog"
        aria-modal="true"
        aria-label={t.changelogTitle}
      >
        <div className="modal__inner">
          {CHANGELOG_ENTRIES.map((entry, idx) => (
            <ChangelogRow
              key={entry.version}
              entry={entry}
              locale={locale}
              isExpanded={expandedVersion === entry.version}
              onToggle={() =>
                setExpandedVersion((prev) =>
                  prev === entry.version ? null : entry.version,
                )
              }
              buttonRef={idx === 0 ? firstTriggerRef : undefined}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
