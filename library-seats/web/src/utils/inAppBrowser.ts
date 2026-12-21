/**
 * In-app browser (Threads, Instagram, Facebook, LINE, WeChat, Android WebView,
 * iOS WKWebView) detection and font-zoom compensation.
 *
 * Regular browsers (Chrome, Safari, Firefox, Edge, Samsung Internet, PWAs)
 * are left completely untouched.
 */

const IN_APP_BROWSER_UA_RE =
  /;\s*wv\)|\b(?:Barcelona|Instagram|FBAN|FBAV|FB_IAB|FBIOS|FBBV|Messenger|MicroMessenger|WhatsApp|BytedanceWebview|Musical_ly|TikTok|Twitter|LinkedInApp|Snapchat|Telegram|Discord|Reddit)\b|\bLine\//i;

const ROOT_CLASS = 'in-app-browser';
const ZOOMED_CLASS = 'in-app-browser--zoomed';

const PROBE_BASE_PX = 24;
const ZOOM_EPSILON = 0.03;
const MIN_ZOOM = 0.8;
const MAX_ZOOM = 2.5;

function isIosWebView(ua: string): boolean {
  if (!/iPhone|iPad|iPod/i.test(ua) || !/AppleWebKit/i.test(ua)) {
    return false;
  }

  const nav = navigator as Navigator & { standalone?: boolean };
  if (
    nav.standalone === true ||
    window.matchMedia?.('(display-mode: standalone)').matches
  ) {
    return false;
  }

  // Standalone iOS browsers include Safari/ or their own token;
  // generic WKWebViews omit Safari/.
  return !/(?:Safari|CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo)\//i.test(ua);
}

export function isInAppBrowser(): boolean {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') {
    return false;
  }

  const ua = navigator.userAgent || '';
  return IN_APP_BROWSER_UA_RE.test(ua) || isIosWebView(ua);
}

function clampZoom(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  if (Math.abs(value - 1) <= ZOOM_EPSILON) return 1;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
}

function measureWebViewZoom(): { textZoom: number; rootZoom: number } {
  const docEl = document.documentElement;
  const body = document.body;
  if (!docEl || !body) {
    return { textZoom: 1, rootZoom: 1 };
  }

  // Measure whether :root font-size itself is scaled by WebView textZoom
  // (modern Chromium WebView scales :root computed size; older TextAutosizer does not).
  const expectedRootPx = window.matchMedia?.('(max-width: 640px)').matches
    ? 16
    : 18;
  const hadZoomedClass = docEl.classList.contains(ZOOMED_CLASS);
  if (hadZoomedClass) {
    docEl.classList.remove(ZOOMED_CLASS);
  }
  const rootComputedPx = parseFloat(window.getComputedStyle(docEl).fontSize);
  const rootZoom = clampZoom(rootComputedPx / expectedRootPx);
  if (hadZoomedClass) {
    docEl.classList.add(ZOOMED_CLASS);
  }

  // Measure effective text scaling with a single-line 24px probe using system sans-serif
  // so webfont loading, minimum-font-size floors, and large-font caps cannot skew the reading.
  const probe = document.createElement('div');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText = [
    'position:fixed',
    'top:-9999px',
    'left:-9999px',
    'width:320px',
    'margin:0',
    'padding:0',
    'border:0',
    'visibility:hidden',
    'pointer-events:none',
    'font-family:sans-serif',
    `font-size:${PROBE_BASE_PX}px`,
    'font-weight:400',
    'line-height:1',
    'white-space:nowrap',
    '-webkit-text-size-adjust:100%',
    'text-size-adjust:100%',
  ].join(';');
  probe.textContent = 'MMMMM';
  body.appendChild(probe);

  const computedPx = parseFloat(window.getComputedStyle(probe).fontSize);
  const renderedHeight = probe.getBoundingClientRect().height;
  body.removeChild(probe);

  const computedRatio = computedPx / PROBE_BASE_PX;
  const heightRatio = renderedHeight / PROBE_BASE_PX;

  const rawTextZoom =
    Math.abs(computedRatio - 1) > ZOOM_EPSILON
      ? computedRatio
      : Math.abs(heightRatio - 1) > ZOOM_EPSILON
        ? heightRatio
        : 1;

  const textZoom = clampZoom(rawTextZoom);
  return { textZoom, rootZoom };
}

function applyInAppBrowserZoom(): void {
  const docEl = document.documentElement;
  const { textZoom, rootZoom } = measureWebViewZoom();
  const remTextZoom = clampZoom(textZoom / rootZoom);

  const hasZoom =
    textZoom !== 1 || rootZoom !== 1 || remTextZoom !== 1;

  if (hasZoom) {
    docEl.style.setProperty('--iab-text-zoom', textZoom.toFixed(4));
    docEl.style.setProperty('--iab-root-zoom', rootZoom.toFixed(4));
    docEl.style.setProperty('--iab-rem-text-zoom', remTextZoom.toFixed(4));
    docEl.classList.add(ZOOMED_CLASS);
  } else {
    docEl.classList.remove(ZOOMED_CLASS);
    docEl.style.removeProperty('--iab-text-zoom');
    docEl.style.removeProperty('--iab-root-zoom');
    docEl.style.removeProperty('--iab-rem-text-zoom');
  }
}

let initialized = false;

/**
 * Activates in-app-browser-only styling when opened inside an embedded WebView
 * (e.g. Threads, Instagram, Facebook). No-ops in standard browsers.
 */
export function initInAppBrowserMode(): void {
  if (initialized || !isInAppBrowser()) {
    return;
  }
  initialized = true;

  document.documentElement.classList.add(ROOT_CLASS);
  applyInAppBrowserZoom();

  window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
      applyInAppBrowserZoom();
    }
  });

  window.addEventListener('orientationchange', () => {
    window.requestAnimationFrame(applyInAppBrowserZoom);
  });
}
