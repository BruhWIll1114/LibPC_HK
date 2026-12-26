import type { Locale } from '../i18n/translations';

export type FeedbackCategory = 'bug' | 'suggestion' | 'other';

export interface FeedbackSubmission {
  category: FeedbackCategory;
  message: string;
  contact?: string;
  website: string;
  turnstileToken?: string;
  locale: Locale;
}

export type FeedbackErrorCode =
  | 'too_short'
  | 'too_long'
  | 'verification_failed'
  | 'rate_limited'
  | 'delivery_failed';

export interface FeedbackSubmitResult {
  ok: boolean;
  status: number;
  code?: FeedbackErrorCode;
}

export async function submitFeedback(
  payload: FeedbackSubmission,
): Promise<FeedbackSubmitResult> {
  const response = await fetch('/api/feedback', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  let code: FeedbackErrorCode | undefined;
  if (!response.ok) {
    try {
      const data = (await response.json()) as { code?: FeedbackErrorCode };
      code = data.code;
    } catch {
      // Ignore non-JSON error responses
    }
  }

  return {
    ok: response.ok,
    status: response.status,
    code,
  };
}
