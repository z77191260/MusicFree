/**
 * 单行歌词的「可见窗口」计算（纯函数）：长句在只能显示一行的控件里，
 * 按当前演唱进度取一段能放下的文字，唱到后面时窗口随之右移，让后半句滚出来
 *
 * 车机 / 系统媒体卡片、悬浮歌词与顶部歌词共用同一套单位换算与窗口规则
 */
import type { LyricLine } from '@/types';

/** 估算一句唱完要多久（秒）：与逐字合成保持同一口径（固定起步 + 每字时长） */
const SYNTH_BASE_SECONDS = 0.6;
const SYNTH_PER_CHAR_SECONDS = 0.26;

/** 单个字符占多少个「汉字宽单位」：中日韩与全角算 1，空白与拉丁字符窄一些 */
function charUnits(ch: string): number {
    if (/\s/.test(ch)) {
        return 0.35;
    }
    return (ch.codePointAt(0) ?? 0) > 0x2e7f ? 1 : 0.55;
}

/** 一段文字占多少汉字宽单位 */
export function displayUnits(text: string): number {
    let units = 0;
    for (const ch of Array.from(text)) {
        units += charUnits(ch);
    }
    return units;
}

/**
 * 取长句在进度 progress（0–1）时应显示的一段文字
 * - 整句放得下（单位数 ≤ maxUnits）原样返回，不切字
 * - 放不下时按当前唱到的位置开窗，窗口宽不超过 maxUnits，首尾尽量落在整字边界
 */
export function windowText(
    text: string,
    progress: number,
    maxUnits: number,
): string {
    const chars = Array.from(text);
    if (chars.length === 0 || maxUnits <= 0) {
        return text;
    }
    const units = chars.map(charUnits);
    const total = units.reduce((sum, value) => sum + value, 0);
    if (total <= maxUnits) {
        return text;
    }
    const clamped = Number.isFinite(progress)
        ? Math.min(1, Math.max(0, progress))
        : 0;
    // 前缀和：prefix[i] 是第 i 个字符之前的单位数
    const prefix: number[] = [0];
    for (const value of units) {
        prefix.push((prefix[prefix.length - 1] ?? 0) + value);
    }
    // 当前唱到的位置放在窗口约 1/3 处，后面留出更多位置给即将唱到的字
    const sung = clamped * total;
    const startTarget = Math.min(
        Math.max(0, total - maxUnits),
        Math.max(0, sung - maxUnits / 3),
    );
    let start = 0;
    while (
        start < chars.length - 1 &&
        (prefix[start + 1] ?? 0) <= startTarget + 1e-6
    ) {
        start += 1;
    }
    let end = start;
    let acc = 0;
    while (end < chars.length) {
        const next = acc + (units[end] ?? 0);
        if (end > start && next > maxUnits + 1e-6) {
            break;
        }
        acc = next;
        end += 1;
    }
    const slice = chars.slice(start, end).join('');
    return slice.trim().length > 0 ? slice : text;
}

/**
 * 当前句在 position（秒）时的演唱进度 0–1
 * 结束时刻取值顺序：行自带 end → 逐字片段最晚结束 → 下一句开始 → 按字数估算
 */
export function lineProgressAt(
    line: Pick<LyricLine, 'time' | 'end' | 'text' | 'textSegments'>,
    nextStart: number | undefined,
    position: number,
): number {
    const start = line.time;
    if (!Number.isFinite(start) || !Number.isFinite(position)) {
        return 0;
    }
    if (position <= start) {
        return 0;
    }
    let end: number | undefined;
    if (
        typeof line.end === 'number' &&
        Number.isFinite(line.end) &&
        line.end > start
    ) {
        end = line.end;
    }
    if (end === undefined && Array.isArray(line.textSegments)) {
        let latest = start;
        for (const segment of line.textSegments) {
            const candidate =
                typeof segment.end === 'number' && Number.isFinite(segment.end)
                    ? segment.end
                    : segment.time;
            if (
                typeof candidate === 'number' &&
                Number.isFinite(candidate) &&
                candidate > latest
            ) {
                latest = candidate;
            }
        }
        if (latest > start) {
            end = latest;
        }
    }
    if (
        end === undefined &&
        typeof nextStart === 'number' &&
        Number.isFinite(nextStart) &&
        nextStart > start
    ) {
        end = nextStart;
    }
    if (end === undefined) {
        const visible = Array.from(line.text).filter(
            ch => !/\s/.test(ch),
        ).length;
        end = start + SYNTH_BASE_SECONDS + SYNTH_PER_CHAR_SECONDS * visible;
    }
    if (!(end > start)) {
        return 1;
    }
    return Math.min(1, Math.max(0, (position - start) / (end - start)));
}
