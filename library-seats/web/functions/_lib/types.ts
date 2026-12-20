export interface KvNamespace {
  get<T = unknown>(key: string, type: 'json'): Promise<T | null>;
  get(key: string, type?: 'text'): Promise<string | null>;
  put(
    key: string,
    value: string,
    options?: { expirationTtl?: number },
  ): Promise<void>;
}

export interface PagesEnv {
  SEATS_KV?: KvNamespace;
  API_ORIGIN?: string;
}

export interface PagesFunctionContext {
  request: Request;
  env: PagesEnv;
  waitUntil?: (promise: Promise<unknown>) => void;
}

export interface WorkstationGroupSummary {
  groupId: string;
  groupName: string;
  groupNameZh: string;
  availableCount: number;
}

export interface PeriodSummary {
  sessionStart: string | null;
  sessionEnd: string | null;
  totalFreeSeats: number;
  groups: WorkstationGroupSummary[];
}

export interface OpeningHourEntry {
  dayLabel: string;
  dayLabelZh: string;
  timeText: string;
  timeTextZh: string;
}

export interface LibrarySummary {
  libraryCode: string;
  libraryDisplayName: string;
  libraryDisplayNameZh: string;
  district: string;
  districtZh: string;
  address: string;
  addressZh: string;
  isOpen: boolean;
  totalFreeSeats: number;
  groups: WorkstationGroupSummary[];
  sessionStart: string | null;
  sessionEnd: string | null;
  nextPeriod: PeriodSummary | null;
  sourceUpdatedAt: string | null;
  capturedAt: string | null;
  latitude: number | null;
  longitude: number | null;
  closingAt: string | null;
  openingHours: OpeningHourEntry[];
}
