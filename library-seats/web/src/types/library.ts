export interface WorkstationGroupSummary {
  groupId: string;
  groupName: string;
  groupNameZh?: string | null;
  availableCount: number;
}

export interface OpeningHourEntry {
  dayLabel: string;
  dayLabelZh: string;
  timeText: string;
  timeTextZh: string;
}

export interface PeriodSummary {
  sessionStart: string | null;
  sessionEnd: string | null;
  totalFreeSeats: number;
  groups: WorkstationGroupSummary[];
}

export interface LibrarySummary {
  libraryCode: string;
  libraryDisplayName: string;
  libraryDisplayNameZh?: string | null;
  district: string;
  districtZh?: string | null;
  address: string;
  addressZh?: string | null;
  isOpen: boolean;
  totalFreeSeats: number;
  groups: WorkstationGroupSummary[];
  sessionStart?: string | null;
  sessionEnd?: string | null;
  nextPeriod?: PeriodSummary | null;
  sourceUpdatedAt: string | null;
  capturedAt: string | null;
  /** Coordinates, closing time, and opening hours from HK gov data sources */
  latitude?: number | null;
  longitude?: number | null;
  distanceKm?: number | null;
  closingAt?: string | null;
  openingHours?: OpeningHourEntry[];
}

export interface SystemNotice {
  id: string;
  title: string;
  titleZh: string;
  url: string;
  urlZh: string;
  startDate: string;
  endDate: string;
}
