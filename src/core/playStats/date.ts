/**
 * 本地日期工具（听歌统计用）：所有「天」都按设备本地时区的自然日切分
 * 纯字符串 YYYY-MM-DD 作为日桶键，避免时间戳时区偏移带来的跨日错位
 */
const DAY_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 日期最大跨度保护：dayKeysBetween 的循环上限 */
const MAX_SPAN_DAYS = 1000;

/** 时间戳 → 本地日期键 YYYY-MM-DD */
export function dayKey(ts: number): string {
    const d = new Date(ts);
    return formatParts(d.getFullYear(), d.getMonth() + 1, d.getDate());
}

function formatParts(year: number, month: number, day: number): string {
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(
        2,
        '0',
    )}`;
}

/**
 * 日期键 → 当天本地正午的 Date（正午避免夏令时边界把零点推到前一天）
 * 非法键 / 不存在的日期（如 02-31）返回 null
 */
export function parseDayKey(key: string): Date | null {
    const m = DAY_KEY_RE.exec(key);
    if (!m) {
        return null;
    }
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    const d = new Date(year, month - 1, day, 12);
    if (
        d.getFullYear() !== year ||
        d.getMonth() !== month - 1 ||
        d.getDate() !== day
    ) {
        return null;
    }
    return d;
}

/** 日期键偏移若干天（负数为向前）；非法键原样返回 */
export function shiftDayKey(key: string, delta: number): string {
    const d = parseDayKey(key);
    if (!d) {
        return key;
    }
    d.setDate(d.getDate() + delta);
    return dayKey(d.getTime());
}

/** 本周一（周一为一周起点）的日期键 */
export function mondayKey(ts: number): string {
    const today = dayKey(ts);
    const d = parseDayKey(today);
    if (!d) {
        return today;
    }
    // getDay: 0=周日 … 6=周六；换算到「距周一的天数」
    const offset = (d.getDay() + 6) % 7;
    return shiftDayKey(today, -offset);
}

/** 本月 1 号的日期键 */
export function monthStartKey(ts: number): string {
    const d = new Date(ts);
    return formatParts(d.getFullYear(), d.getMonth() + 1, 1);
}

/** 闭区间 [from, to] 的全部日期键（from > to 返回空数组；跨度超限截断防死循环） */
export function dayKeysBetween(from: string, to: string): string[] {
    if (!parseDayKey(from) || !parseDayKey(to) || from > to) {
        return [];
    }
    const keys: string[] = [];
    let cur = from;
    for (let i = 0; i < MAX_SPAN_DAYS && cur <= to; i += 1) {
        keys.push(cur);
        cur = shiftDayKey(cur, 1);
    }
    return keys;
}
