/**
 * 响度对齐（ReplayGain）纯计算：解析标签 / 音源响度 → 播放器线性音量系数
 * 播放器音量上限为 1，所以正增益只抬高到满幅，衰减侧完整生效（与 Poweramp 的预放大衰减行为一致）
 */
import type { MediaSource } from '@/types';

/** ReplayGain 参考响度（89 dB SPL ≈ -18 LUFS） */
export const LUFS_TARGET = -18;

/** 单个增益来源的原始测量值 */
export interface ReplayGainMeasure {
    /** 相对参考响度的增益（dB）：正值=该曲偏轻需抬升，负值=偏响需衰减；null=没有测量 */
    gainDb: number | null;
    /** 线性峰值（1 = 满幅）；null=未知，不做防削波 */
    peakLinear: number | null;
}

export interface ReplayGainPair {
    track: ReplayGainMeasure;
    album: ReplayGainMeasure;
}

export const EMPTY_MEASURE: ReplayGainMeasure = { gainDb: null, peakLinear: null };

/** 解析形如 "-6.53 dB" / "+2.1dB" / "-1.2" 的增益文本；非法返回 null */
export function parseGainDb(
    text: string | readonly string[] | undefined,
): number | null {
    const raw = Array.isArray(text) ? text[0] : text;
    if (typeof raw !== 'string') {
        return null;
    }
    const match = raw.match(/[-+]?\d+(?:\.\d+)?/);
    if (!match) {
        return null;
    }
    const value = Number(match[0]);
    return Number.isFinite(value) ? value : null;
}

/** 解析形如 "0.988" / "1" 的线性峰值文本；非法返回 null */
export function parsePeakLinear(
    text: string | readonly string[] | undefined,
): number | null {
    const raw = Array.isArray(text) ? text[0] : text;
    if (typeof raw !== 'string') {
        return null;
    }
    const match = raw.match(/[-+]?\d+(?:\.\d+)?/);
    if (!match) {
        return null;
    }
    const value = Number(match[0]);
    return Number.isFinite(value) && value > 0 ? value : null;
}

/** 大小写不敏感地在 tag 字段表里找第一个包含指定后缀的键值 */
function findField(
    fields: Record<string, string[]>,
    needle: string,
): string[] | undefined {
    for (const key of Object.keys(fields)) {
        if (key.toUpperCase().includes(needle)) {
            return fields[key];
        }
    }
    return undefined;
}

/**
 * 从 TagLib 字段表提取 ReplayGain（TRACK/ALBUM gain 与 peak）
 * 兼容 `REPLAYGAIN_TRACK_GAIN`、`TXXX:REPLAYGAIN_TRACK_GAIN` 等带前缀的键名
 */
export function replayGainFromFields(
    fields: Record<string, string[]>,
): ReplayGainPair {
    const read = (suffix: 'TRACK' | 'ALBUM'): ReplayGainMeasure => {
        const gainText = findField(fields, `REPLAYGAIN_${suffix}_GAIN`);
        let gainDb = parseGainDb(gainText);
        // iTunes SoundCheck 有些格式存的是 R128_TRACK_GAIN（1/256 dB，相对 -23 LUFS），此处只认标准 RG
        if (gainDb === null && suffix === 'TRACK') {
            const r128 = findField(fields, 'R128_TRACK_GAIN');
            const raw = parseGainDb(r128);
            if (raw !== null) {
                gainDb = raw;
            }
        }
        const peakLinear = parsePeakLinear(
            findField(fields, `REPLAYGAIN_${suffix}_PEAK`),
        );
        if (gainDb === null && peakLinear === null) {
            return EMPTY_MEASURE;
        }
        return { gainDb, peakLinear };
    };
    return { track: read('TRACK'), album: read('ALBUM') };
}

/** 从音源上报的积分响度（LUFS）与峰值（dBFS）推导 ReplayGain 测量值 */
export function replayGainFromSource(
    source: Pick<MediaSource, 'loudness' | 'peak'> | undefined,
): ReplayGainPair {
    const loudness = source?.loudness;
    const peak = source?.peak;
    let gainDb: number | null = null;
    if (
        typeof loudness === 'number' &&
        Number.isFinite(loudness) &&
        loudness >= -70 &&
        loudness <= 0
    ) {
        gainDb = LUFS_TARGET - loudness;
    }
    let peakLinear: number | null = null;
    if (
        typeof peak === 'number' &&
        Number.isFinite(peak) &&
        peak >= -60 &&
        peak <= 6
    ) {
        // 峰值是 dBFS（0 = 满幅）：+6 dB 允许过 1
        peakLinear = Math.pow(10, peak / 20);
    }
    if (gainDb === null && peakLinear === null) {
        return { track: EMPTY_MEASURE, album: EMPTY_MEASURE };
    }
    const measure: ReplayGainMeasure = { gainDb, peakLinear };
    return { track: measure, album: measure };
}

/** 该测量值是否有效（至少有一个字段） */
export function hasMeasure(measure: ReplayGainMeasure): boolean {
    return measure.gainDb !== null || measure.peakLinear !== null;
}

/**
 * 计算最终增益（dB，可为负 / 可超过 0）
 * db = gainDb + preamp；防削波开启时若 10^(db/20) * peakLinear > 1 则压到 20*log10(1/peakLinear)
 * 正增益交给音效链（带限幅器）生效，负增益走播放器音量
 */
export function computeGainDb(
    measure: ReplayGainMeasure,
    preampDb: number,
    preventClip: boolean,
): number {
    if (measure.gainDb === null && measure.peakLinear === null) {
        return 0;
    }
    let db = (measure.gainDb ?? 0) + (Number.isFinite(preampDb) ? preampDb : 0);
    if (
        preventClip &&
        measure.peakLinear !== null &&
        measure.peakLinear > 0 &&
        db > 0 &&
        Math.pow(10, db / 20) * measure.peakLinear > 1
    ) {
        db = -20 * Math.log10(measure.peakLinear);
    }
    return Number.isFinite(db) ? db : 0;
}

/**
 * 计算最终线性音量系数（0..1）：computeGainDb 后截到 0..1（正增益需走音效链，不经此函数）
 */
export function computeGainScale(
    measure: ReplayGainMeasure,
    preampDb: number,
    preventClip: boolean,
): number {
    const db = computeGainDb(measure, preampDb, preventClip);
    return Math.max(0, Math.min(1, Math.pow(10, db / 20)));
}
