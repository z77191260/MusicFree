import { mediaKey } from '@/utils/media';

import { buildCoplayGraph, type CoplayGraph } from './graph';
import { buildProfile } from './profile';
import {
    buildIdf,
    contentSimilarity,
    itemTokens,
    normField,
    tfidfVector,
    type SparseVector,
} from './text';

import type {
    Candidate,
    FeedbackEvent,
    ProfileEntry,
    RecommendReason,
    Recommendation,
    ScoreBreakdown,
    UserProfile,
} from './types';
import type { MusicItem } from '@/types';

/** 参与打分的种子曲目上限 */
const MAX_SEEDS = 16;
/** MMR 多样性惩罚系数 */
const DIVERSITY_LAMBDA = 0.32;
/** 同一歌手在结果中最多出现几首 */
const MAX_PER_ARTIST = 2;
/** 默认输出条数 */
const DEFAULT_LIMIT = 40;

/**
 * 打分时的归一化常数：四路都来自你本人的数据（会话 / 自建歌单 / 收藏 / 播放历史）
 * 歌手专辑亲和度占比上调，让收藏与自建歌单带来的偏好更有分量
 */
const WEIGHTS = {
    cf: 0.34,
    content: 0.26,
    session: 0.14,
    affinity: 0.22,
} as const;

/** 计算单条候选的四路打分与主要贡献来源 */
function scoreOne(input: {
    candidate: Candidate;
    profile: UserProfile;
    graph: CoplayGraph;
    seeds: readonly ProfileEntry[];
    vectors: ReadonlyMap<string, SparseVector>;
    maxArtistWeight: number;
    maxAlbumWeight: number;
    seedWeightSum: number;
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
        maxArtistWeight,
        maxAlbumWeight,
        seedWeightSum,
    } = input;
    const key = mediaKey(candidate.item);
    const zero: ScoreBreakdown = {
        cf: 0,
        content: 0,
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

    // 1) ItemCF：沿共现图找到用户听过的种子，取贡献最大的 3 个
    const neighbors = graph.neighbors(key);
    const neighborMap = new Map(neighbors);
    const cfHits: { entry: ProfileEntry; score: number }[] = [];
    for (const seed of seeds) {
        const seedKey = mediaKey(seed.item);
        const sim = neighborMap.get(seedKey) ?? graph.similarity(key, seedKey);
        if (sim > 0.01) {
            cfHits.push({ entry: seed, score: sim * seed.weight });
        }
    }
    cfHits.sort((a, b) => b.score - a.score);
    const cfRaw = cfHits.slice(0, 3).reduce((sum, h) => sum + h.score, 0);
    const cf = seedWeightSum > 0 ? Math.min(1, cfRaw / seedWeightSum) : 0;

    // 2) 内容相似度：与种子曲目的 TF-IDF + 歌手/专辑匹配
    const contentHits: { entry: ProfileEntry; score: number }[] = [];
    for (const seed of seeds.slice(0, 10)) {
        const seedKey = mediaKey(seed.item);
        const sim = contentSimilarity(
            vec,
            vectors.get(seedKey) ?? new Map<string, number>(),
            candidate.item,
            seed.item,
        );
        if (sim > 0.05) {
            contentHits.push({ entry: seed, score: sim * seed.weight });
        }
    }
    contentHits.sort((a, b) => b.score - a.score);
    const contentWeightSum = contentHits
        .slice(0, 3)
        .reduce((s, h) => s + h.entry.weight, 0);
    const content =
        contentWeightSum > 0
            ? Math.min(
                  1,
                  contentHits.slice(0, 3).reduce((s, h) => s + h.score, 0) /
                      contentWeightSum,
              )
            : 0;

    // 3) 会话序列：最近听过的 8 首，共现与内容各半，越近权重越高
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
            candidate.item,
            r,
        );
        session = Math.max(session, (0.55 * co + 0.45 * text) * recency);
    }

    // 4) 歌手 / 专辑亲和度
    const artist = normField(candidate.item.artist);
    const album = normField(candidate.item.album);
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
        WEIGHTS.cf * cf +
        WEIGHTS.content * content +
        WEIGHTS.session * session +
        WEIGHTS.affinity * affinity +
        popularity -
        penalty;

    // 主贡献来源 → 推荐理由；anchor 取最相关的种子曲名。四路都没贡献（纯靠热度补位）时标 hot
    const contributions: [RecommendReason, number, string | undefined][] = [
        ['coplay', WEIGHTS.cf * cf, cfHits[0]?.entry.item.title],
        [
            'similar',
            WEIGHTS.content * content,
            contentHits[0]?.entry.item.title,
        ],
        ['session', WEIGHTS.session * session, recent[0]?.title],
        ['artist', WEIGHTS.affinity * affinity, artist],
    ];
    contributions.sort((a, b) => b[1] - a[1]);
    const top = contributions[0];
    const [reason, , anchor] =
        top && top[1] >= 0.01
            ? top
            : (['hot', 0, undefined] as [
                  RecommendReason,
                  number,
                  string | undefined,
              ]);

    return {
        base,
        breakdown: {
            ...zero,
            cf,
            content,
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
 * 四路信号（ItemCF 共现 / TF-IDF 内容 / 最近会话 / 歌手专辑亲和）+ 热度与负反馈，
 * 用最大边际相关性避免结果被同一歌手或同一首的翻唱刷屏
 */
export function rankCandidates(input: {
    profile: UserProfile;
    graph: CoplayGraph;
    candidates: readonly Candidate[];
    now?: number;
    limit?: number;
}): Recommendation[] {
    const { profile, graph, candidates, limit = DEFAULT_LIMIT } = input;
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

    const seeds = [...profile.positive.values()]
        .filter(e => e.weight >= 0.08)
        .sort((a, b) => b.weight - a.weight)
        .slice(0, MAX_SEEDS);
    const seedWeightSum = seeds.reduce((s, e) => s + e.weight, 0);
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
            maxArtistWeight,
            maxAlbumWeight,
            seedWeightSum,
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
                const text = contentSimilarity(
                    vectors.get(cand.key) ?? new Map(),
                    vectors.get(pk) ?? new Map(),
                    cand.candidate.item,
                    byKey.get(pk) ?? cand.candidate.item,
                );
                maxSim = Math.max(maxSim, co, text);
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

/** 一步生成推荐：画像 → 共现图 → 混合排序 */
export function generateRankings(input: {
    profile: UserProfile;
    candidates: readonly Candidate[];
    playlists: readonly (readonly MusicItem[])[];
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
