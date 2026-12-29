import { coerceMusicItem, mediaKey } from '@/utils/media';

import { parseDayKey, dayKey as toDayKey } from './date';
import {
    HOURS_PER_DAY,
    MAX_STATS_DAYS,
    MAX_TRACKS,
    STATS_VERSION,
} from './types';

import type { DayStat, DayTrackStat, PlayStatsData, TrackStat } from './types';
import type { MusicItem } from '@/types';

/** 秒数统一保留 1 位小数，避免浮点累计出 12.300000000000002 */
export function roundSeconds(value: number): number {
    return Math.round(value * 10) / 10;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNonNegative(value: unknown): number {
    return typeof value === 'number' && Number.isFinite(value) && value > 0
        ? value
        : 0;
}

function stringOr(value: unknown, fallback: string): string {
    return typeof value === 'string' ? value : fallback;
}

/** 元信息取最新非空值：本次没带图 / 专辑时沿用目录里上次的，不把已有信息冲掉 */
function textOr(value: unknown, fallback: string): string {
    return typeof value === 'string' && value.length > 0 ? value : fallback;
}

export function createEmptyStats(): PlayStatsData {
    return {
        version: STATS_VERSION,
        totals: { plays: 0, seconds: 0 },
        tracks: {},
        days: {},
    };
}

function sanitizeDayTrack(raw: unknown): DayTrackStat | null {
    if (!isRecord(raw)) {
        return null;
    }
    const plays = Math.floor(finiteNonNegative(raw.plays));
    const seconds = roundSeconds(finiteNonNegative(raw.seconds));
    if (plays < 1 || seconds <= 0) {
        return null;
    }
    return { plays, seconds };
}

function sanitizeHours(raw: unknown): number[] {
    const out = new Array<number>(HOURS_PER_DAY).fill(0);
    if (!Array.isArray(raw)) {
        return out;
    }
    for (let i = 0; i < HOURS_PER_DAY; i += 1) {
        out[i] = Math.floor(finiteNonNegative(raw[i]));
    }
    return out;
}

function sanitizeDay(raw: unknown): DayStat | null {
    if (!isRecord(raw) || !isRecord(raw.tracks)) {
        return null;
    }
    const tracks: Record<string, DayTrackStat> = {};
    for (const [key, entry] of Object.entries(raw.tracks)) {
        const clean = sanitizeDayTrack(entry);
        if (clean) {
            tracks[key] = clean;
        }
    }
    const plays = Math.floor(finiteNonNegative(raw.plays));
    const seconds = roundSeconds(finiteNonNegative(raw.seconds));
    if (plays < 1 || seconds <= 0) {
        return null;
    }
    return { plays, seconds, hours: sanitizeHours(raw.hours), tracks };
}

function sanitizeTrack(key: string, raw: unknown): TrackStat | null {
    if (!isRecord(raw)) {
        return null;
    }
    const platform = stringOr(raw.platform, '');
    const id = stringOr(raw.id, '');
    if (!platform || !id || mediaKey({ platform, id }) !== key) {
        return null;
    }
    const plays = Math.floor(finiteNonNegative(raw.plays));
    const seconds = roundSeconds(finiteNonNegative(raw.seconds));
    if (plays < 1 || seconds <= 0) {
        return null;
    }
    return {
        key,
        platform,
        id,
        title: stringOr(raw.title, ''),
        artist: stringOr(raw.artist, ''),
        album: stringOr(raw.album, ''),
        artwork: stringOr(raw.artwork, ''),
        plays,
        seconds,
        lastAt: finiteNonNegative(raw.lastAt),
    };
}

function totalsOf(days: Record<string, DayStat>): {
    plays: number;
    seconds: number;
} {
    let plays = 0;
    let seconds = 0;
    for (const day of Object.values(days)) {
        plays += day.plays;
        seconds += day.seconds;
    }
    return { plays, seconds: roundSeconds(seconds) };
}

/**
 * 启动水合 / 测试入口：把盘上未知结构洗成合法快照
 * 版本不符或整体形状不对 → 空统计；逐条丢弃坏项，合计按清洗后的 days 重算保持一致
 */
export function normalizeStats(raw: unknown): PlayStatsData {
    if (!isRecord(raw) || raw.version !== STATS_VERSION) {
        return createEmptyStats();
    }
    const days: Record<string, DayStat> = {};
    if (isRecord(raw.days)) {
        for (const [key, entry] of Object.entries(raw.days)) {
            if (!parseDayKey(key)) {
                continue;
            }
            const day = sanitizeDay(entry);
            if (day) {
                days[key] = day;
            }
        }
    }
    const tracks: Record<string, TrackStat> = {};
    if (isRecord(raw.tracks)) {
        for (const [key, entry] of Object.entries(raw.tracks)) {
            const track = sanitizeTrack(key, entry);
            if (track) {
                tracks[key] = track;
            }
        }
    }
    return { version: STATS_VERSION, totals: totalsOf(days), tracks, days };
}

/** 逐日 / 目录裁剪：保留最近 MAX_STATS_DAYS 天与最近使用的 MAX_TRACKS 首曲目 */
function prune(
    days: Record<string, DayStat>,
    tracks: Record<string, TrackStat>,
): { days: Record<string, DayStat>; tracks: Record<string, TrackStat> } {
    let nextDays = days;
    if (Object.keys(days).length > MAX_STATS_DAYS) {
        const kept = Object.keys(days).sort().slice(-MAX_STATS_DAYS);
        nextDays = {};
        for (const key of kept) {
            const day = days[key];
            if (day) {
                nextDays[key] = day;
            }
        }
    }
    const referenced = new Set<string>();
    for (const day of Object.values(nextDays)) {
        for (const key of Object.keys(day.tracks)) {
            referenced.add(key);
        }
    }
    let nextTracks: Record<string, TrackStat> = {};
    for (const [key, track] of Object.entries(tracks)) {
        if (referenced.has(key)) {
            nextTracks[key] = track;
        }
    }
    if (Object.keys(nextTracks).length > MAX_TRACKS) {
        const kept = Object.values(nextTracks)
            .sort((a, b) => b.lastAt - a.lastAt)
            .slice(0, MAX_TRACKS);
        nextTracks = {};
        for (const track of kept) {
            nextTracks[track.key] = track;
        }
    }
    return { days: nextDays, tracks: nextTracks };
}

export interface RecordInput {
    item: MusicItem;
    seconds: number;
    at: number;
}

/**
 * 纯函数写入：返回新快照，不修改入参（React 侧靠引用变化重渲）
 * 调用方负责门槛校验；这里再过一遍媒体合法性与正数秒数，非法输入原样返回
 */
export function applyRecord(
    data: PlayStatsData,
    input: RecordInput,
): PlayStatsData {
    const clean = coerceMusicItem(input.item);
    const seconds = roundSeconds(input.seconds);
    const at =
        typeof input.at === 'number' && Number.isFinite(input.at)
            ? input.at
            : 0;
    if (!clean || seconds <= 0 || at <= 0) {
        return data;
    }
    const key = mediaKey(clean);
    const dateKey = toDayKey(at);
    const hour = Math.min(
        HOURS_PER_DAY - 1,
        Math.max(0, new Date(at).getHours()),
    );

    const prevTrack = data.tracks[key];
    const nextTrack: TrackStat = {
        key,
        platform: clean.platform,
        id: clean.id,
        title: textOr(clean.title, prevTrack?.title ?? ''),
        artist: textOr(clean.artist, prevTrack?.artist ?? ''),
        album: textOr(clean.album, prevTrack?.album ?? ''),
        artwork: textOr(clean.artwork, prevTrack?.artwork ?? ''),
        plays: (prevTrack?.plays ?? 0) + 1,
        seconds: roundSeconds((prevTrack?.seconds ?? 0) + seconds),
        lastAt: Math.max(prevTrack?.lastAt ?? 0, at),
    };

    const prevDay: DayStat = data.days[dateKey] ?? {
        plays: 0,
        seconds: 0,
        hours: new Array<number>(HOURS_PER_DAY).fill(0),
        tracks: {},
    };
    const hours = [...prevDay.hours];
    hours[hour] = (hours[hour] ?? 0) + 1;
    const prevDayTrack = prevDay.tracks[key];
    const nextDay: DayStat = {
        plays: prevDay.plays + 1,
        seconds: roundSeconds(prevDay.seconds + seconds),
        hours,
        tracks: {
            ...prevDay.tracks,
            [key]: {
                plays: (prevDayTrack?.plays ?? 0) + 1,
                seconds: roundSeconds((prevDayTrack?.seconds ?? 0) + seconds),
            },
        },
    };

    const rawDays = { ...data.days, [dateKey]: nextDay };
    const rawTracks = { ...data.tracks, [key]: nextTrack };
    if (
        Object.keys(rawDays).length > MAX_STATS_DAYS ||
        Object.keys(rawTracks).length > MAX_TRACKS
    ) {
        const pruned = prune(rawDays, rawTracks);
        return {
            version: STATS_VERSION,
            totals: totalsOf(pruned.days),
            tracks: pruned.tracks,
            days: pruned.days,
        };
    }
    return {
        version: STATS_VERSION,
        totals: totalsOf(rawDays),
        tracks: rawTracks,
        days: rawDays,
    };
}
