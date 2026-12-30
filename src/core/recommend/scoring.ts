import { mediaKey } from '@/utils/media';

import { languageOf } from './features';
import { tagSimilarity, type TagIndex } from './similarity';
import { cosine, normField, type SparseVector } from './text';

import type { ArtistGraph, CoplayGraph } from './graph';
import type {
    Candidate,
    ProfileEntry,
    RecommendReason,
    ScoreBreakdown,
    UserProfile,
} from './types';
import type { MusicItem } from '@/types';

/**
 * 打分与种子挑选：
 *  1) 确认「你喜欢什么」——画像折算成曲目权重，再挑出多样化种子（歌手限额、跨平台同曲去重）
 *  2) 判断「什么歌算同类型」——按证据可靠度与种子逐项比较：
 *     同风格标签(平台 tag + 歌单标题弱标签 + 歌手标签传播) > 同歌手 >
 *     歌手共现 > 共听共现(含二跳) > 同专辑 / 同语言 > 歌名文本(仅弱佐证)
 */

/**
 * 推荐分两步走：
 *  1) 确认「你喜欢什么」——画像把历史 / 收藏 / 自建歌单 / 完成度反馈折算成曲目权重，
 *     再挑出一组多样化的种子曲目（按歌手设上限、跨平台同曲去重）。
 *  2) 判断「什么歌算同类型」——对每首候选，按证据可靠度与种子逐项比较：
 *     同风格标签(平台 tag + 歌单标题弱标签 + 歌手标签传播) > 同歌手 >
 *     歌手共现 > 共听共现(含二跳) > 同专辑 / 同语言 > 歌名文本(仅弱佐证)。
 *  排序之上再按 10% 比例插入探索位（榜单 / 歌单头部新资源），打破反馈闭环。
 */

/** 参与相似度比较的种子曲目上限 */
const MAX_SEEDS = 18;
/** 单个歌手最多占几个种子：避免一位歌手的歌淹没整个口味画像 */
const MAX_SEEDS_PER_ARTIST = 2;
/** 类型级负反馈：同一标签下被低比例跳过的不同曲目数达到此值才降权 */
const TAG_DISLIKE_MIN_TRACKS = 3;
/** 类型级负反馈：每命中一个被讨厌的标签扣多少分 */
const TAG_DISLIKE_PENALTY = 0.05;
/** 类型级负反馈最大扣分 */
const TAG_DISLIKE_PENALTY_CAP = 0.15;

/** 「同类型」各证据通道的权重：事实级 > 曲风标签 > 行为共现 > 语言 / 文本 */
const SIM_WEIGHTS = {
    tag: 0.34,
    artist: 0.26,
    artistCo: 0.1,
    coplay: 0.12,
    album: 0.06,
    lang: 0.06,
    text: 0.06,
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
 * 单曲的归一化字段与键缓存：打分时同一首歌会作为种子被成百上千个候选反复比较，
 * 字段归一化、mediaKey 序列化与语种正则判定只算一次
 */
/** 复用同一个空向量：余弦对空向量返回 0，避免每个缺失项都新建 Map */
const EMPTY_VECTOR: SparseVector = new Map<string, number>();

interface ItemInfo {
    key: string;
    title: string;
    artist: string;
    album: string;
    identity: string;
    lang: ReturnType<typeof languageOf>;
}

const itemInfoCache = new WeakMap<MusicItem, ItemInfo>();

function itemInfoOf(item: MusicItem): ItemInfo {
    const cached = itemInfoCache.get(item);
    if (cached) {
        return cached;
    }
    const artist = normField(item.artist);
    const album = normField(item.album);
    const title = normField(item.title);
    const info: ItemInfo = {
        key: mediaKey(item),
        title,
        artist,
        album,
        identity: `${title}|${artist}`,
        lang: languageOf(item),
    };
    itemInfoCache.set(item, info);
    return info;
}

/** 空打分拆解 */
export function zeroBreakdown(): ScoreBreakdown {
    return {
        type: 0,
        tag: 0,
        artist: 0,
        artistCo: 0,
        album: 0,
        coplay: 0,
        lang: 0,
        text: 0,
        session: 0,
        affinity: 0,
        tagPenalty: 0,
        popularity: 0,
        penalty: 0,
        diversity: 0,
    };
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
    artistCo: number;
    album: number;
    coplay: number;
    lang: number;
    text: number;
}

/** 计算单条候选的打分与主要贡献来源 */
export function scoreOne(input: {
    candidate: Candidate;
    profile: UserProfile;
    graph: CoplayGraph;
    artistGraph: ArtistGraph;
    seeds: readonly ProfileEntry[];
    vectors: ReadonlyMap<string, SparseVector>;
    tagIndex: TagIndex;
    dislikedTagCounts: ReadonlyMap<string, number>;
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
        artistGraph,
        seeds,
        vectors,
        tagIndex,
        dislikedTagCounts,
        maxArtistWeight,
        maxAlbumWeight,
    } = input;
    const item = candidate.item;
    const itemInfo = itemInfoOf(item);
    const key = itemInfo.key;
    const zero = zeroBreakdown();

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

    const vec = vectors.get(key) ?? EMPTY_VECTOR;
    const artist = itemInfo.artist;
    const album = itemInfo.album;
    const identity = itemInfo.identity;
    const lang = itemInfo.lang;

    // ---- 第二步：和「你喜欢的歌」比，判断它是不是同类型 ----
    const hits: SeedHit[] = [];
    for (const seed of seeds) {
        const seedItem = seed.item;
        const seedInfo = itemInfoOf(seedItem);
        const seedKey = seedInfo.key;
        const seedArtist = seedInfo.artist;
        const seedAlbum = seedInfo.album;
        const tag = tagSimilarity(tagIndex, item, seedItem);
        const sameArtist =
            artist && seedArtist && artist === seedArtist ? 1 : 0;
        const sameAlbum =
            album &&
            seedAlbum &&
            album === seedAlbum &&
            identity !== seedInfo.identity
                ? 1
                : 0;
        const artistCo =
            artist && seedArtist
                ? artistGraph.similarity(artist, seedArtist)
                : 0;
        const coplay = Math.max(
            graph.similarity(key, seedKey),
            graph.secondHop(key, seedKey),
        );
        const seedLang = seedInfo.lang;
        const sameLang =
            lang !== 'unknown' && seedLang !== 'unknown' && lang === seedLang
                ? 1
                : 0;
        const text = cosine(vec, vectors.get(seedKey) ?? EMPTY_VECTOR);
        const sim =
            SIM_WEIGHTS.tag * tag +
            SIM_WEIGHTS.artist * sameArtist +
            SIM_WEIGHTS.artistCo * artistCo +
            SIM_WEIGHTS.coplay * coplay +
            SIM_WEIGHTS.album * sameAlbum +
            SIM_WEIGHTS.lang * sameLang +
            SIM_WEIGHTS.text * text;
        if (sim > 0.02) {
            hits.push({
                seed,
                sim,
                tag,
                artist: sameArtist,
                artistCo,
                album: sameAlbum,
                coplay,
                lang: sameLang,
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
        artistCo: weightedAvg(hit => hit.artistCo),
        album: weightedAvg(hit => hit.album),
        coplay: weightedAvg(hit => hit.coplay),
        lang: weightedAvg(hit => hit.lang),
        text: weightedAvg(hit => hit.text),
    };
    const typeAnchor = top[0]?.seed.item.title;

    // 3) 会话序列：最近听过的 8 首，共现与内容各半，越近权重越高（短期口味）
    // 直接用缓存好的归一化字段算，避免逐候选 × 逐最近曲反复做正则归一
    let session = 0;
    const recent = profile.recent.slice(0, 8);
    for (let i = 0; i < recent.length; i++) {
        const r = recent[i];
        if (!r) {
            continue;
        }
        const rInfo = itemInfoOf(r);
        const recency = 1 / (1 + i * 0.25);
        const co = graph.similarity(key, rInfo.key);
        let bonus = 0;
        if (artist && artist === rInfo.artist) {
            bonus += 0.35;
        }
        if (album && album === rInfo.album && itemInfo.title !== rInfo.title) {
            bonus += 0.12;
        }
        if (item.platform === r.platform) {
            bonus += 0.04;
        }
        const content = Math.min(
            1,
            cosine(vec, vectors.get(rInfo.key) ?? EMPTY_VECTOR) * 0.72 +
                bonus,
        );
        session = Math.max(session, (0.55 * co + 0.45 * content) * recency);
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

    // 7) 类型级负反馈：同一曲风下已有多首（≥3）被你低比例跳过，才小幅降权
    let tagPenalty = 0;
    if (dislikedTagCounts.size > 0) {
        for (const tag of tagIndex.tagWeightsOf(item).keys()) {
            if ((dislikedTagCounts.get(tag) ?? 0) >= TAG_DISLIKE_MIN_TRACKS) {
                tagPenalty += TAG_DISLIKE_PENALTY;
            }
        }
        tagPenalty = Math.min(TAG_DISLIKE_PENALTY_CAP, tagPenalty);
    }

    const base =
        SCORE_WEIGHTS.type * typeMatch +
        SCORE_WEIGHTS.session * session +
        SCORE_WEIGHTS.affinity * affinity +
        popularity -
        penalty -
        tagPenalty;

    // 主贡献来源 → 推荐理由；所有通道都没贡献（纯靠热度补位）时标 hot
    const similarContribution =
        SCORE_WEIGHTS.type *
        (SIM_WEIGHTS.tag * channels.tag +
            SIM_WEIGHTS.lang * channels.lang +
            SIM_WEIGHTS.artistCo * channels.artistCo +
            SIM_WEIGHTS.text * channels.text);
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
            artistCo: channels.artistCo,
            album: channels.album,
            coplay: channels.coplay,
            lang: channels.lang,
            text: channels.text,
            session,
            affinity,
            tagPenalty,
            popularity,
            penalty,
        },
        reason,
        anchor,
    };
}
