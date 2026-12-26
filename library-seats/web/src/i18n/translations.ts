import type { FeedbackCategory } from '../api/feedback';
import type { PcTypeId } from '../utils/pcTypes';

export type Locale = 'zh-HK' | 'en';

export const DEFAULT_LOCALE: Locale = 'zh-HK';
const LOCALE_STORAGE_KEY = 'hklibpc_locale';

export function getInitialLocale(): Locale {
  try {
    const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved === 'zh-HK' || saved === 'en') {
      return saved;
    }
  } catch {
    // Ignore storage access errors
  }
  return DEFAULT_LOCALE;
}

export function saveLocale(locale: Locale): void {
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Ignore storage access errors
  }
}

export interface PcTypeLabel {
  label: string;
  shortLabel: string;
  description: string;
}

export interface FooterSourceLink {
  label: string;
  description: string;
  url: string;
}

export interface PrivacySection {
  heading: string;
  body: string;
}

export interface Messages {
  pageTitle: string;
  appTitle: string;
  appSubtitle: string;
  searchPrefix: string;
  searchPlaceholder: string;
  searchAria: string;
  clearSearch: string;
  districtLabel: string;
  districtButtonLabel: string;
  allDistricts: string;
  pcTypeLabel: string;
  pcTypeSelectedCount: (selected: number, total: number) => string;
  pcTypePresetDefault: string;
  pcTypeSelectAll: string;
  pcTypes: Record<PcTypeId, PcTypeLabel>;
  switchLangLabel: string;
  switchLangAria: string;
  loadingState: string;
  errorPrefix: string;
  errorFallback: string;
  retry: string;
  emptyAll: string;
  emptyInDistrict: (district: string) => string;
  emptyFiltered: string;
  emptyNoPcType: string;
  resetFilters: string;
  noticeBadge: string;
  noticeRegionAria: string;
  librariesAria: string;
  openStatus: string;
  closedStatus: string;
  closedTopStatus: string;
  closedStamp: string;
  staleTag: string;
  distancePrefix: string;
  distanceSuffix: string;
  closingPrefix: string;
  closingSuffix: string;
  countPrefix: string;
  countSuffix: (count: number) => string;
  countSuffixLines: (count: number) => [string, string];
  cardAriaLabel: (name: string, status: string) => string;
  modalClose: string;
  modalAddress: string;
  modalOpenMapHint: string;
  modalOpeningHours: string;
  modalBookPc: string;
  modalBookUrl: string;
  modalWorkstations: string;
  modalOtherWorkstations: string;
  modalTotalSeats: string;
  modalFilteredNotice: string;
  modalCurrentPeriodPrefix: string;
  modalNextPeriodPrefix: string;
  modalPeriodAvailableSuffix: string;
  modalCurrentPeriodFallback: string;
  modalNextPeriodFallback: string;
  modalNextPeriodUpdating: string;
  modalExpandNextPeriod: string;
  modalCollapseNextPeriod: string;
  modalNoGroupsOpen: string;
  modalClosedNote: string;
  modalSeatsUnit: (count: number) => string;
  footerSourcesLabel: string;
  sourcesTitle: string;
  footerSources: readonly FooterSourceLink[];
  footerPrivacyLabel: string;
  privacyTitle: string;
  privacySections: readonly PrivacySection[];
  footerGithubLabel: string;
  footerGithubAria: string;
  footerContactLabel: string;
  footerContactAria: string;
  footerFeedbackLabel: string;
  feedbackTitle: string;
  feedbackCategoryLabel: string;
  feedbackCategories: Record<FeedbackCategory, string>;
  feedbackQuestions: Record<FeedbackCategory, readonly string[]>;
  feedbackMessagePlaceholder: string;
  feedbackContinue: string;
  feedbackBack: string;
  feedbackSubmit: string;
  feedbackSubmitting: string;
  feedbackSuccessTitle: string;
  feedbackSuccessBody: string;
  feedbackTooShort: string;
  feedbackTooLong: string;
  feedbackVerificationFailed: string;
  feedbackRateLimited: string;
  feedbackError: string;
  footerVersionAria: string;
  changelogTitle: string;
}

export const MESSAGES: Record<Locale, Messages> = {
  'zh-HK': {
    pageTitle: '圖電通 - 香港公共圖書館電腦設施查詢系統',
    appTitle: '圖電通 - 香港公共圖書館電腦設施查詢系統',
    appSubtitle: '圖電通 - 香港公共圖書館電腦設施查詢系統',
    searchPrefix: '搜尋',
    searchPlaceholder: '圖書館',
    searchAria: '搜尋圖書館名稱（支援英文、繁體及簡體中文）',
    clearSearch: '清除搜尋',
    districtLabel: '地區',
    districtButtonLabel: '全部地區',
    allDistricts: '全部地區',
    pcTypeLabel: '電腦種類',
    pcTypeSelectedCount: (selected, total) => `已選 ${selected} / ${total} 項`,
    pcTypePresetDefault: '一般常用',
    pcTypeSelectAll: '全部種類',
    pcTypes: {
      general: {
        label: '一般電腦',
        shortLabel: '一般電腦',
        description: '上網・Office・多媒體・參考區',
      },
      cic: {
        label: '電腦資訊中心',
        shortLabel: '電腦資訊中心',
        description: '含 Adobe 設計軟件・文件掃描',
      },
      youth: {
        label: '青少年電腦',
        shortLabel: '青少年電腦',
        description: '青少年圖書館（12–17歲）',
      },
      children: {
        label: '兒童電腦',
        shortLabel: '兒童電腦',
        description: '兒童圖書館（12歲或以下）',
      },
      av: {
        label: '視聽站',
        shortLabel: '視聽站',
        description: '觀看或聆聽館藏影音資料',
      },
    },
    switchLangLabel: 'ENG',
    switchLangAria: 'Switch language to English',
    loadingState: '正在載入圖書館電腦座位資料…',
    errorPrefix: '無法連接座位資料服務：',
    errorFallback: '載入圖書館資料失敗',
    retry: '重試',
    emptyAll: '暫時沒有圖書館資料。',
    emptyInDistrict: (district) => `「${district}」暫時沒有圖書館資料。`,
    emptyFiltered: '沒有符合搜尋或篩選條件的圖書館。',
    emptyNoPcType: '請在「電腦種類」選擇最少一項。',
    resetFilters: '重設',
    noticeBadge: '館方通告',
    noticeRegionAria: '香港公共圖書館館方通告',
    librariesAria: '圖書館列表',
    openStatus: '開放中',
    closedStatus: '閉館中',
    closedTopStatus: '閉館中',
    closedStamp: '閉館中',
    staleTag: '資料較舊',
    distancePrefix: '距離你',
    distanceSuffix: '',
    closingPrefix: '',
    closingSuffix: '後閉館',
    countPrefix: '目前有',
    countSuffix: () => '部可租借電腦',
    countSuffixLines: () => ['部可租借電腦', ''],
    cardAriaLabel: (name, status) => `${name}，${status}，按此查看詳情`,
    modalClose: '關閉',
    modalAddress: '地址',
    modalOpenMapHint: '在地圖中開啟',
    modalOpeningHours: '開放時間',
    modalBookPc: '預約電腦設施',
    modalBookUrl: 'https://sls.hkpl.gov.hk/computer-booking/tc/booking.html',
    modalWorkstations: '已選電腦種類',
    modalOtherWorkstations: '其他電腦種類（未勾選）',
    modalTotalSeats: '合計可用',
    modalFilteredNotice: '按所選電腦種類計算',
    modalCurrentPeriodPrefix: '現時',
    modalNextPeriodPrefix: '陣間',
    modalPeriodAvailableSuffix: '可用',
    modalCurrentPeriodFallback: '現時可用',
    modalNextPeriodFallback: '陣間可用',
    modalNextPeriodUpdating: '下一時段資料更新中…',
    modalExpandNextPeriod: '展開下一時段詳情',
    modalCollapseNextPeriod: '收合下一時段詳情',
    modalNoGroupsOpen: '暫無分區電腦座位明細',
    modalClosedNote: '此圖書館目前已經閉館',
    modalSeatsUnit: (count) => `${count}部`,
    footerSourcesLabel: '資料來源',
    sourcesTitle: '資料來源',
    footerSources: [
      {
        label: '香港公共圖書館',
        description: '',
        url: 'https://www.hkpl.gov.hk/tc/locations/opening-hours.html',
      },
      {
        label: '資料一線通 DATA.GOV.HK',
        description: '',
        url: 'https://data.gov.hk/tc/',
      },
      {
        label: '空間數據共享平台 CSDI',
        description: '',
        url: 'https://portal.csdi.gov.hk/',
      },
    ],
    footerPrivacyLabel: '私隱及免責聲明',
    privacyTitle: '私隱及免責聲明',
    privacySections: [
      {
        heading: '定位權限與私隱',
        body: '瀏覽器定位純屬自願。如您允許定位，座標僅在您的裝置瀏覽器內計算圖書館約略距離及作由近至遠排序，絕不會傳送至伺服器、記錄或儲存。如拒絕或關閉定位，系統只會隱藏距離顯示，所有其他功能維持正常運作。',
      },
      {
        heading: '本地儲存與 Cookies',
        body: '本網站僅使用瀏覽器 localStorage 記住您選擇的介面語言（繁體中文／英文），不使用任何追蹤 Cookies、廣告分析或帳戶系統。',
      },
      {
        heading: '非官方資訊與免責聲明',
        body: '本網站為獨立開發之開放數據查詢工具，並非香港特別行政區政府、康樂及文化事務署或香港公共圖書館之官方網站。座位及開放時間資料按原樣定期更新，僅供參考，實際情況及預約請以香港公共圖書館官方網站為準。',
      },
      {
        heading: '第三方連結',
        body: '點擊圖書館地址（Google 地圖）或「預約電腦設施」（香港公共圖書館）將開啟第三方外部網站，其內容及私隱政策均由相關機構負責。',
      },
      {
        heading: '意見回饋',
        body: '只有當您主動提交「意見回饋」表格時，您輸入的內容及選填聯絡方式才會傳送至管理員作跟進及改善網站，不會作任何其他用途。',
      },
    ],
    footerGithubLabel: 'GitHub',
    footerGithubAria: '在 GitHub 查看原始碼',
    footerContactLabel: '電郵',
    footerContactAria: '聯絡電郵：contact@hklibpc.com',
    footerFeedbackLabel: '意見回饋',
    feedbackTitle: '意見回饋',
    feedbackCategoryLabel: '回饋類型',
    feedbackCategories: {
      bug: '問題回報',
      suggestion: '功能建議',
      other: '其他',
    },
    feedbackQuestions: {
      bug: ['是如何觸發這問題的？'],
      suggestion: [
        '加入哪些功能會令你覺得更加方便？',
        '這些功能會在什麼時候派上用場？',
      ],
      other: [''],
    },
    feedbackMessagePlaceholder: '請說',
    feedbackContinue: '繼續',
    feedbackBack: '返回',
    feedbackSubmit: '送出',
    feedbackSubmitting: '傳送中…',
    feedbackSuccessTitle: '回饋已發送',
    feedbackSuccessBody: '感謝協助改善圖電通',
    feedbackTooShort: '請輸入至少 5 個字',
    feedbackTooLong: '內容過長，請精簡至 1000 字內',
    feedbackVerificationFailed: '驗證失敗，請重試',
    feedbackRateLimited: '提交過於頻繁，請稍後再試',
    feedbackError: '傳送失敗，請稍後再試',
    footerVersionAria: '查看版本更新紀錄',
    changelogTitle: '版本更新紀錄',
  },
  en: {
    pageTitle: 'HKLibPC - HKPL Computer Facilities Enquiry System',
    appTitle: 'HKLibPC - HKPL Computer Facilities Enquiry System',
    appSubtitle: 'HKLibPC - HKPL Computer Facilities Enquiry System',
    searchPrefix: 'Search',
    searchPlaceholder: 'Library',
    searchAria: 'Search library name in English, Traditional, or Simplified Chinese',
    clearSearch: 'Clear search',
    districtLabel: 'District',
    districtButtonLabel: 'DISTRICTS',
    allDistricts: 'All Districts',
    pcTypeLabel: 'TYPES',
    pcTypeSelectedCount: (selected, total) => `${selected} / ${total} selected`,
    pcTypePresetDefault: 'Default',
    pcTypeSelectAll: 'Select All',
    pcTypes: {
      general: {
        label: 'General Computers',
        shortLabel: 'General PC',
        description: 'Internet, MS Office & e-resources',
      },
      cic: {
        label: 'Computer & Info Centre',
        shortLabel: 'Computer Centre',
        description: 'Includes Adobe apps & scanning',
      },
      youth: {
        label: 'Young Adult Computers',
        shortLabel: 'Young Adult',
        description: 'Young Adult Library (ages 12–17)',
      },
      children: {
        label: "Children's Computers",
        shortLabel: "Children's",
        description: "Children's Library (ages 12 & under)",
      },
      av: {
        label: 'Audio-visual Stations',
        shortLabel: 'AV Station',
        description: 'Watch or listen to library media',
      },
    },
    switchLangLabel: '中文',
    switchLangAria: '切換至繁體中文',
    loadingState: 'Loading library computer availability…',
    errorPrefix: 'Could not reach the seat API: ',
    errorFallback: 'Failed to load libraries',
    retry: 'Retry',
    emptyAll: 'No libraries found.',
    emptyInDistrict: (district) => `No libraries found in ${district}.`,
    emptyFiltered: 'No libraries match your search or filter.',
    emptyNoPcType: 'Please select at least one PC type.',
    resetFilters: 'RESET',
    noticeBadge: 'NOTICE',
    noticeRegionAria: 'HKPL System and Holiday Notices',
    librariesAria: 'Libraries',
    openStatus: 'Open',
    closedStatus: 'Closed',
    closedTopStatus: 'CLOSED',
    closedStamp: 'CLOSED',
    staleTag: 'Stale',
    distancePrefix: '',
    distanceSuffix: ' Away',
    closingPrefix: 'Closed After ',
    closingSuffix: '',
    countPrefix: '',
    countSuffix: (count) =>
      count === 1 ? 'Computer Available now' : 'Computers Available now',
    countSuffixLines: (count) => [
      count === 1 ? 'Computer' : 'Computers',
      'Available now',
    ],
    cardAriaLabel: (name, status) => `${name}, ${status}, view seat details`,
    modalClose: 'Close',
    modalAddress: 'Address',
    modalOpenMapHint: 'Open in Maps',
    modalOpeningHours: 'Opening hours',
    modalBookPc: 'Book a Computer',
    modalBookUrl: 'https://sls.hkpl.gov.hk/computer-booking/en/booking.html',
    modalWorkstations: 'Selected PC types',
    modalOtherWorkstations: 'Other PC types (unselected)',
    modalTotalSeats: 'Total available',
    modalFilteredNotice: 'Based on selected PC types',
    modalCurrentPeriodPrefix: 'Now',
    modalNextPeriodPrefix: 'Next',
    modalPeriodAvailableSuffix: 'Available',
    modalCurrentPeriodFallback: 'Available Now',
    modalNextPeriodFallback: 'Next Period Available',
    modalNextPeriodUpdating: 'Next period updating…',
    modalExpandNextPeriod: 'Expand next period details',
    modalCollapseNextPeriod: 'Collapse next period details',
    modalNoGroupsOpen: 'No workstation group breakdown available.',
    modalClosedNote: 'This library is currently closed',
    modalSeatsUnit: (count) => `${count} PC`,
    footerSourcesLabel: 'Data Sources',
    sourcesTitle: 'Data Sources',
    footerSources: [
      {
        label: 'LCSD / HKPL',
        description:
          'Regular and holiday opening hours across Hong Kong Public Libraries branches.',
        url: 'https://www.hkpl.gov.hk/en/locations/opening-hours.html',
      },
      {
        label: 'DATA.GOV.HK',
        description:
          'Open data feeds for HKPL computer facility availability and Hong Kong public holidays.',
        url: 'https://data.gov.hk/en/',
      },
      {
        label: 'CSDI Portal',
        description:
          'Hong Kong Public Libraries geographic coordinates used for in-browser distance sorting.',
        url: 'https://portal.csdi.gov.hk/',
      },
    ],
    footerPrivacyLabel: 'Privacy & Disclaimer',
    privacyTitle: 'Privacy & Disclaimer',
    privacySections: [
      {
        heading: 'Optional Location & Privacy',
        body: 'Browser location access is completely optional. When permitted, your coordinates are processed strictly inside your browser to estimate distance and sort nearby libraries — they are never transmitted to any server, logged, or stored. Denying permission simply hides the distance indicator while all other features continue working normally.',
      },
      {
        heading: 'Local Storage & Cookies',
        body: 'This site only stores your display language preference (zh-HK / en) in browser localStorage. No tracking cookies, analytics scripts, or user accounts are used.',
      },
      {
        heading: 'Unofficial Tool & Data Disclaimer',
        body: 'This is an independent open-data web app and is not affiliated with the Hong Kong SAR Government, LCSD, or HKPL. Availability and hours are updated periodically and provided "as is" for reference only. Please verify live availability and complete reservations on the official HKPL booking portal.',
      },
      {
        heading: 'External Links',
        body: 'Links to Google Maps and the HKPL computer booking portal open external third-party websites governed by their own terms and privacy policies.',
      },
      {
        heading: 'Feedback Submissions',
        body: 'Feedback text and any optional contact details are only transmitted when you explicitly submit the Feedback form, and are used solely to investigate issues and improve the site.',
      },
    ],
    footerGithubLabel: 'GitHub',
    footerGithubAria: 'View source code on GitHub',
    footerContactLabel: 'Email',
    footerContactAria: 'Contact email: contact@hklibpc.com',
    footerFeedbackLabel: 'Feedback',
    feedbackTitle: 'Feedback',
    feedbackCategoryLabel: 'Category',
    feedbackCategories: {
      bug: 'Bug Report',
      suggestion: 'Suggestion',
      other: 'Other',
    },
    feedbackQuestions: {
      bug: ['How was this issue triggered?'],
      suggestion: [
        'What features would make this more convenient for you?',
        'When would you use these features?',
      ],
      other: [''],
    },
    feedbackMessagePlaceholder: 'Write here',
    feedbackContinue: 'Continue',
    feedbackBack: 'Back',
    feedbackSubmit: 'Send',
    feedbackSubmitting: 'Sending…',
    feedbackSuccessTitle: 'Feedback Sent',
    feedbackSuccessBody: 'Thank you for improving HKLibPC',
    feedbackTooShort: 'Please enter at least 5 characters',
    feedbackTooLong: 'Message is too long (max 1000 characters)',
    feedbackVerificationFailed: 'Verification failed, please try again',
    feedbackRateLimited: 'Too many submissions, please try again later',
    feedbackError: 'Failed to send, please try again later',
    footerVersionAria: 'View version changelog',
    changelogTitle: 'Version Changelog',
  },
};

const CJK_REGEX = /[\u3400-\u9fff]/;

const DISTRICT_ZH_MAP: Record<string, string> = {
  'central and western': '中西區',
  'central and west': '中西區',
  'central western': '中西區',
  'central west': '中西區',
  eastern: '東區',
  east: '東區',
  southern: '南區',
  south: '南區',
  'wan chai': '灣仔',
  wanchai: '灣仔',
  'sham shui po': '深水埗',
  shamshuipo: '深水埗',
  'kowloon city': '九龍城',
  'kwun tong': '觀塘',
  'wong tai sin': '黃大仙',
  'yau tsim mong': '油尖旺',
  islands: '離島',
  island: '離島',
  'kwai tsing': '葵青',
  kwaitsing: '葵青',
  north: '北區',
  northern: '北區',
  'sai kung': '西貢',
  saikung: '西貢',
  'sha tin': '沙田',
  shatin: '沙田',
  'tai po': '大埔',
  taipo: '大埔',
  'tsuen wan': '荃灣',
  tsuenwan: '荃灣',
  'tuen mun': '屯門',
  tuenmun: '屯門',
  'yuen long': '元朗',
  yuenlong: '元朗',
};

const KEEP_DISTRICT_SUFFIX_ZH = new Set(['中西區', '東區', '南區', '北區']);

function normalizeKey(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function shortenZhDistrict(name: string): string {
  const trimmed = name.trim();
  if (KEEP_DISTRICT_SUFFIX_ZH.has(trimmed)) {
    return trimmed;
  }
  return trimmed.replace(/區$/, '');
}

export function formatDistrictName(
  district: string,
  locale: Locale,
  districtZh?: string | null,
): string {
  const trimmed = district.trim();
  if (!trimmed && !districtZh?.trim()) return '';

  if (locale === 'zh-HK') {
    if (districtZh?.trim()) return shortenZhDistrict(districtZh);
    if (CJK_REGEX.test(trimmed)) return shortenZhDistrict(trimmed);
    const base = normalizeKey(trimmed)
      .replace(/\s*&\s*/g, ' and ')
      .replace(/[-/]+/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/\s*(district|dist\.?)$/, '')
      .trim();
    return DISTRICT_ZH_MAP[base] ?? trimmed;
  }

  return trimmed.replace(/\s+(District|Dist\.?)$/i, '');
}

export function formatLibraryName(
  displayName: string,
  locale: Locale,
  displayNameZh?: string | null,
): string {
  const trimmed = displayName.trim();
  if (locale === 'zh-HK' && displayNameZh?.trim()) {
    return displayNameZh.trim();
  }
  return trimmed;
}

export interface SplitEnglishTitle {
  main: string;
  sub: string;
}

export function splitEnglishLibraryName(name: string): SplitEnglishTitle {
  const trimmed = name.trim();
  const suffixMatch = trimmed.match(/^(.*?)\s+(Public Library|Central Library|Library)$/i);
  if (suffixMatch && suffixMatch[1].trim()) {
    return {
      main: suffixMatch[1].trim().toUpperCase(),
      sub: suffixMatch[2].trim().toUpperCase(),
    };
  }
  return {
    main: trimmed.toUpperCase(),
    sub: '',
  };
}

export function formatGroupName(
  groupName: string,
  locale: Locale,
  groupNameZh?: string | null,
): string {
  const enClean = groupName.trim().replace(/\s+/g, ' ');
  const zhClean = groupNameZh?.trim().replace(/\s+/g, ' ') ?? '';

  if (locale === 'zh-HK' && zhClean) {
    return zhClean
      .replace(/^地下\s*/, 'G/F ')
      .replace(/^(\d+)樓\s*/, '$1/F ')
      .replace(/^([Gg]\/[Ff]|\d+\/[Ff])\s*/, (_, floor: string) => `${floor.toUpperCase()} `)
      .replace(/^平台\s*/, '平台 ')
      .replace(/([\u3400-\u9fff])([A-Za-z])$/, '$1 $2');
  }

  return enClean.replace(
    /^([Gg]\/[Ff]|\d+\/[Ff])\s*/,
    (_, floor: string) => `${floor.toUpperCase()} `,
  );
}

export function hasCjk(text: string): boolean {
  return CJK_REGEX.test(text);
}
