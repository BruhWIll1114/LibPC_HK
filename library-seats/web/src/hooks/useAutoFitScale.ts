import { useLayoutEffect, type RefObject } from 'react';

const MIN_FIT_SCALE = 0.5;
const FIT_SAFETY_MARGIN = 0.99;

/**
 * Uniformly scales down an element via CSS transform ONLY when its natural
 * untransformed width (`scrollWidth`) exceeds its container's width
 * (`clientWidth`), e.g. under Android in-app WebView font zoom (Threads/IG/FB)
 * or unusually long titles. Leaves styling untouched when content fits.
 */
export function useAutoFitScale(
  containerRef: RefObject<HTMLElement | null>,
  contentRef: RefObject<HTMLElement | null>,
  depsKey: string,
): void {
  useLayoutEffect(() => {
    const container = containerRef.current;
    const content = contentRef.current;
    if (!container || !content) return;

    function updateScale() {
      const containerEl = containerRef.current;
      const contentEl = contentRef.current;
      if (!containerEl || !contentEl) return;

      const available = containerEl.clientWidth;
      const natural = contentEl.scrollWidth;
      if (available <= 0 || natural <= 0) return;

      if (natural > available + 0.5) {
        const ratio = Math.max(
          MIN_FIT_SCALE,
          (available / natural) * FIT_SAFETY_MARGIN,
        );
        contentEl.style.transform = `scale(${ratio.toFixed(4)})`;
      } else if (contentEl.style.transform) {
        contentEl.style.transform = '';
      }
    }

    updateScale();

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(updateScale);
      observer.observe(container);
    }

    let cancelled = false;
    document.fonts?.ready
      .then(() => {
        if (!cancelled) updateScale();
      })
      .catch(() => {
        // Ignore font readiness errors
      });

    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [containerRef, contentRef, depsKey]);
}
