import { mediaKey } from '@/utils/media';

import { dislikeIdOf } from './dislike';
import { normField } from './text';

import type {
    FeedbackEvent,
    PlayStatTrack,
    ProfileEntry,
    UserProfile,
} from './types';
import type { MusicItem } from '@/types';

/** 听歌会话间隔上限：相邻两次播放超过 30 分钟视为新会话 */
const SESSION_GAP_MS = 30 * 60 * 1000;
/** 正反馈时间衰减半衰期（天） */
const HALF_LIFE_DAYS = 14;
/** 单个会话最多保留多少首（防止一次的长时间循环播放压垮共现图） */
const MAX_SESSION_LEN = 30;
/** 最多保留多少个历史会话 */
const MAX_SESSIONS = 20;
/** 收藏的偏好权重：远高于单次历史播放（1.0）与完整播放附加（≤1.0） */
const FAVORITE_WEIGHT = 5.0;
/** 自建歌单里每首歌的偏好权重：你主动收进去的，算明确的喜欢，但不带时间衰减 */
const PLAYLIST_TRACK_WEIGHT = 1.5;
/** 自建歌单最多采纳多少首歌进画像（防止超大歌单稀释历史与会话信号） */
const MAX_PLAYLIST_TRACKS = 300;

/** 负反馈有效窗口（天） */
const NEGATIVE_WINDOW_DAYS = 30;
/** 低比例跳过阈值：听完比例低于此值算「不喜欢」 */
export const LOW_COMPLETION_RATIO = 0.3;
/** 新歌首听折扣：一首歌第一次收听事件的反馈只算 60%，多次验证后才全额生效 */
export const FIRST_LISTEN_DISCOUNT = 0.6;
/** 低于此秒数视为加载 / 误触，不参与完成度打分 */
export const MIN_FEEDBACK_SECONDS = 8;

/** 长期重听加成：至少累计播放这么多次、且累计收听至少这么多秒，才认可为「反复在听」 */
export const REPLAY_MIN_PLAYS = 3;
export const REPLAY_MIN_SECONDS = 120;
/** 重听加成：播放次数每翻一倍加 0.25 权重 */
const REPLAY_BOOST_PER_DOUBLING = 0.25;
/** 单曲重听加成上限：低于一次完整收听的 +1.0，高于泛泛听过的历史权重 */
export const REPLAY_BOOST_CAP = 0.6;

const DAY_MS = 24 * 60 * 60 * 1000;

/** 指数时间衰减：age 越久权重越低，下限 0.05 */
export function decay(ageMs: number, halfLifeDays: number): number {
    const ageDays = Math.max(0, ageMs) / DAY_MS;
    return Math.max(0.05, Math.pow(0.5, ageDays / halfLifeDays));
}

/**
 * 单曲重听加成：min(上限, 0.25 × log2(播放次数)) × 时间衰减
 *
 * 与「最近一次完成度」互补：这里看跨会话累计播放了多少遍，给反复在听的老歌
 * 一份长期偏好；累计不足门槛（<3 次或 <120 秒）返回 0
 */
export function replayBoost(
    plays: number,
    seconds: number,
    lastAt: number,
    now: number,
): number {
    if (
        !Number.isFinite(plays) ||
        !Number.isFinite(seconds) ||
        plays < REPLAY_MIN_PLAYS ||
        seconds < REPLAY_MIN_SECONDS
    ) {
        return 0;
    }
    const raw = Math.min(
        REPLAY_BOOST_CAP,
        REPLAY_BOOST_PER_DOUBLING * Math.log2(plays),
    );
    const age = Number.isFinite(lastAt) ? now - lastAt : 0;
    return raw * decay(age, HALF_LIFE_DAYS);
}

/**
 * 完成度打分：把「停留了这首歌的几成」折算成喜好分（-1 ~ +1）
 *
 *  听完比例        含义           分数
 *  ≥90% / 播完     非常喜欢       +1.0
 *  60% ~ 90%       有点想听       +0.4
 *  30% ~ 60%       无感           -0.2
 *  10% ~ 30%       不喜欢         -0.6
 *  <10%            很不喜欢       -1.0
 *
 * 缺少 ratio 的旧事件（升级前写入）沿用原二元规则，保持兼容
 */
export function completionScore(
    event: Pick<FeedbackEvent, 'kind' | 'seconds' | 'ratio' | 'completed'>,
): number {
    if (event.completed || (event.ratio !== undefined && event.ratio >= 0.9)) {
        return 1.0;
    }
    if (event.ratio !== undefined) {
        if (event.seconds < MIN_FEEDBACK_SECONDS) {
            return 0;
        }
        if (event.ratio < 0.1) {
            return -1.0;
        }
        if (event.ratio < 0.3) {
            return -0.6;
        }
        if (event.ratio < 0.6) {
            return -0.2;
        }
        return 0.4;
    }
    if (event.kind === 'play') {
        return event.seconds >= 60 ? 0.7 : 0.35;
    }
    return -0.9;
}

/** 事件是否为「低比例跳过」（没听多少就切走） */
function isLowCompletion(event: FeedbackEvent): boolean {
    return event.ratio === undefined
        ? event.kind === 'skip'
        : event.ratio < LOW_COMPLETION_RATIO;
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

/** 每个 key 最近一次反馈事件与总事件次数 */
function latestFeedback(feedback: readonly FeedbackEvent[]): {
    latest: Map<string, FeedbackEvent>;
    counts: Map<string, number>;
} {
    const latest = new Map<string, FeedbackEvent>();
    const counts = new Map<string, number>();
    for (const event of feedback) {
        counts.set(event.key, (counts.get(event.key) ?? 0) + 1);
        const prev = latest.get(event.key);
        if (!prev || event.at >= prev.at) {
            latest.set(event.key, event);
        }
    }
    return { latest, counts };
}

/**
 * 计算每首歌的净反馈状态：
 * - 以最近一次收听事件的完成度分判定正负；
 * - 近 30 天内低比例跳过 ≥ 2 次且最后状态仍是负分 → 记入 skipCounts（引擎据此排除）；
 * - 之后又完整听完（最近事件为正）则撤销，避免「手滑切走」永久拉黑。
 */
export function resolveSkipState(
    feedback: readonly FeedbackEvent[],
    now: number,
): { skipCounts: Map<string, number>; skippedArtists: Map<string, number> } {
    const { latest } = latestFeedback(feedback);
    const lowCounts = new Map<string, number>();
    for (const event of feedback) {
        const age = now - event.at;
        if (age < 0 || age > NEGATIVE_WINDOW_DAYS * DAY_MS) {
            continue;
        }
        if (completionScore(event) >= 0 || !isLowCompletion(event)) {
            continue;
        }
        lowCounts.set(event.key, (lowCounts.get(event.key) ?? 0) + 1);
    }
    const skipCounts = new Map<string, number>();
    for (const [key, count] of lowCounts) {
        const last = latest.get(key);
        if (!last || completionScore(last) >= 0) {
            continue;
        }
        skipCounts.set(key, Math.min(3, Math.max(1, count)));
    }
    // 歌手级惩罚需要曲目信息，由 buildProfile 汇总（buildSkippedArtists）
    return { skipCounts, skippedArtists: new Map() };
}

/**
 * 把反馈里的歌手级惩罚从 skipCounts 汇总出来
 * 单次切歌不封杀歌手；近 30 天该歌手被低比例跳过累计 ≥ 2 次才升级（每 2 次升 1 级，最多 3 级）
 */
function buildSkippedArtists(
    skipCounts: ReadonlyMap<string, number>,
    byKey: ReadonlyMap<string, MusicItem>,
): Map<string, number> {
    const raw = new Map<string, number>();
    for (const [key, count] of skipCounts) {
        const artist = normField(byKey.get(key)?.artist);
        if (artist) {
            raw.set(artist, (raw.get(artist) ?? 0) + count);
        }
    }
    const out = new Map<string, number>();
    for (const [artist, count] of raw) {
        if (count >= 2) {
            out.set(artist, Math.min(3, Math.floor(count / 2)));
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
    /** 听歌统计的曲目累计（可选；用于补长期重听偏好） */
    trackStats?: readonly PlayStatTrack[];
    /** 用户手动标记「不喜欢」的曲目 id（跨平台同曲身份）：不算进口味，也不作为正反馈 */
    disliked?: ReadonlySet<string>;
    now: number;
}): UserProfile {
    const {
        history,
        favorite,
        playlists = [],
        feedback,
        trackStats,
        disliked = new Set<string>(),
        now,
    } = input;
    const positive = new Map<string, ProfileEntry>();
    const byKey = new Map<string, MusicItem>();
    const heardKeys = new Set<string>();
    /**「不喜欢」判定：同一首歌换平台出现也命中 */
    const blocked = (item: MusicItem): boolean =>
        disliked.size > 0 &&
        (disliked.has(mediaKey(item)) || disliked.has(dislikeIdOf(item)));
    // 不喜欢的历史不算进会话、最近收听与画像
    const tasteHistory = history.filter(item => !blocked(item));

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

    // 历史：主信号，越近权重越高（不喜欢的不算进口味）
    for (const item of tasteHistory) {
        const at = typeof item.playedAt === 'number' ? item.playedAt : now;
        addPositive(item, 1.0 * decay(now - at, HALF_LIFE_DAYS), at);
    }
    // 收藏：最强的显式偏好，不衰减（不喜欢的不算）
    for (const item of favorite) {
        if (!blocked(item)) {
            addPositive(item, FAVORITE_WEIGHT, now);
        }
    }
    // 自建歌单：你亲手收进去的歌 = 明确的喜欢（不衰减；只取前 MAX_PLAYLIST_TRACKS 首，按歌单顺序）
    let playlistTracks = 0;
    for (const playlist of playlists) {
        for (const item of playlist) {
            if (playlistTracks >= MAX_PLAYLIST_TRACKS) {
                break;
            }
            if (blocked(item)) {
                continue;
            }
            addPositive(item, PLAYLIST_TRACK_WEIGHT, now);
            playlistTracks++;
        }
        if (playlistTracks >= MAX_PLAYLIST_TRACKS) {
            break;
        }
    }

    // 播放反馈：按完成度打分（每首歌只取最近一次，避免循环累加；首听打折）
    const { latest, counts } = latestFeedback(feedback);
    const dislikedKeys = new Set<string>();
    /** 每首歌由反馈贡献的正权重（用于与统计的重听加成取较大值，避免重复计分） */
    const feedbackWeight = new Map<string, number>();
    for (const [key, event] of latest) {
        let score = completionScore(event);
        if (score === 0) {
            continue;
        }
        if ((counts.get(key) ?? 0) === 1) {
            score *= FIRST_LISTEN_DISCOUNT;
        }
        const item = byKey.get(key);
        if (score > 0) {
            if (item && !blocked(item)) {
                addPositive(item, score, event.at);
                feedbackWeight.set(key, score);
            }
            continue;
        }
        // 负分：从正反馈里扣减，最低留 0.05；低比例跳过记入类型级负反馈样本
        const entry = positive.get(key);
        if (entry) {
            entry.weight = Math.max(0.05, entry.weight + score);
        }
        if (
            isLowCompletion(event) &&
            now - event.at <= NEGATIVE_WINDOW_DAYS * DAY_MS
        ) {
            dislikedKeys.add(key);
        }
    }

    // 长期重听加成：统计的保留期比反馈事件长，补上「反复在听的老歌」
    // 去重：反馈已给出正权重的曲目只取两者较大；最近一次明确负分的不再抬权重
    if (trackStats && trackStats.length > 0) {
        for (const stat of trackStats) {
            if (blocked(stat.item)) {
                continue;
            }
            const key = mediaKey(stat.item);
            heardKeys.add(key);
            if (!byKey.has(key)) {
                byKey.set(key, stat.item);
            }
            const last = latest.get(key);
            if (last && completionScore(last) < 0) {
                continue;
            }
            const boost = replayBoost(
                stat.plays,
                stat.seconds,
                stat.lastAt,
                now,
            );
            if (boost <= 0) {
                continue;
            }
            const covered = last ? feedbackWeight.get(key) ?? 0 : 0;
            const delta = boost - covered;
            if (delta > 0) {
                addPositive(stat.item, delta, stat.lastAt);
            }
        }
    }

    const { skipCounts } = resolveSkipState(feedback, now);
    const skippedArtists = buildSkippedArtists(skipCounts, byKey);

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
    for (const [artist, level] of skippedArtists) {
        const cur = artistWeights.get(artist) ?? 0;
        artistWeights.set(artist, Math.max(0, cur - level * 1.2));
    }

    const sessions = splitSessions(tasteHistory, now);

    return {
        positive,
        artistWeights,
        albumWeights,
        sessions,
        recent: tasteHistory.slice(0, 12),
        skipCounts,
        skippedArtists,
        dislikedKeys,
        dislikedIds: new Set(disliked),
        heardKeys,
        feedbackCount: feedback.length,
    };
}
