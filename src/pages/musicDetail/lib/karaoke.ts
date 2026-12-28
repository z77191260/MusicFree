/**
 * 逐字高亮与间奏的纯计算：
 *
 * - 合成逐字：插件只给行级 LRC（没有 textSegments）时，按文字的写法拆成「字 / 词」，
 *   把估算出的演唱时长均摊给它们。真实的逐字时间（structured lyric / 增强 LRC）仍走原路，
 *   只有来源压根没给逐字时间才合成，免得把真数据盖掉
 * - 时长估算：逐字扫完的时间只按可见字数估一个值，剩下的时间若够长就算间奏
 * - 间奏判据：空行（只有时间戳没有文字）或一句唱完后到下句之间空得够久（≥ MIN_INTERLUDE_SECONDS），
 *   交给界面画呼吸点动画
 *
 * 本文件不做校验式兜底之外的事：输入来自插件，按不可信数据对待，任何一步不成立就返回 null，
 * 调用方退回整行渲染
 */
import type { LyricSegment } from '@/types';

/** 合成逐字的估算时长（秒）：一句的起步固定花销 + 每个可见字的时间 */
const SYNTH_BASE_SECONDS = 0.6;
const SYNTH_PER_CHAR_SECONDS = 0.26;

/** 间奏的最短时长（秒）：低于它不画呼吸点，免得短停顿也冒出来 */
const MIN_INTERLUDE_SECONDS = 4;

/** 单行合成片段上限：超过就把相邻片段并成一组，控住每帧求值的样式数 */
const MAX_SYNTH_SEGMENTS = 64;

/** 一段间奏（秒，歌词时间轴） */
interface InterludeSpan {
    start: number;
    end: number;
}

/** 拉丁字母 / 数字 / 撇号：连续的一串算一个词，一起亮 */
const LATIN_WORD_CHAR = /[A-Za-z0-9\u00C0-\u024F'\u2019]/;

/** 中日韩文字：每个字单独成段（逐字扫过的核心） */
const CJK_CHAR =
    /[\u1100-\u11FF\u2E80-\u303E\u3040-\u30FF\u3130-\u318F\u3400-\u4DBF\u4E00-\u9FFF\uA960-\uA97F\uAC00-\uD7AF\uF900-\uFAFF\uFF66-\uFF9D]/;

/** 标点与空白：粘在前一个字 / 词上，不单独占一次高亮 */
const ATTACH_CHAR = /[\s!-/:-@[-`{-~，。、！？；：“”‘’（）【】《》〈〉「」『』…—－·~～]/;

/**
 * 把一行文字拆成逐字片段的最小单位：中日韩逐字、拉丁词整词、标点空白粘在前一个单位上
 * 每个字符原样保留、顺序不变，拼起来等于原文
 */
function tokenizeForKaraoke(text: string): string[] {
    const tokens: string[] = [];
    let current = '';
    let inWord = false;
    for (const ch of Array.from(text)) {
        if (LATIN_WORD_CHAR.test(ch)) {
            if (!inWord) {
                if (current) {
                    tokens.push(current);
                }
                current = '';
            }
            current += ch;
            inWord = true;
        } else if (CJK_CHAR.test(ch)) {
            if (current) {
                tokens.push(current);
            }
            current = ch;
            inWord = false;
        } else if (ATTACH_CHAR.test(ch)) {
            current += ch;
            inWord = false;
        } else {
            // 其它文字（emoji、生僻符号等）：各成一个单位
            if (current) {
                tokens.push(current);
            }
            current = ch;
            inWord = false;
        }
    }
    if (current) {
        tokens.push(current);
    }
    return tokens;
}

/** 片段超过上限时按顺序合并成上限个等长分组（原文字符不丢） */
function capTokens(tokens: readonly string[]): string[] {
    if (tokens.length <= MAX_SYNTH_SEGMENTS) {
        return [...tokens];
    }
    const capped: string[] = [];
    for (let group = 0; group < MAX_SYNTH_SEGMENTS; group += 1) {
        const from = Math.floor((group * tokens.length) / MAX_SYNTH_SEGMENTS);
        const to = Math.floor(
            ((group + 1) * tokens.length) / MAX_SYNTH_SEGMENTS,
        );
        const piece = tokens.slice(from, to).join('');
        if (piece) {
            capped.push(piece);
        }
    }
    return capped;
}

/** 估算一句唱完要多久（秒）：只按可见字数算，空白不计 */
function estimateSungDuration(text: string): number {
    let visible = 0;
    for (const ch of Array.from(text)) {
        if (!/\s/.test(ch)) {
            visible += 1;
        }
    }
    return SYNTH_BASE_SECONDS + SYNTH_PER_CHAR_SECONDS * visible;
}

/** 保留三位小数：足够精确到毫秒，也避免浮点长尾进样式 */
function roundMs(seconds: number): number {
    return Math.round(seconds * 1000) / 1000;
}

/**
 * 给一行普通文字合成逐字片段：按片段里可见字数分配 [start, end]，时间单调递增、首尾贴住区间
 * 空白 / 空文字 / 时间区间不成立都返回 null
 */
function synthesizeSegments(
    text: string,
    start: number,
    end: number,
): LyricSegment[] | null {
    if (!Number.isFinite(start) || !Number.isFinite(end) || !(end > start)) {
        return null;
    }
    const trimmed = text.trim();
    if (trimmed.length === 0) {
        return null;
    }
    const tokens = capTokens(tokenizeForKaraoke(text));
    if (tokens.length === 0 || tokens.join('') !== text) {
        return null;
    }
    const weights = tokens.map(token => {
        let count = 0;
        for (const ch of Array.from(token)) {
            if (!/\s/.test(ch)) {
                count += 1;
            }
        }
        return Math.max(1, count);
    });
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    const span = end - start;
    let consumed = 0;
    return tokens.map((token, i) => {
        const from = start + (span * consumed) / total;
        consumed += weights[i] ?? 1;
        const to = i === tokens.length - 1 ? end : start + (span * consumed) / total;
        return { time: roundMs(from), end: roundMs(to), text: token };
    });
}

export {
    capTokens,
    estimateSungDuration,
    MAX_SYNTH_SEGMENTS,
    MIN_INTERLUDE_SECONDS,
    synthesizeSegments,
    tokenizeForKaraoke,
};
export type { InterludeSpan };
