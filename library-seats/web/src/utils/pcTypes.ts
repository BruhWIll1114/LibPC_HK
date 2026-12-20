import type { LibrarySummary, WorkstationGroupSummary } from '../types/library';
import { parseHkTime } from './time';

export type PcTypeId = 'general' | 'cic' | 'youth' | 'children' | 'av';

export type PcTypeGroup = 'computer' | 'av';

export interface PcTypeDefinition {
  id: PcTypeId;
  group: PcTypeGroup;
  isAdultBorrowable: boolean;
}

export const PC_TYPES: readonly PcTypeDefinition[] = [
  { id: 'general', group: 'computer', isAdultBorrowable: true },
  { id: 'cic', group: 'computer', isAdultBorrowable: true },
  { id: 'youth', group: 'computer', isAdultBorrowable: false },
  { id: 'children', group: 'computer', isAdultBorrowable: false },
  { id: 'av', group: 'av', isAdultBorrowable: false },
];

export const DEFAULT_ADULT_PC_TYPES: readonly PcTypeId[] = PC_TYPES.filter(
  (t) => t.isAdultBorrowable,
).map((t) => t.id);

export const ALL_PC_TYPES: readonly PcTypeId[] = PC_TYPES.map((t) => t.id);

/**
 * Classifies an HKPL workstation group name (English + Traditional Chinese)
 * into HKPL-aligned PC type categories:
 * - Computers: General Computers, Computer & Information Centre, Young Adult, Children's
 * - Audio-visual: Audio-visual Stations
 *
 * Ordering matters:
 * - Children's / Young Adult rooms are checked first
 * - Audio-visual Stations are checked before Multimedia / AV Library
 * - Audio-visual Library Multimedia Computer stays in `general`
 */
export function classifyWorkstationGroup(
  group: Pick<WorkstationGroupSummary, 'groupName' | 'groupNameZh'>,
): PcTypeId {
  const en = (group.groupName ?? '').toLowerCase();
  const zh = group.groupNameZh ?? '';

  if (en.includes("children's") || en.includes('children') || zh.includes('兒童')) {
    return 'children';
  }

  if (en.includes('young adult') || zh.includes('青少年')) {
    return 'youth';
  }

  if (en.includes('audio-visual station') || zh.includes('視聽站')) {
    return 'av';
  }

  if (en.includes('multimedia computer') || zh.includes('多媒體資料電腦')) {
    return 'general';
  }

  if (en.includes('audio-visual library') || zh.includes('視聽資料圖書館')) {
    return 'av';
  }

  if (
    en.includes('computer & information centre') ||
    en.includes('computer and information centre') ||
    zh.includes('電腦資訊中心')
  ) {
    return 'cic';
  }

  // Adult Library, Adult Lending Library, Multimedia Library, Multimedia Resource Centre,
  // Reference / Central Reference Library, Newspapers & Periodicals, Basic Law Library,
  // Arts Resource Centre, Language Learning Centre, Hong Kong Literature Room,
  // Library Lobby, Create Info Zone, CHRC Computer, and general fallback
  return 'general';
}

export function isSamePcTypeSet(
  selected: ReadonlySet<PcTypeId>,
  target: readonly PcTypeId[],
): boolean {
  if (selected.size !== target.length) return false;
  return target.every((id) => selected.has(id));
}

export interface FilteredPeriodResult {
  sessionStart: string | null;
  sessionEnd: string | null;
  matchingGroups: WorkstationGroupSummary[];
  excludedGroups: WorkstationGroupSummary[];
  filteredFreeSeats: number;
}

export interface FilteredLibraryResult {
  library: LibrarySummary;
  matchingGroups: WorkstationGroupSummary[];
  excludedGroups: WorkstationGroupSummary[];
  filteredFreeSeats: number;
  nextPeriod: FilteredPeriodResult | null;
  matchesFilter: boolean;
}

function partitionWorkstationGroups(
  groups: WorkstationGroupSummary[],
  selectedTypes: ReadonlySet<PcTypeId>,
): {
  matchingGroups: WorkstationGroupSummary[];
  excludedGroups: WorkstationGroupSummary[];
  filteredFreeSeats: number;
} {
  const matchingGroups: WorkstationGroupSummary[] = [];
  const excludedGroups: WorkstationGroupSummary[] = [];

  for (const group of groups) {
    const category = classifyWorkstationGroup(group);
    if (selectedTypes.has(category)) {
      matchingGroups.push(group);
    } else {
      excludedGroups.push(group);
    }
  }

  const filteredFreeSeats = matchingGroups.reduce(
    (sum, g) => sum + g.availableCount,
    0,
  );

  return { matchingGroups, excludedGroups, filteredFreeSeats };
}

export function resolveActiveLibraryPeriod(
  library: LibrarySummary,
  nowMs: number,
): LibrarySummary {
  if (
    !library.isOpen ||
    !library.sessionEnd ||
    !library.nextPeriod ||
    library.nextPeriod.groups.length === 0
  ) {
    return library;
  }

  const currentEnd = parseHkTime(library.sessionEnd);
  const nextEnd = parseHkTime(library.nextPeriod.sessionEnd);
  if (
    currentEnd &&
    nowMs >= currentEnd.getTime() &&
    (!nextEnd || nowMs < nextEnd.getTime())
  ) {
    return {
      ...library,
      sessionStart: library.nextPeriod.sessionStart,
      sessionEnd: library.nextPeriod.sessionEnd,
      totalFreeSeats: library.nextPeriod.totalFreeSeats,
      groups: library.nextPeriod.groups,
      nextPeriod: null,
    };
  }

  return library;
}

export function applyPcTypeFilter(
  library: LibrarySummary,
  selectedTypes: ReadonlySet<PcTypeId>,
): FilteredLibraryResult {
  if (!library.isOpen || library.groups.length === 0) {
    return {
      library,
      matchingGroups: library.groups,
      excludedGroups: [],
      filteredFreeSeats: library.isOpen ? library.totalFreeSeats : 0,
      nextPeriod: null,
      matchesFilter: true,
    };
  }

  const { matchingGroups, excludedGroups, filteredFreeSeats } =
    partitionWorkstationGroups(library.groups, selectedTypes);

  const nextPeriod: FilteredPeriodResult | null =
    library.nextPeriod && library.nextPeriod.groups.length > 0
      ? {
          sessionStart: library.nextPeriod.sessionStart,
          sessionEnd: library.nextPeriod.sessionEnd,
          ...partitionWorkstationGroups(
            library.nextPeriod.groups,
            selectedTypes,
          ),
        }
      : null;

  return {
    library: {
      ...library,
      totalFreeSeats: filteredFreeSeats,
    },
    matchingGroups,
    excludedGroups,
    filteredFreeSeats,
    nextPeriod,
    matchesFilter: matchingGroups.length > 0,
  };
}
