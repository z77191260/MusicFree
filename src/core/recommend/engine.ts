import { mediaKey } from '@/utils/media';

import { dislikeIdOf } from './dislike';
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
    PlayStatTrack,
    Recommendation,
    StoredTagLookup,
    UserProfile,
} from './types';
import type { MusicItem } from '@/types';

/** MMR 多样性惩罚系数 */
const DIVERSITY_LAMBDA = 0.32;
/** 默认输出条数 */
const DEFAULT_LIMIT = 40;
/** 同一子平台 / 分组满这么多首后开始加子平台均衡惩罚 */
const GROUP_SOFT_CAP = 6;
/** 子平台均衡惩罚的基准值与超出后的递增值（封顶 6 档） */
const GROUP_PENALTY_BASE = 0.12;
const GROUP_PENALTY_STEP = 0.05;
/**
 * MMR 多样性精排只比较基础分最高的一批候选：全量候选池可到 2000 首，
 * 每轮对全部剩余候选做相似度比较太慢；头部这么多首足够挑出 40 首且差异极小
 */
const MMR_POOL_MIN = 200;
const MMR_POOL_PER_LIMIT = 6;

/** 候选所属子平台 / 分组：聚合插件按来源分组，本地及无分组条目退回条目自身的 platform */
function groupOf(candidate: Candidate): string {
    return candidate.group ?? candidate.item.platform ?? '';
}

export { selectSeeds } from './scoring';
export type { ExploreOptions } from './explore';

/**
 * 混合排序 + MMR 多样性打散
 *
 * 类型匹配为主（标签 / 歌手 / 歌手共现 / 共现 / 专辑 / 语言 / 文本），
 * 叠加短期会话与全画像亲和，用最大边际相关性避免同一歌手、同一歌单或同一版本族刷屏；
 * 最后按比例插入探索位
 */
type RankInput = {
    profile: UserProfile;
    graph: CoplayGraph;
    artistGraph?: ArtistGraph;
    candidates: readonly Candidate[];
    sources?: readonly CandidateSource[];
    /** 历史「歌曲→标签」字典查询（可选；不传则只用当前候选池标签） */
    lookupStoredTags?: StoredTagLookup;
    now?: number;
    limit?: number;
    explore?: ExploreOptions;
    /** 换一批时排除上一批已展示过的曲目（剩余候选足够时才生效） */
    excludeKeys?: ReadonlySet<string>;
};

/** 单次同步片段的时长预算（ms）：刷新推荐在后台以协作方式跑，不长时间占住 JS 线程 */
const SLICE_BUDGET_MS = 8;

/**
 * 让出一拍：优先 setImmediate（RN 里跑在本轮 JS 之后，不按帧等待），
 * 没有时退回 setTimeout(0)；不能用会等下一帧显示的调度，否则几十次让出会把刷新拖到十几秒
 */
function yieldToEventLoop(): Promise<void> {
    return new Promise<void>(resolve => {
        if (typeof setImmediate === 'function') {
            setImmediate(resolve);
        } else {
            setTimeout(resolve, 0);
        }
    });
}

/**
 * 排序主体写成生成器：耗时阶段按时间片主动让出，同步入口一路跑完、异步入口在让出点等一拍，
 * 算法与结果在两种入口下完全一致
 */
function* rankCandidatesSteps(
    input: RankInput,
): Generator<void, Recommendation[], void> {
    const {
        profile,
        graph,
        candidates,
        sources = [],
        lookupStoredTags,
        limit = DEFAULT_LIMIT,
        explore,
    } = input;
    if (candidates.length === 0) {
        return [];
    }
    yield;
    const now = input.now ?? 0;
    let sliceAt = Date.now();

    // 构建 IDF 语料：候选 + 正反馈种子
    const byKey = new Map<string, MusicItem>();
    for (const c of candidates) {
        byKey.set(mediaKey(c.item), c.item);
    }
    for (const entry of profile.positive.values()) {
        byKey.set(mediaKey(entry.item), entry.item);
    }
    // MMR 每轮要对「候选 × 已选」比较内容相似度：归一化字段先按曲目备好，别在热循环里反复归一
    const norms = new Map<
        string,
        { artist: string; album: string; title: string; platform: string }
    >();
    for (const [key, item] of byKey) {
        norms.set(key, {
            artist: normField(item.artist),
            album: normField(item.album),
            title: normField(item.title),
            platform: item.platform,
        });
    }
    const docs: string[][] = [];
    for (const item of byKey.values()) {
        docs.push(itemTokens(item));
        if (Date.now() - sliceAt >= SLICE_BUDGET_MS) {
            yield;
            sliceAt = Date.now();
        }
    }
    const idf = buildIdf(docs);
    const vectors = new Map<string, SparseVector>();
    let vectorTick = 0;
    for (const [key, item] of byKey) {
        vectors.set(key, tfidfVector(itemTokens(item), idf));
        if (
            (vectorTick += 1) % 16 === 0 &&
            Date.now() - sliceAt >= SLICE_BUDGET_MS
        ) {
            yield;
            sliceAt = Date.now();
        }
    }
    const tagIndex = buildTagIndex(candidates, sources, lookupStoredTags);
    yield;
    sliceAt = Date.now();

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

    // 明确不喜欢（近 30 天内低比例跳过 ≥ 2 且最后状态仍是负分）与手动标记「不喜欢」直接排除
    const dislikedIds = profile.dislikedIds ?? new Set<string>();
    let pool = candidates.filter(
        c =>
            (profile.skipCounts.get(mediaKey(c.item)) ?? 0) < 2 &&
            !dislikedIds.has(mediaKey(c.item)) &&
            !dislikedIds.has(dislikeIdOf(c.item)),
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
    // 换一批：排除上一批已展示过的歌，候选池足够大时才排除（不然宁可重复也不把结果打空）
    const excludeKeys = input.excludeKeys;
    if (excludeKeys && excludeKeys.size > 0) {
        const withoutShown = pool.filter(
            c => !excludeKeys.has(mediaKey(c.item)),
        );
        if (withoutShown.length >= limit) {
            pool = withoutShown;
        }
    }

    const scored: {
        candidate: Candidate;
        key: string;
        base: number;
        breakdown: ReturnType<typeof scoreOne>['breakdown'];
        reason: ReturnType<typeof scoreOne>['reason'];
        anchor?: string;
        artist: string;
        family: string;
        maxSim: number;
    }[] = [];
    for (const candidate of pool) {
        const item = candidate.item;
        const key = mediaKey(item);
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
        scored.push({
            candidate,
            key,
            base: scoredItem.base * heardPenalty,
            breakdown: scoredItem.breakdown,
            reason: scoredItem.reason,
            anchor: scoredItem.anchor,
            artist: normField(item.artist),
            family: versionFamily(item),
            /** 与已选曲目的最大相似度：每选入一首只增量更新一次，避免每轮对已选全量重算 */
            maxSim: 0,
        });
        if (Date.now() - sliceAt >= SLICE_BUDGET_MS) {
            yield;
            sliceAt = Date.now();
        }
    }
    scored.sort((a, b) => b.base - a.base);
    const mmrPoolSize = Math.min(
        scored.length,
        Math.max(MMR_POOL_MIN, limit * MMR_POOL_PER_LIMIT),
    );

    // MMR 贪心挑选：与已选曲目的相似度越高，边际分越低
    const picked: Recommendation[] = [];
    const pickedFamilies = new Set<string>();
    const artistCounts = new Map<string, number>();
    const groupCounts = new Map<string, number>();
    const remaining = scored.slice(0, mmrPoolSize);

    while (picked.length < limit && remaining.length > 0) {
        // 同歌手硬上限 + 同版本族去重：候选池足够大时最多取 2 首同歌手，宁缺毋滥
        const choices = remaining.filter(c => {
            if (
                c.artist &&
                (artistCounts.get(c.artist) ?? 0) >= MAX_PER_ARTIST
            ) {
                return false;
            }
            return !c.family || !pickedFamilies.has(c.family);
        });
        if (choices.length === 0) {
            break;
        }
        let bestIdx = 0;
        let bestValue = -Infinity;
        const lastArtist = picked.length
            ? normField(picked[picked.length - 1]?.item.artist)
            : '';
        for (let i = 0; i < choices.length; i++) {
            const cand = choices[i];
            if (!cand) {
                continue;
            }
            const artistUsed = cand.artist
                ? artistCounts.get(cand.artist) ?? 0
                : 0;
            const groupUsed = groupCounts.get(groupOf(cand.candidate)) ?? 0;
            let diversityPenalty = DIVERSITY_LAMBDA * cand.maxSim;
            if (artistUsed >= MAX_PER_ARTIST) {
                diversityPenalty += 0.3;
            } else if (
                picked.length > 0 &&
                cand.artist &&
                cand.artist === lastArtist
            ) {
                diversityPenalty += 0.15;
            }
            // 子平台软上限：超出的越多罚得越重，聚合插件内部各平台轮流上桌
            if (groupUsed >= GROUP_SOFT_CAP) {
                diversityPenalty +=
                    GROUP_PENALTY_BASE +
                    GROUP_PENALTY_STEP *
                        Math.min(6, groupUsed - GROUP_SOFT_CAP);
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
        if (chosen.artist) {
            artistCounts.set(
                chosen.artist,
                (artistCounts.get(chosen.artist) ?? 0) + 1,
            );
        }
        if (chosen.family) {
            pickedFamilies.add(chosen.family);
        }
        const chosenGroup = groupOf(chosen.candidate);
        groupCounts.set(chosenGroup, (groupCounts.get(chosenGroup) ?? 0) + 1);
        // 新入选项只和剩余候选各比一次，更新各自的最高相似度（MMR 相似度项只取 max）
        const chosenVec = vectors.get(chosen.key) ?? new Map();
        let sinceTick = 0;
        for (const cand of remaining) {
            if (
                (sinceTick += 1) % 64 === 0 &&
                Date.now() - sliceAt >= SLICE_BUDGET_MS
            ) {
                yield;
                sliceAt = Date.now();
            }
            if (cand.maxSim >= 1) {
                continue;
            }
            const co = graph.similarity(cand.key, chosen.key);
            // 同曲风打散打折：同一 tag 的歌很多，不应像「同一首歌」那样重罚
            const tag =
                tagSimilarity(
                    tagIndex,
                    cand.candidate.item,
                    chosen.candidate.item,
                ) * 0.6;
            // 与 contentSimilarity 同一公式，用备好的归一化字段算
            const a = norms.get(cand.key);
            const b = norms.get(chosen.key);
            const vecA = vectors.get(cand.key);
            let text = 0;
            if (a && b && vecA) {
                let bonus = 0;
                if (a.artist && a.artist === b.artist) {
                    bonus += 0.35;
                }
                if (a.album && a.album === b.album && a.title !== b.title) {
                    bonus += 0.12;
                }
                if (a.platform === b.platform) {
                    bonus += 0.04;
                }
                text = Math.min(1, cosine(vecA, chosenVec) * 0.72 + bonus);
            }
            const sim = Math.max(co, tag, text);
            if (sim > cand.maxSim) {
                cand.maxSim = sim;
            }
        }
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
        if (Date.now() - sliceAt >= SLICE_BUDGET_MS) {
            yield;
            sliceAt = Date.now();
        }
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

function drainRanking(
    steps: Generator<void, Recommendation[], void>,
): Recommendation[] {
    let step = steps.next();
    while (!step.done) {
        step = steps.next();
    }
    return step.value;
}

async function drainRankingAsync(
    steps: Generator<void, Recommendation[], void>,
): Promise<Recommendation[]> {
    let step = steps.next();
    while (!step.done) {
        await yieldToEventLoop();
        step = steps.next();
    }
    return step.value;
}

/** 同步排序入口（单测 / 小数据）：与异步入口结果一致 */
export function rankCandidates(input: RankInput): Recommendation[] {
    return drainRanking(rankCandidatesSteps(input));
}

/** 协作式异步排序：耗时阶段按时间片让出事件循环，避免刷新推荐时卡住转场与点击 */
export async function rankCandidatesAsync(
    input: RankInput,
): Promise<Recommendation[]> {
    return drainRankingAsync(rankCandidatesSteps(input));
}

type GenerateRankingsInput = {
    profile: UserProfile;
    candidates: readonly Candidate[];
    playlists: readonly (readonly MusicItem[])[];
    sources?: readonly CandidateSource[];
    /** 历史「歌曲→标签」字典查询（可选；由推荐单例注入） */
    lookupStoredTags?: StoredTagLookup;
    now: number;
    limit?: number;
    explore?: ExploreOptions;
    /** 推荐歌单 / 榜单来源分组（低权重进共现图，只用于候选相似度，不进用户画像） */
    sourcePlaylists?: readonly (readonly MusicItem[])[];
    /** 换一批时排除上一批已展示过的曲目 */
    excludeKeys?: ReadonlySet<string>;
};

function buildRankingGraphs(input: GenerateRankingsInput): {
    graph: CoplayGraph;
    artistGraph: ArtistGraph;
} {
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
    return { graph, artistGraph };
}

function rankingInput(
    input: GenerateRankingsInput,
    graphs: { graph: CoplayGraph; artistGraph: ArtistGraph },
): RankInput {
    return {
        profile: input.profile,
        graph: graphs.graph,
        artistGraph: graphs.artistGraph,
        candidates: input.candidates,
        sources: input.sources,
        lookupStoredTags: input.lookupStoredTags,
        now: input.now,
        limit: input.limit,
        explore: input.explore,
        excludeKeys: input.excludeKeys,
    };
}

/** 一步生成推荐：画像 → 共现图 → 歌手共现图 → 类型索引 → 两段式排序 + 探索位 */
export function generateRankings(
    input: GenerateRankingsInput,
): Recommendation[] {
    return rankCandidates(rankingInput(input, buildRankingGraphs(input)));
}

/** 协作式异步生成：先让出一拍再起算，之后在排序时间片内持续让出（推荐页 / 播放页背景刷新用） */
export async function generateRankingsAsync(
    input: GenerateRankingsInput,
): Promise<Recommendation[]> {
    await yieldToEventLoop();
    return rankCandidatesAsync(rankingInput(input, buildRankingGraphs(input)));
}

/** 从历史 / 收藏 / 自建歌单 / 反馈 / 听歌统计直接构造画像的便捷入口 */
export function profileFrom(input: {
    history: readonly MusicItem[];
    favorite: readonly MusicItem[];
    playlists?: readonly (readonly MusicItem[])[];
    feedback: readonly FeedbackEvent[];
    trackStats?: readonly PlayStatTrack[];
    /** 手动标记「不喜欢」的曲目 id（跨平台同曲身份） */
    disliked?: ReadonlySet<string>;
    now: number;
}): UserProfile {
    return buildProfile(input);
}
