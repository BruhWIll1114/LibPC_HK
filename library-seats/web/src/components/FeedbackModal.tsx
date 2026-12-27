import { useEffect, useId, useRef, useState } from 'react';
import arrowForwardIos from '../assets/arrow-forward-ios.svg';
import {
  fetchFeedbackConfig,
  submitFeedback,
  type FeedbackCategory,
} from '../api/feedback';
import { useModalTransition } from '../hooks/useModalTransition';
import { MESSAGES, type Locale } from '../i18n/translations';

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      theme?: 'light' | 'dark' | 'auto';
      size?: 'normal' | 'compact' | 'flexible';
      callback?: (token: string) => void;
      'expired-callback'?: () => void;
      'error-callback'?: () => void;
    },
  ) => string;
  remove?: (widgetId: string) => void;
  reset?: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const BUILD_TURNSTILE_SITE_KEY = (
  import.meta.env.VITE_TURNSTILE_SITE_KEY ?? ''
).trim();
const TURNSTILE_SCRIPT_SRC =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const MIN_ANSWER_LEN = 5;
const MAX_ANSWER_LEN = 1000;
const CATEGORIES: readonly FeedbackCategory[] = ['bug', 'suggestion', 'other'];

interface FeedbackModalProps {
  locale: Locale;
  onClose: () => void;
}

export function FeedbackModal({ locale, onClose }: FeedbackModalProps) {
  const textareaRefs = useRef<Array<HTMLTextAreaElement | null>>([]);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const turnstileContainerRef = useRef<HTMLDivElement>(null);
  const turnstileWidgetIdRef = useRef<string | null>(null);
  const { isClosing, requestClose } = useModalTransition(onClose);
  const t = MESSAGES[locale];

  const [category, setCategory] = useState<FeedbackCategory>('bug');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [answers, setAnswers] = useState<string[]>(['']);
  const [website, setWebsite] = useState('');
  const [turnstileSiteKey, setTurnstileSiteKey] = useState(
    BUILD_TURNSTILE_SITE_KEY,
  );
  const [turnstileToken, setTurnstileToken] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const listId = useId();
  const honeypotId = useId();

  const questions = t.feedbackQuestions[category];
  const isLastStep = stepIndex >= questions.length - 1;
  const currentAnswer = answers[stepIndex] ?? '';
  const currentTrimmedLen = currentAnswer.trim().length;

  useEffect(() => {
    const target = textareaRefs.current[stepIndex];
    if (target && !submitted) {
      target.focus();
    }
  }, [stepIndex, category, submitted]);

  useEffect(() => {
    if (!dropdownOpen) return;

    function handlePointerDown(event: PointerEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node)
      ) {
        setDropdownOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.stopImmediatePropagation();
        setDropdownOpen(false);
      }
    }

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [dropdownOpen]);

  // Fallback: fetch public Turnstile site key from Worker runtime env if not baked at build time
  useEffect(() => {
    if (BUILD_TURNSTILE_SITE_KEY) return;
    const controller = new AbortController();
    fetchFeedbackConfig(controller.signal)
      .then(({ turnstileSiteKey: runtimeKey }) => {
        if (runtimeKey) setTurnstileSiteKey(runtimeKey);
      })
      .catch(() => {
        // Ignore config fetch errors
      });
    return () => controller.abort();
  }, []);

  // Load Cloudflare Turnstile once for the modal and keep it mounted across steps & categories
  useEffect(() => {
    if (!turnstileSiteKey || submitted) return;

    let cancelled = false;
    let widgetId: string | null = null;
    let attachedScript: HTMLScriptElement | null = null;

    function renderWidget() {
      if (cancelled || !window.turnstile || !turnstileContainerRef.current) {
        return;
      }
      widgetId = window.turnstile.render(turnstileContainerRef.current, {
        sitekey: turnstileSiteKey,
        theme: 'light',
        size: 'normal',
        callback: (token) => setTurnstileToken(token),
        'expired-callback': () => setTurnstileToken(''),
        'error-callback': () => setTurnstileToken(''),
      });
      turnstileWidgetIdRef.current = widgetId;
    }

    if (window.turnstile) {
      renderWidget();
    } else {
      let script = document.querySelector<HTMLScriptElement>(
        `script[src="${TURNSTILE_SCRIPT_SRC}"]`,
      );
      if (!script) {
        script = document.createElement('script');
        script.src = TURNSTILE_SCRIPT_SRC;
        script.async = true;
        script.defer = true;
        document.head.appendChild(script);
      }
      attachedScript = script;
      script.addEventListener('load', renderWidget, { once: true });
    }

    return () => {
      cancelled = true;
      if (attachedScript) {
        attachedScript.removeEventListener('load', renderWidget);
      }
      setTurnstileToken('');
      turnstileWidgetIdRef.current = null;
      if (widgetId && window.turnstile?.remove) {
        window.turnstile.remove(widgetId);
      }
    };
  }, [turnstileSiteKey, submitted]);

  function handleCategoryChange(nextCategory: FeedbackCategory) {
    setCategory(nextCategory);
    setDropdownOpen(false);
    setStepIndex(0);
    setAnswers(
      Array.from({ length: t.feedbackQuestions[nextCategory].length }, () => ''),
    );
    setErrorMsg(null);
  }

  function handleAnswerChange(idx: number, value: string) {
    setAnswers((prev) => {
      const next = Array.from(
        { length: Math.max(questions.length, prev.length) },
        (_, i) => prev[i] ?? '',
      );
      next[idx] = value;
      return next;
    });
    if (errorMsg) setErrorMsg(null);
  }

  const canProceed =
    !submitting &&
    !submitted &&
    currentTrimmedLen > 0 &&
    (!isLastStep || !turnstileSiteKey || turnstileToken.length > 0);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || submitted) return;

    if (currentTrimmedLen < MIN_ANSWER_LEN) {
      setErrorMsg(t.feedbackTooShort);
      return;
    }
    if (currentTrimmedLen > MAX_ANSWER_LEN) {
      setErrorMsg(t.feedbackTooLong);
      return;
    }

    if (!isLastStep) {
      setErrorMsg(null);
      setStepIndex((prev) => prev + 1);
      return;
    }

    if (turnstileSiteKey && turnstileToken.length === 0) {
      setErrorMsg(t.feedbackVerificationFailed);
      return;
    }

    const formattedMessage =
      questions.length === 1
        ? (answers[0] ?? '').trim()
        : questions
            .map((q, i) => `Q${i + 1}: ${q}\n${(answers[i] ?? '').trim()}`)
            .join('\n\n');

    setDropdownOpen(false);
    setSubmitting(true);
    setErrorMsg(null);

    try {
      const result = await submitFeedback({
        category,
        message: formattedMessage,
        website,
        turnstileToken: turnstileSiteKey ? turnstileToken : undefined,
        locale,
      });

      if (result.ok) {
        setSubmitted(true);
        return;
      }

      if (result.status === 429 || result.code === 'rate_limited') {
        setErrorMsg(t.feedbackRateLimited);
      } else if (result.code === 'too_short') {
        setErrorMsg(t.feedbackTooShort);
      } else if (result.status === 413 || result.code === 'too_long') {
        setErrorMsg(t.feedbackTooLong);
      } else if (result.code === 'verification_failed') {
        setErrorMsg(t.feedbackVerificationFailed);
        setTurnstileToken('');
        if (turnstileWidgetIdRef.current && window.turnstile?.reset) {
          window.turnstile.reset(turnstileWidgetIdRef.current);
        }
      } else {
        setErrorMsg(t.feedbackError);
      }
    } catch {
      setErrorMsg(t.feedbackError);
    } finally {
      setSubmitting(false);
    }
  }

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
        className={`modal modal--feedback ${locale === 'en' ? 'modal--en' : 'modal--zh'} ${
          submitted ? 'modal--feedback-sent' : ''
        }`}
        role="dialog"
        aria-modal="true"
        aria-label={t.feedbackTitle}
      >
        <div className="modal__inner">
          <div className="feedback-stage">
            <form
              className={`feedback-form ${
                submitting ? 'feedback-form--submitting' : ''
              } ${submitted ? 'feedback-form--exiting' : ''}`}
              onSubmit={handleSubmit}
              aria-hidden={submitted ? 'true' : undefined}
              noValidate
            >
              <div className="feedback-form__top-row">
                <div
                  className="feedback-category dropdown-filter"
                  ref={dropdownRef}
                >
                  <button
                    type="button"
                    className={`filter-trigger feedback-category__trigger ${
                      dropdownOpen ? 'filter-trigger--open' : ''
                    }`}
                    aria-haspopup="listbox"
                    aria-expanded={dropdownOpen}
                    aria-controls={listId}
                    aria-label={`${t.feedbackCategoryLabel}: ${t.feedbackCategories[category]}`}
                    disabled={submitting || submitted}
                    onClick={() => setDropdownOpen((prev) => !prev)}
                  >
                    <span className="filter-trigger__text">
                      {t.feedbackCategories[category]}
                    </span>
                    <span
                      className={`filter-chevron feedback-category__chevron ${
                        dropdownOpen ? 'filter-chevron--up' : ''
                      }`}
                      aria-hidden="true"
                    >
                      <img
                        src={arrowForwardIos}
                        alt=""
                        width={33}
                        height={33}
                        className="filter-chevron__img"
                      />
                    </span>
                  </button>

                  {dropdownOpen && !submitting && !submitted && (
                    <ul
                      id={listId}
                      className="dropdown-panel feedback-category__panel"
                      role="listbox"
                      aria-label={t.feedbackCategoryLabel}
                    >
                      {CATEGORIES.map((item) => {
                        const isSelected = category === item;
                        return (
                          <li key={item} role="presentation">
                            <button
                              type="button"
                              role="option"
                              aria-selected={isSelected}
                              className={`dropdown-panel__option ${
                                isSelected ? 'dropdown-panel__option--selected' : ''
                              }`}
                              onClick={() => handleCategoryChange(item)}
                            >
                              {t.feedbackCategories[item]}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                {stepIndex > 0 && !submitting && (
                  <button
                    type="button"
                    className="feedback-modal__back"
                    onClick={() => {
                      setErrorMsg(null);
                      setStepIndex((prev) => Math.max(0, prev - 1));
                    }}
                  >
                    <svg
                      className="feedback-modal__back-chevron"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.8"
                      strokeLinecap="square"
                      strokeLinejoin="miter"
                      aria-hidden="true"
                    >
                      <path d="M15.5 4.5L8 12L15.5 19.5" />
                    </svg>
                    <span>{t.feedbackBack}</span>
                  </button>
                )}
              </div>

              <div className="feedback-question-stage">
                {questions.map((question, idx) => {
                  const isActive = idx === stepIndex;
                  const stateClass = isActive
                    ? 'feedback-question-slide--active'
                    : idx < stepIndex
                      ? 'feedback-question-slide--past'
                      : 'feedback-question-slide--next';
                  const value = answers[idx] ?? '';

                  return (
                    <div
                      key={`${category}-${idx}`}
                      className={`feedback-question-slide ${stateClass}`}
                      aria-hidden={!isActive ? 'true' : undefined}
                    >
                      <div className="feedback-box">
                        {question && (
                          <div className="feedback-box__prompt">{question}</div>
                        )}
                        <div className="feedback-form__input-wrap">
                          <textarea
                            ref={(el) => {
                              textareaRefs.current[idx] = el;
                            }}
                            className="feedback-form__textarea"
                            maxLength={MAX_ANSWER_LEN}
                            aria-label={question || t.feedbackTitle}
                            tabIndex={isActive ? undefined : -1}
                            value={value}
                            disabled={submitting || submitted || !isActive}
                            onChange={(e) =>
                              handleAnswerChange(idx, e.target.value)
                            }
                            required={isActive}
                          />

                          {!value && (
                            <span
                              className="feedback-form__placeholder"
                              aria-hidden="true"
                            >
                              <span>{t.feedbackMessagePlaceholder}</span>
                              <span className="feedback-form__ellipsis">
                                <span className="feedback-form__ellipsis-dot">
                                  .
                                </span>
                                <span className="feedback-form__ellipsis-dot">
                                  .
                                </span>
                                <span className="feedback-form__ellipsis-dot">
                                  .
                                </span>
                              </span>
                            </span>
                          )}

                          {isActive && errorMsg && (
                            <p className="feedback-form__error" role="alert">
                              {errorMsg}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Hidden honeypot field for basic bot filtering */}
              <div className="feedback-form__hp" aria-hidden="true">
                <label htmlFor={honeypotId}>Website</label>
                <input
                  id={honeypotId}
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                />
              </div>

              <div className="feedback-form__actions">
                {turnstileSiteKey && (
                  <div
                    ref={turnstileContainerRef}
                    className="feedback-form__turnstile"
                  />
                )}

                <button
                  type="submit"
                  className={`feedback-modal__submit ${
                    submitting ? 'feedback-modal__submit--loading' : ''
                  }`}
                  disabled={!canProceed}
                  aria-busy={submitting}
                  aria-label={
                    submitting
                      ? t.feedbackSubmitting
                      : isLastStep
                        ? t.feedbackSubmit
                        : t.feedbackContinue
                  }
                >
                  {submitting ? (
                    <span className="feedback-modal__dots" aria-hidden="true">
                      <span className="feedback-modal__dot" />
                      <span className="feedback-modal__dot" />
                      <span className="feedback-modal__dot" />
                    </span>
                  ) : (
                    <>
                      <span className="feedback-modal__submit-text">
                        {isLastStep ? t.feedbackSubmit : t.feedbackContinue}
                      </span>
                      <svg
                        className="feedback-modal__submit-chevron"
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
                    </>
                  )}
                </button>
              </div>
            </form>

            <div
              className={`feedback-modal__success ${
                submitted ? 'feedback-modal__success--visible' : ''
              }`}
              role="status"
              aria-live="polite"
              aria-hidden={!submitted ? 'true' : undefined}
            >
              <p className="feedback-modal__success-line">
                {t.feedbackSuccessTitle}
              </p>
              <p className="feedback-modal__success-line">
                {t.feedbackSuccessBody}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
