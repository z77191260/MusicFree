import { mediaKey } from '@/utils/media';

import { insertExplores, MAX_PER_ARTIST, type ExploreOptions } from './explore';
import { versionFamily } from './features';
import {
    buildArtistGraph,
    buildCoplayGraph,
    type ArtistGraph,
    type CoplayGraph,
} from './graph';
import { buildProfile } from './profile';
import { scoreOne, selectSeeds } from './scoring';
import { buildTagIndex, tagSimilarity } from './similarity';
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
    CandidateSource,
    FeedbackEvent,
    Recommendation,
    UserProfile,
} from './types';
import type { MusicItem } from '@/types';

/** MMR 多样性惩罚系数 */
const DIVERSITY_LAMBDA = 0.32;
/** 默认输出条数 */
const DEFAULT_LIMIT = 40;

export { selectSeeds } from './scoring';
export type { ExploreOptions } from './explore';

/**
 * 混合排序 + MMR 多样性打散
 *
 * 类型匹配为主（标签 / 歌手 / 歌手共现 / 共现 / 专辑 / 语言 / 文本），
 * 叠加短期会话与全画像亲和，用最大边际相关性避免同一歌手、同一歌单或同一版本族刷屏；
 * 最后按比例插入探索位
 */
export function rankCandidates(input: {
    profile: UserProfile;
    graph: CoplayGraph;
    artistGraph?: ArtistGraph;
    candidates: readonly Candidate[];
    sources?: readonly CandidateSource[];
    now?: number;
    limit?: number;
    explore?: ExploreOptions;
}): Recommendation[] {
    const {
        profile,
        graph,
        candidates,
        sources = [],
        limit = DEFAULT_LIMIT,
        explore,
    } = input;
    if (candidates.length === 0) {
        return [];
    }
    const now = input.now ?? 0;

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

    // 类型级负反馈：统计每个标签下被低比例跳过的不同曲目数
    const dislikedTagCounts = new Map<string, number>();
    if (profile.dislikedKeys.size > 0) {
        const byTag = new Map<string, Set<string>>();
        for (const key of profile.dislikedKeys) {
            const item = byKey.get(key);
            if (!item) {
                continue;
            }
            for (const tag of tagIndex.tagWeightsOf(item).keys()) {
                let set = byTag.get(tag);
                if (!set) {
                    set = new Set();
                    byTag.set(tag, set);
                }
                set.add(key);
            }
        }
        for (const [tag, set] of byTag) {
            dislikedTagCounts.set(tag, set.size);
        }
    }

    // 歌手共现图：会话 + 自建歌单 + 画像里权重最高的前 30 首（常一起被喜欢）
    const likedTop = [...profile.positive.values()]
        .sort((a, b) => b.weight - a.weight)
        .slice(0, 30)
        .map(entry => entry.item);
    const artistGraph =
        input.artistGraph ??
        buildArtistGraph({
            sessions: profile.sessions,
            playlists: likedTop.length > 0 ? [likedTop] : [],
            now,
        });

    const seeds = selectSeeds(profile);
    const maxArtistWeight = Math.max(1, ...profile.artistWeights.values());
    const maxAlbumWeight = Math.max(1, ...profile.albumWeights.values());

    // 明确不喜欢（近 30 天内低比例跳过 ≥ 2 且最后状态仍是负分）直接排除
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
            artistGraph,
            seeds,
            vectors,
            tagIndex,
            dislikedTagCounts,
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
    const pickedFamilies = new Set<string>();
    const artistCounts = new Map<string, number>();
    const platformCounts = new Map<string, number>();
    const remaining = [...scored];

    while (picked.length < limit && remaining.length > 0) {
        // 同歌手硬上限 + 同版本族去重：候选池足够大时最多取 2 首同歌手，宁缺毋滥
        const choices = remaining.filter(c => {
            const artist = normField(c.candidate.item.artist);
            if (artist && (artistCounts.get(artist) ?? 0) >= MAX_PER_ARTIST) {
                return false;
            }
            const family = versionFamily(c.candidate.item);
            return !family || !pickedFamilies.has(family);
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
                // 同曲风打散打折：同一 tag 的歌很多，不应像「同一首歌」那样重罚
                const tag =
                    tagSimilarity(
                        tagIndex,
                        cand.candidate.item,
                        byKey.get(pk) ?? cand.candidate.item,
                    ) * 0.6;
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
        const family = versionFamily(chosen.candidate.item);
        if (family) {
            pickedFamilies.add(family);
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

    // 探索位：有个人画像时才插（冷启动全是热门，不需要再插热门）
    if (explore && seeds.length > 0) {
        return insertExplores({
            picked,
            candidates,
            profile,
            options: explore,
            limit,
        });
    }
    return picked;
}

/** 一步生成推荐：画像 → 共现图 → 歌手共现图 → 类型索引 → 两段式排序 + 探索位 */
export function generateRankings(input: {
    profile: UserProfile;
    candidates: readonly Candidate[];
    playlists: readonly (readonly MusicItem[])[];
    sources?: readonly CandidateSource[];
    now: number;
    limit?: number;
    explore?: ExploreOptions;
    /** 推荐歌单 / 榜单来源分组（低权重进共现图，只用于候选相似度，不进用户画像） */
    sourcePlaylists?: readonly (readonly MusicItem[])[];
}): Recommendation[] {
    const graph = buildCoplayGraph({
        sessions: input.profile.sessions,
        playlists: [
            input.profile.sessions.flat(),
            ...input.playlists,
            ...(input.sourcePlaylists ?? []),
        ],
        now: input.now,
    });
    const likedTop = [...input.profile.positive.values()]
        .sort((a, b) => b.weight - a.weight)
        .slice(0, 30)
        .map(entry => entry.item);
    const artistGraph = buildArtistGraph({
        sessions: input.profile.sessions,
        playlists: [
            ...input.playlists,
            ...(likedTop.length > 0 ? [likedTop] : []),
        ],
        now: input.now,
    });
    return rankCandidates({
        profile: input.profile,
        graph,
        artistGraph,
        candidates: input.candidates,
        sources: input.sources,
        now: input.now,
        limit: input.limit,
        explore: input.explore,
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
