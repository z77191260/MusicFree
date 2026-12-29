/**
 * 听歌报告聚合：纯函数，把 PlayStatsData 按时间范围换算成页面直接消费的报告结构
 * 所有计算基于本地自然日（见 date.ts），不依赖 React / 存储，便于单测覆盖
 */
import {
    dayKey,
    dayKeysBetween,
    mondayKey,
    monthStartKey,
    parseDayKey,
    shiftDayKey,
} from './date';
import { HOURS_PER_DAY } from './types';

import type { PlayStatsData, ReportRange } from './types';

export interface TrackSummary {
    key: string;
    platform: string;
    id: string;
    title: string;
    artist: string;
    album: string;
    artwork: string;
    plays: number;
    seconds: number;
}

export interface ArtistSummary {
    /** 原始歌手串（可能为空串 = 未知歌手，由页面按文案兜底） */
    name: string;
    plays: number;
    seconds: number;
}

export interface DayPoint {
    date: string;
    plays: number;
    seconds: number;
}

export interface PlayReport {
    range: ReportRange;
    /** 区间起始日（YYYY-MM-DD）；无记录时兜底为今天 */
    from: string;
    /** 区间截止日（恒为今天） */
    to: string;
    totalPlays: number;
    totalSeconds: number;
    /** 区间内有播放的天数 */
    activeDays: number;
    /** 截至今天（今天没听则截至昨天）的连续听歌天数 */
    streakDays: number;
    topTracks: TrackSummary[];
    topArtists: ArtistSummary[];
    /** 趋势柱状图数据：本周 / 本月逐日；全部为最近 N 天 */
    daily: DayPoint[];
    /** 最常收听的小时（0–23）；区间内无数据为 null */
    topHour: number | null;
}

export interface ReportOptions {
    topTracks?: number;
    topArtists?: number;
    /** 「全部」范围下趋势图展示最近多少天 */
    allSeriesDays?: number;
}

const DEFAULT_TOP_TRACKS = 8;
const DEFAULT_TOP_ARTISTS = 5;
const DEFAULT_ALL_SERIES_DAYS = 30;
const MAX_STREAK_LOOKBACK = 1000;

interface Counter {
    plays: number;
    seconds: number;
}

function bump(
    map: Map<string, Counter>,
    key: string,
    plays: number,
    seconds: number,
): void {
    const cur = map.get(key);
    if (cur) {
        cur.plays += plays;
        cur.seconds += seconds;
        return;
    }
    map.set(key, { plays, seconds });
}

export function buildReport(
    data: PlayStatsData,
    range: ReportRange,
    now: number,
    options: ReportOptions = {},
): PlayReport {
    const topTrackLimit = options.topTracks ?? DEFAULT_TOP_TRACKS;
    const topArtistLimit = options.topArtists ?? DEFAULT_TOP_ARTISTS;
    const allSeriesDays = Math.max(
        1,
        options.allSeriesDays ?? DEFAULT_ALL_SERIES_DAYS,
    );

    const today = dayKey(now);
    // 只认合法且不晚于今天的日桶（设备时钟回拨留下的未来日期不参与统计）
    const validKeys = Object.keys(data.days)
        .filter(key => parseDayKey(key) !== null && key <= today)
        .sort();

    let rangeKeys: string[];
    if (range === 'week') {
        rangeKeys = dayKeysBetween(mondayKey(now), today);
    } else if (range === 'month') {
        rangeKeys = dayKeysBetween(monthStartKey(now), today);
    } else {
        rangeKeys = validKeys;
    }

    let from: string;
    if (range === 'week') {
        from = mondayKey(now);
    } else if (range === 'month') {
        from = monthStartKey(now);
    } else {
        from = validKeys[0] ?? today;
    }

    let totalPlays = 0;
    let totalSeconds = 0;
    let activeDays = 0;
    const hours = new Array<number>(HOURS_PER_DAY).fill(0);
    const trackAgg = new Map<string, Counter>();
    const artistAgg = new Map<string, Counter>();

    for (const key of rangeKeys) {
        const day = data.days[key];
        if (!day || day.plays <= 0) {
            continue;
        }
        activeDays += 1;
        totalPlays += day.plays;
        totalSeconds += day.seconds;
        for (let h = 0; h < HOURS_PER_DAY; h += 1) {
            hours[h] = (hours[h] ?? 0) + (day.hours[h] ?? 0);
        }
        for (const [trackKey, stat] of Object.entries(day.tracks)) {
            if (stat.plays <= 0 || stat.seconds <= 0) {
                continue;
            }
            bump(trackAgg, trackKey, stat.plays, stat.seconds);
            const artist = (data.tracks[trackKey]?.artist ?? '').trim();
            bump(artistAgg, artist, stat.plays, stat.seconds);
        }
    }

    const topTracks: TrackSummary[] = [];
    for (const [key, counter] of trackAgg) {
        const meta = data.tracks[key];
        if (!meta) {
            // 目录已被裁剪的孤立引用：不展示，但上面已计入合计与歌手
            continue;
        }
        topTracks.push({
            key,
            platform: meta.platform,
            id: meta.id,
            title: meta.title,
            artist: meta.artist,
            album: meta.album,
            artwork: meta.artwork,
            plays: counter.plays,
            seconds: Math.round(counter.seconds),
        });
    }
    topTracks.sort(
        (a, b) =>
            b.plays - a.plays ||
            b.seconds - a.seconds ||
            (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
    );

    const topArtists: ArtistSummary[] = [];
    for (const [name, counter] of artistAgg) {
        topArtists.push({
            name,
            plays: counter.plays,
            seconds: Math.round(counter.seconds),
        });
    }
    topArtists.sort(
        (a, b) =>
            b.plays - a.plays ||
            b.seconds - a.seconds ||
            (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
    );

    // 趋势序列：本周 / 本月 取区间每一天（含 0）；全部取最近 allSeriesDays 天
    const seriesKeys =
        range === 'all'
            ? dayKeysBetween(shiftDayKey(today, -(allSeriesDays - 1)), today)
            : rangeKeys;
    const daily: DayPoint[] = seriesKeys.map(date => {
        const day = data.days[date];
        return {
            date,
            plays: day?.plays ?? 0,
            seconds: day ? Math.round(day.seconds) : 0,
        };
    });

    let topHour: number | null = null;
    let bestHourCount = 0;
    for (let h = 0; h < HOURS_PER_DAY; h += 1) {
        const count = hours[h] ?? 0;
        if (count > bestHourCount) {
            bestHourCount = count;
            topHour = h;
        }
    }

    let streakDays = 0;
    let cursor =
        (data.days[today]?.plays ?? 0) > 0 ? today : shiftDayKey(today, -1);
    for (let i = 0; i < MAX_STREAK_LOOKBACK; i += 1) {
        if ((data.days[cursor]?.plays ?? 0) > 0) {
            streakDays += 1;
            cursor = shiftDayKey(cursor, -1);
        } else {
            break;
        }
    }

    return {
        range,
        from,
        to: today,
        totalPlays,
        totalSeconds: Math.round(totalSeconds),
        activeDays,
        streakDays,
        topTracks: topTracks.slice(0, topTrackLimit),
        topArtists: topArtists.slice(0, topArtistLimit),
        daily,
        topHour,
    };
}
