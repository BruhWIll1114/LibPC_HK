import type { SystemNotice } from '../types/library';

export async function fetchNotices(
  signal?: AbortSignal,
): Promise<SystemNotice[]> {
  const response = await fetch('/api/notices', {
    signal,
    cache: 'no-store',
  });

  if (!response.ok) {
    return [];
  }

  const data = (await response.json()) as unknown;
  return Array.isArray(data) ? (data as SystemNotice[]) : [];
}
