import { useLayoutEffect, useRef, useState } from 'react';
import { MESSAGES, type Locale } from '../i18n/translations';
import type { SystemNotice } from '../types/library';

// Exact same linear velocity as @keyframes stripe-slide (240px / 7.6s ≈ 31.58 px/s)
const MARQUEE_SPEED_PX_PER_SEC = 240 / 7.6;

interface NoticeTickerProps {
  notices: readonly SystemNotice[];
  locale: Locale;
}

export function NoticeTicker({ notices, locale }: NoticeTickerProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const firstGroupRef = useRef<HTMLDivElement>(null);
  const [repeatCount, setRepeatCount] = useState(1);
  const t = MESSAGES[locale];

  const signature = `${locale}:${notices.map((n) => `${n.id}:${n.titleZh}`).join('|')}`;

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const track = trackRef.current;
    const firstGroup = firstGroupRef.current;
    if (!viewport || !track || !firstGroup) return;

    function measure() {
      const vp = viewportRef.current;
      const tr = trackRef.current;
      const fg = firstGroupRef.current;
      if (!vp || !tr || !fg) return;

      const viewportWidth = vp.clientWidth;
      const groupWidth = fg.scrollWidth;
      if (viewportWidth <= 0 || groupWidth <= 0) return;

      const singlePassWidth = groupWidth / repeatCount;
      const neededRepeats = Math.max(
        1,
        Math.min(8, Math.ceil((viewportWidth + 48) / Math.max(1, singlePassWidth))),
      );

      if (neededRepeats !== repeatCount) {
        setRepeatCount(neededRepeats);
        return;
      }

      const durationSec = Math.max(4, groupWidth / MARQUEE_SPEED_PX_PER_SEC);
      tr.style.setProperty('--ticker-duration', `${durationSec.toFixed(2)}s`);
    }

    measure();

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(measure);
      observer.observe(viewport);
      observer.observe(firstGroup);
    }

    let cancelled = false;
    document.fonts?.ready
      .then(() => {
        if (!cancelled) measure();
      })
      .catch(() => {
        // Ignore font readiness errors
      });

    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [signature, repeatCount]);

  if (notices.length === 0) {
    return null;
  }

  const repeatedIndices = Array.from({ length: repeatCount }, (_, i) => i);

  function renderGroup(isClone: boolean) {
    return (
      <div
        ref={isClone ? undefined : firstGroupRef}
        className={`notice-ticker__group ${isClone ? 'notice-ticker__group--clone' : ''}`}
        aria-hidden={isClone ? 'true' : undefined}
      >
        {repeatedIndices.map((copyIdx) =>
          notices.map((notice) => {
            const text = locale === 'zh-HK' ? notice.titleZh : notice.title;
            const href = locale === 'zh-HK' ? notice.urlZh : notice.url;
            const hideFromAt = isClone || copyIdx > 0;
            return (
              <a
                key={`${isClone ? 'c' : 'p'}-${copyIdx}-${notice.id}`}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="notice-ticker__item"
                tabIndex={hideFromAt ? -1 : undefined}
                aria-hidden={hideFromAt ? 'true' : undefined}
              >
                {text}
              </a>
            );
          }),
        )}
      </div>
    );
  }

  return (
    <div
      className="notice-ticker"
      role="region"
      aria-label={t.noticeRegionAria}
    >
      <span className="notice-ticker__badge">{t.noticeBadge}</span>
      <div ref={viewportRef} className="notice-ticker__viewport">
        <div ref={trackRef} className="notice-ticker__track">
          {renderGroup(false)}
          {renderGroup(true)}
        </div>
      </div>
    </div>
  );
}
