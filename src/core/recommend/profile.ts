import { mediaKey } from '@/utils/media';

import { normField } from './text';

import type { FeedbackEvent, ProfileEntry, UserProfile } from './types';
import type { MusicItem } from '@/types';

/** 听歌会话间隔上限：相邻两次播放超过 30 分钟视为新会话 */
const SESSION_GAP_MS = 30 * 60 * 1000;
/** 正反馈时间衰减半衰期（天） */
const HALF_LIFE_DAYS = 14;
/** 跳过惩罚半衰期（天） */
const SKIP_HALF_LIFE_DAYS = 21;
/** 单个会话最多保留多少首（防止一次的长时间循环播放压垮共现图） */
const MAX_SESSION_LEN = 30;
/** 最多保留多少个历史会话 */
const MAX_SESSIONS = 20;
/** 收藏的偏好权重：远高于单次历史播放（1.0）与完整播放附加（≤0.7） */
const FAVORITE_WEIGHT = 5.0;
/** 自建歌单里每首歌的偏好权重：你主动收进去的，算明确的喜欢，但不带时间衰减 */
const PLAYLIST_TRACK_WEIGHT = 1.5;
/** 自建歌单最多采纳多少首歌进画像（防止超大歌单稀释历史与会话信号） */
const MAX_PLAYLIST_TRACKS = 300;

/** 指数时间衰减：age 越久权重越低，下限 0.05 */
export function decay(ageMs: number, halfLifeDays: number): number {
    const ageDays = Math.max(0, ageMs) / (24 * 60 * 60 * 1000);
    return Math.max(0.05, Math.pow(0.5, ageDays / halfLifeDays));
}

/** 按时间间隔把 newest-first 的历史切成会话，结果仍按会话新旧与会话内新旧降序 */
export function splitSessions(
    history: readonly MusicItem[],
    now: number,
): MusicItem[][] {
    const sessions: MusicItem[][] = [];
    let current: MusicItem[] = [];
    let lastAt = now;
    for (const item of history) {
        const at = typeof item.playedAt === 'number' ? item.playedAt : NaN;
        // 历史项不保证带 playedAt：无时间戳时按相邻关系归入上一会话，避免整表碎成单曲会话
        const gap = Number.isFinite(at) ? lastAt - at : 0;
        if (current.length > 0 && gap > SESSION_GAP_MS) {
            sessions.push(current.slice(0, MAX_SESSION_LEN));
            current = [];
            if (sessions.length >= MAX_SESSIONS) {
                break;
            }
        }
        current.push(item);
        if (Number.isFinite(at)) {
            lastAt = at;
        }
    }
    if (current.length > 0 && sessions.length < MAX_SESSIONS) {
        sessions.push(current.slice(0, MAX_SESSION_LEN));
    }
    return sessions;
}

/**
 * 计算每首歌的净反馈状态：
 * 按时间顺序回放事件，最后一次为 skip 且近 21 天内发生 → 记一次有效负反馈；
 * 之后又完整播放过则撤销该负反馈，避免「手滑切走一次」永久拉黑一首歌。
 */
export function resolveSkipState(
    feedback: readonly FeedbackEvent[],
    now: number,
): { skipCounts: Map<string, number>; skippedArtists: Map<string, number> } {
    const ordered = [...feedback].sort((a, b) => a.at - b.at);
    const lastKind = new Map<string, 'play' | 'skip'>();
    const lastAt = new Map<string, number>();
    const skipTimes = new Map<string, number[]>();
    for (const event of ordered) {
        lastKind.set(event.key, event.kind);
        lastAt.set(event.key, event.at);
        if (event.kind === 'skip') {
            const times = skipTimes.get(event.key) ?? [];
            times.push(event.at);
            skipTimes.set(event.key, times);
        }
    }
    const skipCounts = new Map<string, number>();
    const skippedArtists = new Map<string, number>();
    for (const [key, kind] of lastKind) {
        if (kind !== 'skip') {
            continue;
        }
        const at = lastAt.get(key) ?? 0;
        const w = decay(now - at, SKIP_HALF_LIFE_DAYS);
        if (w < 0.3) {
            continue;
        }
        const rawCount = (skipTimes.get(key) ?? []).filter(
            t => now - t < 30 * 24 * 60 * 60 * 1000,
        ).length;
        const count = Math.min(3, Math.max(1, rawCount));
        skipCounts.set(key, count);
    }
    return { skipCounts, skippedArtists };
}

/** 把反馈里的歌手级惩罚从 skipCounts 汇总出来 */
function buildSkippedArtists(
    skipCounts: ReadonlyMap<string, number>,
    byKey: ReadonlyMap<string, MusicItem>,
): Map<string, number> {
    const out = new Map<string, number>();
    for (const [key, count] of skipCounts) {
        const artist = normField(byKey.get(key)?.artist);
        if (artist) {
            out.set(artist, Math.min(3, (out.get(artist) ?? 0) + count));
        }
    }
    return out;
}

/**
 * 从本机历史 / 收藏 / 自建歌单 / 播放反馈构建用户画像
 * 纯函数、只读输入，方便单测；所有权重都是相对值，最终由打分层归一化
 * playlists 只接受用户自己建的歌单（插件榜单 / 推荐歌单不算口味）
 */
export function buildProfile(input: {
    history: readonly MusicItem[];
    favorite: readonly MusicItem[];
    playlists?: readonly (readonly MusicItem[])[];
    feedback: readonly FeedbackEvent[];
    now: number;
}): UserProfile {
    const { history, favorite, playlists = [], feedback, now } = input;
    const positive = new Map<string, ProfileEntry>();
    const byKey = new Map<string, MusicItem>();
    const heardKeys = new Set<string>();

    const addPositive = (item: MusicItem, weight: number, at: number) => {
        const key = mediaKey(item);
        byKey.set(key, item);
        heardKeys.add(key);
        const prev = positive.get(key);
        if (prev) {
            prev.weight += weight;
            prev.lastAt = Math.max(prev.lastAt, at);
        } else {
            positive.set(key, { item, weight, lastAt: at });
        }
    };

    // 反馈中的完整播放：直接按收听时长加权
    const playFeedbackByKey = new Map<string, FeedbackEvent>();
    for (const event of feedback) {
        if (event.kind === 'play') {
            const prev = playFeedbackByKey.get(event.key);
            if (!prev || event.at > prev.at) {
                playFeedbackByKey.set(event.key, event);
            }
        }
    }

    // 历史：主信号，越近权重越高
    for (const item of history) {
        const at = typeof item.playedAt === 'number' ? item.playedAt : now;
        addPositive(item, 1.0 * decay(now - at, HALF_LIFE_DAYS), at);
    }
    // 收藏：最强的显式偏好，不衰减
    for (const item of favorite) {
        addPositive(item, FAVORITE_WEIGHT, now);
    }
    // 自建歌单：你亲手收进去的歌 = 明确的喜欢（不衰减；只取前 MAX_PLAYLIST_TRACKS 首，按歌单顺序）
    let playlistTracks = 0;
    for (const playlist of playlists) {
        for (const item of playlist) {
            if (playlistTracks >= MAX_PLAYLIST_TRACKS) {
                break;
            }
            addPositive(item, PLAYLIST_TRACK_WEIGHT, now);
            playlistTracks++;
        }
        if (playlistTracks >= MAX_PLAYLIST_TRACKS) {
            break;
        }
    }
    // 完整播放反馈：对超过 1 分钟的收听追加权重
    for (const [key, event] of playFeedbackByKey) {
        const item = byKey.get(key);
        if (!item) {
            continue;
        }
        const w =
            (event.seconds >= 60 ? 0.7 : 0.35) *
            decay(now - event.at, HALF_LIFE_DAYS);
        addPositive(item, w, event.at);
    }

    const { skipCounts } = resolveSkipState(feedback, now);
    const skippedArtists = buildSkippedArtists(skipCounts, byKey);

    // 负反馈扣减：同一首被跳过时，从正反馈里扣掉对应权重，最低留 0.05
    for (const [key, count] of skipCounts) {
        const entry = positive.get(key);
        if (entry) {
            entry.weight = Math.max(0.05, entry.weight - count * 0.9);
        }
    }

    // 歌手 / 专辑权重：正反馈汇总后，减去歌手级跳过惩罚
    const artistWeights = new Map<string, number>();
    const albumWeights = new Map<string, number>();
    for (const entry of positive.values()) {
        const artist = normField(entry.item.artist);
        const album = normField(entry.item.album);
        if (artist) {
            artistWeights.set(
                artist,
                (artistWeights.get(artist) ?? 0) + entry.weight,
            );
        }
        if (album) {
            albumWeights.set(
                album,
                (albumWeights.get(album) ?? 0) + entry.weight,
            );
        }
    }
    for (const [artist, count] of skippedArtists) {
        const cur = artistWeights.get(artist) ?? 0;
        artistWeights.set(artist, Math.max(0, cur - count * 1.2));
    }

    const sessions = splitSessions(history, now);

    return {
        positive,
        artistWeights,
        albumWeights,
        sessions,
        recent: history.slice(0, 12),
        skipCounts,
        skippedArtists,
        heardKeys,
        feedbackCount: feedback.length,
    };
}
