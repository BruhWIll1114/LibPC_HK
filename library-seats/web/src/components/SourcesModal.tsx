import { useEffect, useRef } from 'react';
import { useModalTransition } from '../hooks/useModalTransition';
import { MESSAGES, type Locale } from '../i18n/translations';

interface SourcesModalProps {
  locale: Locale;
  onClose: () => void;
}

export function SourcesModal({ locale, onClose }: SourcesModalProps) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const { isClosing, requestClose } = useModalTransition(onClose);
  const t = MESSAGES[locale];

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
        className={`modal modal--policy ${locale === 'en' ? 'modal--en' : 'modal--zh'}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="sources-modal-title"
      >
        <div className="modal__inner">
          <header className="modal__header">
            <div className="modal__header-text">
              <h2 id="sources-modal-title" className="modal__title">
                {t.sourcesTitle}
              </h2>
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

          <div className="policy-modal__body">
            {t.footerSources.map((source) => (
              <section key={source.url} className="policy-modal__section">
                <h3 className="policy-modal__heading">
                  <a
                    href={source.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="policy-modal__link"
                  >
                    <span className="policy-modal__link-text">
                      {source.label}
                    </span>
                    {'\u2060'}
                    <span className="modal__address-ext" aria-hidden="true">
                      ↗
                    </span>
                  </a>
                </h3>
                <p className="policy-modal__text">{source.description}</p>
              </section>
            ))}
          </div>

          <footer className="modal__footer">v{__APP_VERSION__}</footer>
        </div>
      </div>
    </div>
  );
}
