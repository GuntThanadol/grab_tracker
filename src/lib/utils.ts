import { Entry } from '@/types';
import { IS_PUBLIC_MULTI_USER } from '@/lib/appConfig';

/**
 * Historical daily completed trips extracted from official Grab Weekly Incentive PDFs
 * (2026-W16 through 2026-W46: 21 Apr 2026 – 13 Nov 2026)
 */
export const HISTORICAL_TRIPS_BY_DATE: Record<string, number> = {
  // W17 (20-26 Apr 2026)
  '2026-04-21': 1,
  '2026-04-22': 9,
  '2026-04-23': 8,
  '2026-04-24': 8,
  // W18 (27 Apr - 3 May 2026)
  '2026-04-27': 11,
  '2026-04-28': 10,
  '2026-04-29': 10,
  '2026-04-30': 8,
  '2026-05-01': 11,
  // W19 (4-10 May 2026)
  '2026-05-04': 13,
  '2026-05-05': 8,
  '2026-05-06': 11,
  '2026-05-07': 10,
  '2026-05-08': 11,
  // W20 (11-17 May 2026)
  '2026-05-11': 12,
  '2026-05-13': 16,
  '2026-05-14': 8,
  '2026-05-15': 8,
  // W21 (18-24 May 2026)
  '2026-05-18': 7,
  '2026-05-19': 9,
  '2026-05-21': 11,
  '2026-05-22': 11,
  // W22 (25-31 May 2026)
  '2026-05-25': 12,
  '2026-05-26': 10,
  '2026-05-27': 8,
  '2026-05-28': 15,
  '2026-05-29': 8,
  // W23 (1-7 Jun 2026)
  '2026-06-01': 10,
  '2026-06-02': 7,
  '2026-06-03': 12,
  '2026-06-04': 11,
  '2026-06-05': 8,
  // W24 (8-14 Jun 2026)
  '2026-06-08': 7,
  '2026-06-09': 9,
  '2026-06-10': 11,
  '2026-06-11': 10,
  '2026-06-12': 6,
  // W25 (15-21 Jun 2026)
  '2026-06-15': 12,
  '2026-06-16': 9,
  '2026-06-17': 10,
  '2026-06-18': 8,
  '2026-06-19': 11,
  // W26 (22-28 Jun 2026)
  '2026-06-22': 9,
  '2026-06-23': 7,
  '2026-06-24': 12,
  '2026-06-25': 6,
  '2026-06-26': 10,
  // W27 (29 Jun - 5 Jul 2026)
  '2026-06-29': 6,
  '2026-06-30': 12,
  '2026-07-01': 11,
  // W29 (13-19 Jul 2026)
  '2026-07-13': 7,
  '2026-07-14': 6,
  '2026-07-15': 7,
  '2026-07-16': 9,
  '2026-07-17': 8,
  // W30 (20-26 Jul 2026)
  '2026-07-20': 12,
  '2026-07-21': 8,
  '2026-07-22': 8,
  '2026-07-23': 9,
  '2026-07-24': 9,
  // W31 (27 Jul - 2 Aug 2026)
  '2026-07-27': 9,
  '2026-07-28': 4,
  '2026-07-29': 9,
  '2026-07-31': 7,
  // W32 (3-9 Aug 2026)
  '2026-08-03': 11,
  '2026-08-04': 11,
  '2026-08-05': 12,
  '2026-08-06': 9,
  // W33 (10-16 Aug 2026)
  '2026-08-10': 7,
  '2026-08-11': 8,
  // W34 (17-23 Aug 2026)
  '2026-08-17': 8,
  '2026-08-18': 10,
  '2026-08-19': 7,
  '2026-08-20': 7,
  '2026-08-21': 8,
  // W35 (24-30 Aug 2026)
  '2026-08-25': 9,
  '2026-08-26': 7,
  '2026-08-27': 9,
  '2026-08-28': 10,
  // W36 (31 Aug - 6 Sep 2026)
  '2026-08-31': 11,
  '2026-09-01': 11,
  '2026-09-02': 11,
  '2026-09-03': 9,
  '2026-09-04': 9,
  // W38 (14-20 Sep 2026)
  '2026-09-15': 7,
  '2026-09-16': 6,
  '2026-09-17': 7,
  // W39 (21-27 Sep 2026)
  '2026-09-22': 7,
  '2026-09-23': 10,
  '2026-09-24': 6,
  // W40 (28 Sep - 4 Oct 2026)
  '2026-10-01': 7,
  '2026-10-02': 9,
  // W43 (19-25 Oct 2026)
  '2026-10-21': 8,
  // W44 (26 Oct - 1 Nov 2026)
  '2026-10-26': 9,
  '2026-10-27': 10,
  '2026-10-28': 9,
  '2026-10-30': 7,
  // W45 (2-8 Nov 2026)
  '2026-11-02': 8,
  '2026-11-04': 11,
  '2026-11-05': 5,
  '2026-11-06': 8,
  // W46 (9-15 Nov 2026)
  '2026-11-09': 7,
  '2026-11-10': 8,
  '2026-11-11': 12,
  '2026-11-12': 6,
  '2026-11-13': 9,
};

const CUSTOM_TRIPS_STORAGE_KEY = 'grab_custom_trips';
const CUSTOM_ODO_STORAGE_KEY = 'grab_custom_odometer';

let activeStorageUserId: string | null = null;

export function setActiveStorageUserId(userId: string | null): void {
  activeStorageUserId = userId;
}

export function getScopedStorageKey(baseKey: string, userId?: string | null): string | null {
  if (!IS_PUBLIC_MULTI_USER) return baseKey;
  const uid = userId ?? activeStorageUserId;
  return uid ? `${baseKey}_${uid}` : null;
}

export function clearScopedUserStorage(userId?: string | null): void {
  if (typeof window === 'undefined' || !IS_PUBLIC_MULTI_USER) return;
  try {
    const keys = ['grab_entry_form_draft', CUSTOM_TRIPS_STORAGE_KEY, CUSTOM_ODO_STORAGE_KEY];
    for (const baseKey of keys) {
      const scoped = getScopedStorageKey(baseKey, userId);
      if (scoped) localStorage.removeItem(scoped);
    }
  } catch {
    // ignore storage errors
  }
}

export function getLocalCustomOdometers(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const key = getScopedStorageKey(CUSTOM_ODO_STORAGE_KEY);
    if (!key) return {};
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function setLocalCustomOdometer(date: string, odometer: number | null): void {
  if (typeof window === 'undefined' || !date) return;
  try {
    const key = getScopedStorageKey(CUSTOM_ODO_STORAGE_KEY);
    if (!key) return;
    const map = getLocalCustomOdometers();
    if (odometer === null || isNaN(Number(odometer)) || Number(odometer) <= 0) {
      delete map[date];
    } else {
      map[date] = parseFloat(Number(odometer).toFixed(1));
    }
    localStorage.setItem(key, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function odometerValue(r: Entry): number | null {
  if (r.odometer !== null && r.odometer !== undefined && !isNaN(Number(r.odometer)) && Number(r.odometer) > 0) {
    return parseFloat(Number(r.odometer).toFixed(1));
  }
  const customMap = getLocalCustomOdometers();
  if (r.date && customMap[r.date] !== undefined && Number(customMap[r.date]) > 0) {
    return parseFloat(Number(customMap[r.date]).toFixed(1));
  }
  return null;
}

export function getPreviousOdometerInfo(
  entries: Entry[],
  currentDate: string
): { odometer: number; date: string } | null {
  if (!currentDate) return null;
  const customMap = getLocalCustomOdometers();
  const candidates: { date: string; odometer: number }[] = [];

  const seenDates = new Set<string>();
  for (const r of entries) {
    if (!r.date || r.date >= currentDate) continue;
    const odo = odometerValue(r);
    if (odo !== null && odo > 0) {
      candidates.push({ date: r.date, odometer: odo });
      seenDates.add(r.date);
    }
  }

  for (const [d, odoVal] of Object.entries(customMap)) {
    if (d < currentDate && !seenDates.has(d) && Number(odoVal) > 0) {
      candidates.push({ date: d, odometer: parseFloat(Number(odoVal).toFixed(1)) });
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.date.localeCompare(a.date));
  return candidates[0];
}

export function getLocalCustomTrips(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const key = getScopedStorageKey(CUSTOM_TRIPS_STORAGE_KEY);
    if (!key) return {};
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function setLocalCustomTrip(date: string, trips: number | null): void {
  if (typeof window === 'undefined' || !date) return;
  try {
    const key = getScopedStorageKey(CUSTOM_TRIPS_STORAGE_KEY);
    if (!key) return;
    const map = getLocalCustomTrips();
    if (trips === null || isNaN(Number(trips)) || Number(trips) <= 0) {
      delete map[date];
    } else {
      map[date] = Math.round(Number(trips));
    }
    localStorage.setItem(key, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function tripsCount(r: Entry): number {
  if (r.trips !== null && r.trips !== undefined && !isNaN(Number(r.trips)) && Number(r.trips) > 0) {
    return Math.round(Number(r.trips));
  }
  const customMap = getLocalCustomTrips();
  if (r.date && customMap[r.date] !== undefined) {
    return Number(customMap[r.date]) || 0;
  }
  if (!IS_PUBLIC_MULTI_USER && r.date && HISTORICAL_TRIPS_BY_DATE[r.date] !== undefined) {
    return HISTORICAL_TRIPS_BY_DATE[r.date];
  }
  if (r.note) {
    const m = r.note.match(/(\d+)\s*งาน/);
    if (m) return parseInt(m[1], 10) || 0;
  }
  return 0;
}

export function fmt(n: number | null | undefined): string {
  if (n === null || n === undefined || isNaN(n)) return '0.00';
  return Number(n).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function fmtInt(n: number | null | undefined): string {
  if (n === null || n === undefined || isNaN(n)) return '0';
  return Number(n).toLocaleString('th-TH', { maximumFractionDigits: 0 });
}

export function tipSystemValue(r: Entry): number {
  return Number(r.tip_system) || 0;
}

export function totalTipValue(r: Entry): number {
  return (Number(r.tip) || 0) + (Number(r.tip_system) || 0);
}

export function income(r: Entry): number {
  return (Number(r.grab) || 0) + (Number(r.tip) || 0) + tipSystemValue(r);
}

export function hasWorkActivity(r: Entry): boolean {
  return (Number(r.grab) || 0) > 0 || (Number(r.tip) || 0) > 0 || tipSystemValue(r) > 0 || tripsCount(r) > 0;
}

export function isOdometerOnlyEntry(r: Entry): boolean {
  return !hasWorkActivity(r) && odometerValue(r) !== null;
}

export function workOil(r: Entry): number {
  return isOdometerOnlyEntry(r) ? 0 : (Number(r.oil) || 0);
}

export function workDistance(r: Entry): number {
  return isOdometerOnlyEntry(r) ? 0 : (Number(r.distance) || 0);
}

export function workHours(r: Entry): number {
  return isOdometerOnlyEntry(r) ? 0 : (Number(r.hours) || 0);
}

export function profit(r: Entry): number {
  if (isOdometerOnlyEntry(r)) return 0;
  return income(r) - (Number(r.oil) || 0);
}

export function isWorkDay(r: Entry): boolean {
  if (isOdometerOnlyEntry(r)) return false;
  return (Number(r.grab) || 0) > 0 || (Number(r.tip) || 0) > 0 || tipSystemValue(r) > 0 || (Number(r.oil) || 0) > 0 || (Number(r.hours) || 0) > 0 || tripsCount(r) > 0;
}

export const TH_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
export const TH_MONTHS_S = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
export const TH_DOWS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
export const TH_DOWS_S = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];

/**
 * Returns current date strictly in Thailand timezone (Asia/Bangkok, UTC+7)
 * Output: YYYY-MM-DD
 */
export function getTodayThai(): string {
  const now = new Date();
  const thDateStr = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' }); // en-CA gives YYYY-MM-DD
  return thDateStr;
}

/**
 * Returns current timestamp in Thailand timezone (Asia/Bangkok, UTC+7)
 * formatted as ISO-8601 with +07:00 offset: YYYY-MM-DDTHH:mm:ss.SSS+07:00.
 * Safe on UTC servers (Vercel) and browsers; works with Postgres `timestamp`
 * (stores Thai wall-clock time), `timestamptz`, and JS `Date.parse()`.
 */
export function getNowThaiIso(date: Date = new Date()): string {
  const thaiMs = date.getTime() + 7 * 60 * 60 * 1000;
  const d = new Date(thaiMs);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const pad3 = (n: number) => String(n).padStart(3, '0');
  return (
    `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}` +
    `T${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}.${pad3(d.getUTCMilliseconds())}+07:00`
  );
}

/**
 * Format date as DD/MM/YYYY (e.g. 18/09/2026)
 */
export function fmtDateSlash(dateStr: string): string {
  if (!dateStr) return '—';
  const parts = dateStr.slice(0, 10).split('-');
  if (parts.length !== 3) return dateStr;
  const [y, m, d] = parts;
  return `${d}/${m}/${y}`;
}

/**
 * Format date with Thai month and Buddhist era year
 * e.g. 18 ก.ย. 2569 (ศ.)
 */
export function fmtDateTh(dateStr: string): string {
  if (!dateStr) return '—';
  const parts = dateStr.slice(0, 10).split('-');
  if (parts.length !== 3) return dateStr;
  const y = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10) - 1;
  const d = parseInt(parts[2], 10);
  const dt = new Date(y, m, d);
  const dow = TH_DOWS_S[dt.getDay()] || '';
  return `${d} ${TH_MONTHS_S[m]} ${y + 543} (${dow})`;
}

/**
 * Convert hours and minutes to decimal hours rounded to 2 decimal places
 * (matches Supabase `hours numeric(5,2)` and round-trips every minute 0..59 losslessly).
 */
export function hmToDecimalHours(hours: number, minutes: number): number | null {
  const h = Number.isFinite(hours) ? Math.round(hours) : 0;
  const m = Number.isFinite(minutes) ? Math.round(minutes) : 0;
  const totalMinutes = Math.max(0, h * 60 + m);
  if (totalMinutes <= 0) return null;
  return Number((totalMinutes / 60).toFixed(2));
}

/**
 * Convert decimal hours (e.g. 3.17) back into whole hours and minutes (e.g. { hours: 3, minutes: 10 }).
 */
export function decimalHoursToHM(decimalHours: number | null | undefined): {
  hours: number;
  minutes: number;
} {
  if (decimalHours === null || decimalHours === undefined) {
    return { hours: 0, minutes: 0 };
  }
  const num = Number(decimalHours);
  if (!Number.isFinite(num) || num <= 0) {
    return { hours: 0, minutes: 0 };
  }
  const totalMinutes = Math.round(num * 60);
  return {
    hours: Math.floor(totalMinutes / 60),
    minutes: totalMinutes % 60,
  };
}

/**
 * Format decimal hours into human-readable Thai duration string.
 * e.g. 3.17 -> "3 ชม. 10 น." (short) or "3 ชม. 10 นาที" (full)
 */
export function formatDuration(
  decimalHours: number | null | undefined,
  style: 'short' | 'full' = 'short'
): string {
  if (decimalHours === null || decimalHours === undefined) return '—';
  const num = Number(decimalHours);
  if (!Number.isFinite(num) || num <= 0) return '—';

  const { hours, minutes } = decimalHoursToHM(num);
  if (hours <= 0 && minutes <= 0) return '—';

  const minUnit = style === 'full' ? 'นาที' : 'น.';
  if (hours > 0 && minutes > 0) {
    return `${hours} ชม. ${minutes} ${minUnit}`;
  }
  if (hours > 0) {
    return `${hours} ชม.`;
  }
  return `${minutes} ${minUnit}`;
}

/**
 * Calculate driving duration from start/end "HH:MM" strings.
 * Handles midnight rollover (e.g. 22:00 -> 01:15 = 3h 15m, crossedMidnight: true).
 */
export function calcDurationFromTimeRange(
  startTime: string,
  endTime: string
): { hours: number; minutes: number; crossedMidnight: boolean } | null {
  const startMatch = startTime.trim().match(/^(\d{1,2}):(\d{2})$/);
  const endMatch = endTime.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!startMatch || !endMatch) return null;

  const sh = parseInt(startMatch[1], 10);
  const sm = parseInt(startMatch[2], 10);
  const eh = parseInt(endMatch[1], 10);
  const em = parseInt(endMatch[2], 10);

  if (sh < 0 || sh > 23 || sm < 0 || sm > 59 || eh < 0 || eh > 23 || em < 0 || em > 59) {
    return null;
  }

  const startTotal = sh * 60 + sm;
  const endTotal = eh * 60 + em;
  if (startTotal === endTotal) return null;

  let diff = endTotal - startTotal;
  let crossedMidnight = false;
  if (diff < 0) {
    diff += 24 * 60;
    crossedMidnight = true;
  }

  return {
    hours: Math.floor(diff / 60),
    minutes: diff % 60,
    crossedMidnight,
  };
}

/**
 * Parse flexible duration inputs (numeric decimal, "HH:MM", or Thai "3 ชม. 10 นาที") into decimal hours.
 */
export function parseDurationInput(val: unknown): number | null {
  if (typeof val === 'number') {
    return Number.isFinite(val) && val > 0 ? Number(val.toFixed(2)) : null;
  }
  if (typeof val === 'string') {
    const str = val.trim();
    if (!str) return null;

    const colonMatch = str.match(/^(\d{1,2})\s*:\s*(\d{1,2})$/);
    if (colonMatch) {
      const h = parseInt(colonMatch[1], 10);
      const m = parseInt(colonMatch[2], 10);
      return hmToDecimalHours(h, m);
    }

    const hasThaiUnit = /(?:ชั่วโมง|ชม\.?|นาที|น\.?)/.test(str);
    if (hasThaiUnit) {
      const hMatch = str.match(/(\d+(?:\.\d+)?)\s*(?:ชั่วโมง|ชม\.?)/);
      const mMatch = str.match(/(\d+)\s*(?:นาที|น\.?)/);
      if (hMatch || mMatch) {
        const hVal = hMatch ? parseFloat(hMatch[1]) : 0;
        const mVal = mMatch ? parseInt(mMatch[1], 10) : 0;
        const totalMinutes = Math.round(hVal * 60) + mVal;
        return totalMinutes > 0 ? Number((totalMinutes / 60).toFixed(2)) : null;
      }
    }

    const num = parseFloat(str);
    return Number.isFinite(num) && num > 0 ? Number(num.toFixed(2)) : null;
  }
  return null;
}

export function getErrorMessage(err: unknown, fallback = 'เกิดข้อผิดพลาด'): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'object' && err !== null && 'message' in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === 'string' && msg.trim()) return msg;
  }
  return fallback;
}
