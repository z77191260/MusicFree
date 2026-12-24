import { mediaKey } from '@/utils/media';

import { buildCoplayGraph, type CoplayGraph } from './graph';
import { buildProfile } from './profile';
import { buildTagIndex, tagSimilarity, type TagIndex } from './similarity';
import {
    buildIdf,
    contentSimilarity,
    cosine,
    itemTokens,
    normField,
    tfidfVector,
    type SparseVector,
} from './text';

import type {
    Candidate,
    CandidateSource,
    FeedbackEvent,
    ProfileEntry,
    RecommendReason,
    Recommendation,
    ScoreBreakdown,
    UserProfile,
} from './types';
import type { MusicItem } from '@/types';

/**
 * 推荐分两步走：
 *  1) 确认「你喜欢什么」——画像把历史 / 收藏 / 自建歌单 / 完整播放折算成曲目权重，
 *     再挑出一组多样化的种子曲目（按歌手设上限、跨平台同曲去重）。
 *  2) 判断「什么歌算同类型」——对每首候选，按证据可靠度与种子逐项比较：
 *     同风格标签(平台歌单 tag) > 同歌手 > 共听共现 > 同专辑 > 歌名文本(仅弱佐证)。
 *  两步解耦后，候选取自任何平台榜单都能被同一套「类型相似度」衡量。
 */

/** 参与相似度比较的种子曲目上限 */
const MAX_SEEDS = 18;
/** 单个歌手最多占几个种子：避免一位歌手的歌淹没整个口味画像 */
const MAX_SEEDS_PER_ARTIST = 2;
/** MMR 多样性惩罚系数 */
const DIVERSITY_LAMBDA = 0.32;
/** 同一歌手在结果中最多出现几首 */
const MAX_PER_ARTIST = 2;
/** 默认输出条数 */
const DEFAULT_LIMIT = 40;

/** 「同类型」各证据通道的权重：事实级 > 平台曲风标签 > 共听行为 > 歌名文本 */
const SIM_WEIGHTS = {
    tag: 0.4,
    artist: 0.3,
    album: 0.08,
    coplay: 0.14,
    text: 0.08,
} as const;

/** 最终排序：类型匹配为主，短期会话与全画像亲和作补充；热度不参与此项，只作微量补位 */
const SCORE_WEIGHTS = {
    type: 0.58,
    session: 0.15,
    affinity: 0.15,
} as const;

/** 跨平台同曲识别键：歌名 + 歌手 */
function songIdentity(item: MusicItem): string {
    return `${normField(item.title)}|${normField(item.artist)}`;
}

/**
 * 从画像里挑种子曲目：按权重从高到低，跨平台同曲去重，每个歌手最多 2 首
 */
export function selectSeeds(profile: UserProfile): ProfileEntry[] {
    const sorted = [...profile.positive.values()]
        .filter(entry => entry.weight >= 0.08)
        .sort((a, b) => b.weight - a.weight);
    const seeds: ProfileEntry[] = [];
    const artistCounts = new Map<string, number>();
    const seenIdentity = new Set<string>();
    for (const entry of sorted) {
        if (seeds.length >= MAX_SEEDS) {
            break;
        }
        const identity = songIdentity(entry.item);
        if (seenIdentity.has(identity)) {
            continue;
        }
        const artist = normField(entry.item.artist);
        const used = artist ? artistCounts.get(artist) ?? 0 : 0;
        if (artist && used >= MAX_SEEDS_PER_ARTIST) {
            continue;
        }
        seenIdentity.add(identity);
        if (artist) {
            artistCounts.set(artist, used + 1);
        }
        seeds.push(entry);
    }
    return seeds;
}

/** 单条候选与单个种子的各通道相似度 */
interface SeedHit {
    seed: ProfileEntry;
    sim: number;
    tag: number;
    artist: number;
    album: number;
    coplay: number;
    text: number;
}

/** 计算单条候选的四路打分与主要贡献来源 */
function scoreOne(input: {
    candidate: Candidate;
    profile: UserProfile;
    graph: CoplayGraph;
    seeds: readonly ProfileEntry[];
    vectors: ReadonlyMap<string, SparseVector>;
    tagIndex: TagIndex;
    maxArtistWeight: number;
    maxAlbumWeight: number;
}): {
    base: number;
    breakdown: ScoreBreakdown;
    reason: RecommendReason;
    anchor?: string;
} {
    const {
        candidate,
        profile,
        graph,
        seeds,
        vectors,
        tagIndex,
        maxArtistWeight,
        maxAlbumWeight,
    } = input;
    const item = candidate.item;
    const key = mediaKey(item);
    const zero: ScoreBreakdown = {
        type: 0,
        tag: 0,
        artist: 0,
        album: 0,
        coplay: 0,
        text: 0,
        session: 0,
        affinity: 0,
        popularity: 0,
        penalty: 0,
        diversity: 0,
    };

    // 冷启动：没有画像，按榜单热度与来源覆盖度排序
    if (seeds.length === 0) {
        const originBonus =
            candidate.origin === 'topList'
                ? 0.12
                : candidate.origin === 'recommend'
                ? 0.08
                : candidate.origin === 'favorite'
                ? 0.06
                : 0;
        const popularity =
            originBonus +
            0.1 * (Math.log1p(candidate.occurrences) / Math.log1p(6)) +
            (candidate.rank !== undefined && candidate.rank < 10 ? 0.04 : 0);
        return {
            base: popularity,
            breakdown: { ...zero, popularity },
            reason: 'hot',
        };
    }

    const vec = vectors.get(key) ?? new Map<string, number>();
    const artist = normField(item.artist);
    const album = normField(item.album);
    const identity = songIdentity(item);

    // ---- 第二步：和「你喜欢的歌」比，判断它是不是同类型 ----
    const hits: SeedHit[] = [];
    for (const seed of seeds) {
        const seedItem = seed.item;
        const seedKey = mediaKey(seedItem);
        const seedArtist = normField(seedItem.artist);
        const seedAlbum = normField(seedItem.album);
        const tag = tagSimilarity(tagIndex, item, seedItem);
        const sameArtist =
            artist && seedArtist && artist === seedArtist ? 1 : 0;
        const sameAlbum =
            album &&
            seedAlbum &&
            album === seedAlbum &&
            identity !== songIdentity(seedItem)
                ? 1
                : 0;
        const coplay = graph.similarity(key, seedKey);
        const text = cosine(vec, vectors.get(seedKey) ?? new Map());
        const sim =
            SIM_WEIGHTS.tag * tag +
            SIM_WEIGHTS.artist * sameArtist +
            SIM_WEIGHTS.album * sameAlbum +
            SIM_WEIGHTS.coplay * coplay +
            SIM_WEIGHTS.text * text;
        if (sim > 0.02) {
            hits.push({
                seed,
                sim,
                tag,
                artist: sameArtist,
                album: sameAlbum,
                coplay,
                text,
            });
        }
    }
    // 取「喜欢程度 × 相似度」最高的 3 个种子作为锚点
    hits.sort((a, b) => b.sim * b.seed.weight - a.sim * a.seed.weight);
    const top = hits.slice(0, 3);
    const topWeight = top.reduce((sum, hit) => sum + hit.seed.weight, 0);
    const weightedAvg = (pick: (hit: SeedHit) => number): number =>
        topWeight > 0
            ? top.reduce((sum, hit) => sum + pick(hit) * hit.seed.weight, 0) /
              topWeight
            : 0;
    const typeMatch = weightedAvg(hit => hit.sim);
    const channels = {
        tag: weightedAvg(hit => hit.tag),
        artist: weightedAvg(hit => hit.artist),
        album: weightedAvg(hit => hit.album),
        coplay: weightedAvg(hit => hit.coplay),
        text: weightedAvg(hit => hit.text),
    };
    const typeAnchor = top[0]?.seed.item.title;

    // 3) 会话序列：最近听过的 8 首，共现与内容各半，越近权重越高（短期口味）
    let session = 0;
    const recent = profile.recent.slice(0, 8);
    for (let i = 0; i < recent.length; i++) {
        const r = recent[i];
        if (!r) {
            continue;
        }
        const rKey = mediaKey(r);
        const recency = 1 / (1 + i * 0.25);
        const co = graph.similarity(key, rKey);
        const text = contentSimilarity(
            vec,
            vectors.get(rKey) ?? new Map<string, number>(),
            item,
            r,
        );
        session = Math.max(session, (0.55 * co + 0.45 * text) * recency);
    }

    // 4) 全画像的歌手 / 专辑亲和度（整体口味分布，不是单首种子）
    const artistAffinity = artist
        ? (profile.artistWeights.get(artist) ?? 0) / maxArtistWeight
        : 0;
    const albumAffinity = album
        ? (profile.albumWeights.get(album) ?? 0) / maxAlbumWeight
        : 0;
    const affinity = Math.min(1, artistAffinity * 0.75 + albumAffinity * 0.25);

    // 5) 热度（多来源重复出现 / 榜单靠前）：只作补位，不再让平台榜单击穿个人偏好
    const popularity =
        0.05 * (Math.log1p(candidate.occurrences) / Math.log1p(6)) +
        (candidate.rank !== undefined && candidate.rank < 10 ? 0.02 : 0) +
        (candidate.origin === 'topList' ? 0.015 : 0);

    // 6) 负反馈惩罚：跳过过的曲目与歌手降权
    let penalty = 0;
    const skipCount = profile.skipCounts.get(key) ?? 0;
    if (skipCount > 0) {
        penalty += Math.min(0.85, 0.45 * skipCount);
    }
    if (artist) {
        const artistSkips = profile.skippedArtists.get(artist) ?? 0;
        if (artistSkips > 0) {
            penalty += Math.min(0.4, 0.18 * artistSkips);
        }
    }

    const base =
        SCORE_WEIGHTS.type * typeMatch +
        SCORE_WEIGHTS.session * session +
        SCORE_WEIGHTS.affinity * affinity +
        popularity -
        penalty;

    // 主贡献来源 → 推荐理由；四路都没贡献（纯靠热度补位）时标 hot
    const similarContribution =
        SCORE_WEIGHTS.type *
        (SIM_WEIGHTS.tag * channels.tag + SIM_WEIGHTS.text * channels.text);
    const contributions: [RecommendReason, number, string | undefined][] = [
        ['similar', similarContribution, typeAnchor],
        [
            'artist',
            SCORE_WEIGHTS.type * SIM_WEIGHTS.artist * channels.artist,
            artist,
        ],
        [
            'coplay',
            SCORE_WEIGHTS.type * SIM_WEIGHTS.coplay * channels.coplay,
            typeAnchor,
        ],
        ['session', SCORE_WEIGHTS.session * session, recent[0]?.title],
        ['artist', SCORE_WEIGHTS.affinity * affinity, artist],
    ];
    contributions.sort((a, b) => b[1] - a[1]);
    const best = contributions[0];
    const [reason, , anchor] =
        best && best[1] >= 0.015
            ? best
            : (['hot', 0, undefined] as [
                  RecommendReason,
                  number,
                  string | undefined,
              ]);

    return {
        base,
        breakdown: {
            ...zero,
            type: typeMatch,
            tag: channels.tag,
            artist: channels.artist,
            album: channels.album,
            coplay: channels.coplay,
            text: channels.text,
            session,
            affinity,
            popularity,
            penalty,
        },
        reason,
        anchor,
    };
}

/**
 * 混合排序 + MMR 多样性打散
 *
 * 类型匹配为主（标签 / 歌手 / 专辑 / 共现 / 文本），叠加短期会话与全画像亲和，
 * 用最大边际相关性避免结果被同一歌手、同一歌单或同一类歌刷屏
 */
export function rankCandidates(input: {
    profile: UserProfile;
    graph: CoplayGraph;
    candidates: readonly Candidate[];
    sources?: readonly CandidateSource[];
    now?: number;
    limit?: number;
}): Recommendation[] {
    const {
        profile,
        graph,
        candidates,
        sources = [],
        limit = DEFAULT_LIMIT,
    } = input;
    if (candidates.length === 0) {
        return [];
    }

    // 构建 IDF 语料：候选 + 正反馈种子
    const byKey = new Map<string, MusicItem>();
    for (const c of candidates) {
        byKey.set(mediaKey(c.item), c.item);
    }
    for (const entry of profile.positive.values()) {
        byKey.set(mediaKey(entry.item), entry.item);
    }
    const docs = [...byKey.values()].map(item => itemTokens(item));
    const idf = buildIdf(docs);
    const vectors = new Map<string, SparseVector>();
    for (const [key, item] of byKey) {
        vectors.set(key, tfidfVector(itemTokens(item), idf));
    }
    const tagIndex = buildTagIndex(candidates, sources);

    const seeds = selectSeeds(profile);
    const maxArtistWeight = Math.max(1, ...profile.artistWeights.values());
    const maxAlbumWeight = Math.max(1, ...profile.albumWeights.values());

    // 明确不喜欢（近 30 天内跳过 ≥ 2 且最后状态仍是 skip）直接排除
    let pool = candidates.filter(
        c => (profile.skipCounts.get(mediaKey(c.item)) ?? 0) < 2,
    );
    // 已听过的默认不重复推；不足 limit 时再放宽（降权）
    let allowHeard = false;
    if (
        pool.filter(c => !profile.heardKeys.has(mediaKey(c.item))).length <
        limit
    ) {
        allowHeard = true;
    }
    pool = pool.filter(
        c => allowHeard || !profile.heardKeys.has(mediaKey(c.item)),
    );

    const scored = pool.map(candidate => {
        const key = mediaKey(candidate.item);
        const scoredItem = scoreOne({
            candidate,
            profile,
            graph,
            seeds,
            vectors,
            tagIndex,
            maxArtistWeight,
            maxAlbumWeight,
        });
        const heardPenalty = profile.heardKeys.has(key) ? 0.55 : 1;
        return {
            candidate,
            key,
            base: scoredItem.base * heardPenalty,
            breakdown: scoredItem.breakdown,
            reason: scoredItem.reason,
            anchor: scoredItem.anchor,
        };
    });
    scored.sort((a, b) => b.base - a.base);

    // MMR 贪心挑选：与已选曲目的相似度越高，边际分越低
    const picked: Recommendation[] = [];
    const pickedKeys: string[] = [];
    const artistCounts = new Map<string, number>();
    const platformCounts = new Map<string, number>();
    const remaining = [...scored];

    while (picked.length < limit && remaining.length > 0) {
        // 同歌手硬上限：候选池足够大时最多取 2 首同歌手，宁可少返也不刷屏
        const choices = remaining.filter(c => {
            const artist = normField(c.candidate.item.artist);
            return !artist || (artistCounts.get(artist) ?? 0) < MAX_PER_ARTIST;
        });
        if (choices.length === 0) {
            break;
        }
        let bestIdx = 0;
        let bestValue = -Infinity;
        for (let i = 0; i < choices.length; i++) {
            const cand = choices[i];
            if (!cand) {
                continue;
            }
            let maxSim = 0;
            for (const pk of pickedKeys) {
                const co = graph.similarity(cand.key, pk);
                const tag = tagSimilarity(
                    tagIndex,
                    cand.candidate.item,
                    byKey.get(pk) ?? cand.candidate.item,
                );
                const text = contentSimilarity(
                    vectors.get(cand.key) ?? new Map(),
                    vectors.get(pk) ?? new Map(),
                    cand.candidate.item,
                    byKey.get(pk) ?? cand.candidate.item,
                );
                maxSim = Math.max(maxSim, co, tag, text);
            }
            const artist = normField(cand.candidate.item.artist);
            const artistUsed = artist ? artistCounts.get(artist) ?? 0 : 0;
            const platformUsed =
                platformCounts.get(cand.candidate.item.platform) ?? 0;
            let diversityPenalty = DIVERSITY_LAMBDA * maxSim;
            if (artistUsed >= MAX_PER_ARTIST) {
                diversityPenalty += 0.3;
            } else if (
                picked.length > 0 &&
                artist &&
                artist === normField(picked[picked.length - 1]?.item.artist)
            ) {
                diversityPenalty += 0.15;
            }
            if (platformUsed >= 6) {
                diversityPenalty += 0.12;
            }
            const value = cand.base - diversityPenalty;
            if (value > bestValue) {
                bestValue = value;
                bestIdx = i;
            }
        }
        const chosen = choices[bestIdx];
        if (!chosen) {
            break;
        }
        remaining.splice(remaining.indexOf(chosen), 1);
        const artist = normField(chosen.candidate.item.artist);
        if (artist) {
            artistCounts.set(artist, (artistCounts.get(artist) ?? 0) + 1);
        }
        platformCounts.set(
            chosen.candidate.item.platform,
            (platformCounts.get(chosen.candidate.item.platform) ?? 0) + 1,
        );
        pickedKeys.push(chosen.key);
        picked.push({
            item: chosen.candidate.item,
            score: Math.round(bestValue * 1000) / 1000,
            reason: chosen.reason,
            anchor: chosen.anchor,
            breakdown: {
                ...chosen.breakdown,
                diversity: Math.round(DIVERSITY_LAMBDA * 1000) / 1000,
            },
        });
    }
    return picked;
}

/** 一步生成推荐：画像 → 共现图 → 类型索引 → 两段式排序 */
export function generateRankings(input: {
    profile: UserProfile;
    candidates: readonly Candidate[];
    playlists: readonly (readonly MusicItem[])[];
    sources?: readonly CandidateSource[];
    now: number;
    limit?: number;
}): Recommendation[] {
    const graph = buildCoplayGraph({
        sessions: input.profile.sessions,
        playlists: [input.profile.sessions.flat(), ...input.playlists],
        now: input.now,
    });
    return rankCandidates({
        profile: input.profile,
        graph,
        candidates: input.candidates,
        sources: input.sources,
        now: input.now,
        limit: input.limit,
    });
}

/** 从历史 / 收藏 / 自建歌单 / 反馈直接构造画像的便捷入口 */
export function profileFrom(input: {
    history: readonly MusicItem[];
    favorite: readonly MusicItem[];
    playlists?: readonly (readonly MusicItem[])[];
    feedback: readonly FeedbackEvent[];
    now: number;
}): UserProfile {
    return buildProfile(input);
}
