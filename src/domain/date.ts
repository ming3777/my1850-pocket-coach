const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_BOUNDARY_HOUR = 4; // 새벽 4시(04:00 KST) 기준 하루 경계

/**
 * Normalize offset-less ISO datetime strings (e.g. '2026-12-07T03:30:00') as KST (+09:00)
 * so behavior is 100% deterministic even in UTC environments (Astra P2 #9).
 */
export function normalizeKstIso(input: string): string {
  if (/T/.test(input) && !/(Z|[+-]\d\d:\d\d)$/i.test(input)) {
    return `${input}+09:00`;
  }
  return input;
}

function toKstDateObj(input: Date | string): Date {
  const d = typeof input === 'string' ? new Date(normalizeKstIso(input)) : input;
  return new Date(d.getTime() + KST_OFFSET_MS);
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatUtcYmd(d: Date): string {
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

/**
 * Returns the logical date (YYYY-MM-DD) in Asia/Seoul with a 04:00 AM day boundary.
 * Example: 2026-12-03T03:59:59+09:00 -> '2026-12-02'
 *          2026-12-03T04:00:00+09:00 -> '2026-12-03'
 */
export function getLogicalDate(input: Date | string): string {
  const kst = toKstDateObj(input);
  const shifted = new Date(kst.getTime() - DAY_BOUNDARY_HOUR * 60 * 60 * 1000);
  return formatUtcYmd(shifted);
}

/**
 * Parse a YYYY-MM-DD logical date string into a UTC-midnight Date for calendar arithmetic.
 */
export function parseYmd(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/**
 * Returns day of week for a logical YYYY-MM-DD date: 0 = Sun, 1 = Mon, ..., 6 = Sat
 */
export function getLogicalDayOfWeek(ymd: string): number {
  return parseYmd(ymd).getUTCDay();
}

export function isSundayLogical(input: Date | string): boolean {
  const ymd = typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input)
    ? input
    : getLogicalDate(input);
  return getLogicalDayOfWeek(ymd) === 0;
}

export function isWeekendLogical(ymd: string): boolean {
  const dow = getLogicalDayOfWeek(ymd);
  return dow === 0 || dow === 6;
}

/**
 * Returns the Monday YYYY-MM-DD of the ISO week containing `ymd`.
 */
export function getWeekStartMonday(ymd: string): string {
  const d = parseYmd(ymd);
  const dow = d.getUTCDay(); // 0=Sun, 1=Mon, ...
  const diffToMon = dow === 0 ? -6 : 1 - dow;
  d.setUTCDate(d.getUTCDate() + diffToMon);
  return formatUtcYmd(d);
}

export function addDaysYmd(ymd: string, deltaDays: number): string {
  const d = parseYmd(ymd);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return formatUtcYmd(d);
}

export function diffDaysYmd(fromYmd: string, toYmd: string): number {
  const ms = parseYmd(toYmd).getTime() - parseYmd(fromYmd).getTime();
  return Math.round(ms / (24 * 60 * 60 * 1000));
}

export function getKoreanWeekdayLabel(ymd: string): string {
  const labels = ['일', '월', '화', '수', '목', '금', '토'];
  return labels[getLogicalDayOfWeek(ymd)];
}
