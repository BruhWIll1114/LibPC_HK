import type { LibrarySummary } from '../types/library';

export async function fetchLibraries(
  signal?: AbortSignal,
): Promise<LibrarySummary[]> {
  const response = await fetch('/api/libraries', {
    signal,
    cache: 'no-store',
  });

  if (!response.ok) {
    throw new Error(`API error: ${response.status} ${response.statusText}`);
  }

  return (await response.json()) as LibrarySummary[];
}
