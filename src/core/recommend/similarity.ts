import { mediaKey } from '@/utils/media';

import {
    cleanItemTags,
    expandTag,
    tagDimensionOf,
    tagWeightFactor,
    titleTagsOf,
    versionOf,
} from './features';
import { normField } from './text';

import type {
    Candidate,
    CandidateSource,
    StoredTagLookup,
} from './types';
import type { MusicItem } from '@/types';

/**
 * 类型索引：回答「什么歌才算同一类」的底层证据
 *
 * 标签体系（按可信度加权，权重再乘标签维度系数）：
 *  - 曲目自带标签（插件提供的 track-level tags）→ 权重 0.9
 *  - 平台推荐歌单的分类 tag 名（如「华语流行」「摇滚」）→ 权重 1.0
 *  - 历史「歌曲→标签」字典（跨刷新 / 跨平台同曲复用平台分类标签）→ 权重由注入方折算
 *  - 歌单标题里清洗出的风格词（如「治愈系」）→ 权重 0.5
 *  - 同歌手其他曲目的标签（歌手级标签传播）→ 权重 0.35
 *  - Live / DJ / 伴奏等版本标签 → 权重 0.5
 * 维度系数：曲风 / 语种 1.0、情绪 0.6、场景 0.4、未归类 0.5、泛词 / 营销词 0（丢弃）
 * 语境：曲目出现过的来源歌单 / 榜单 id（同来源 = 场景相近）
 */
export interface TagIndex {
    /** 曲目标签 → 权重 */
    tagWeightsOf(item: MusicItem): ReadonlyMap<string, number>;
    /** 曲目出现过的来源歌单 / 榜单 id */
    contextIdsOf(item: MusicItem): ReadonlySet<string>;
    /** 索引里有多少首歌带上了标签或语境 */
    readonly size: number;
}

/** 平台 tag 名权重 */
const STRONG_TAG_WEIGHT = 1.0;
/** 曲目自带标签（插件可选的 track-level tags）权重：低于平台分类 tag，高于歌单标题 */
const ITEM_TAG_WEIGHT = 0.9;
/** 歌单标题清洗出的弱标签权重 */
const TITLE_TAG_WEIGHT = 0.5;
/** 同歌手其他曲目传播过来的标签权重（打折） */
const ARTIST_TAG_WEIGHT = 0.35;
/** 版本标签权重（live / remix / dj / instrumental…） */
const VERSION_TAG_WEIGHT = 0.5;

/** 跨平台同曲的识别键：歌名 + 歌手（用于把别的平台候选身上的标签借给收藏 / 历史里的同一首歌） */
function songIdentity(item: MusicItem): string {
    return `${normField(item.title)}|${normField(item.artist)}`;
}

interface Bucket {
    tags: Map<string, number>;
    contexts: Set<string>;
}

/** 往标签表里合并标签：同一标签取较大权重 */
function mergeTag(
    target: Map<string, number>,
    tag: string,
    weight: number,
): void {
    const prev = target.get(tag) ?? 0;
    if (weight > prev) {
        target.set(tag, weight);
    }
}

/** 按维度折算权重后合并一组原始标签；noise 直接丢弃，allowUnknown=false 时连未归类词也不要 */
function mergeRawTags(
    target: Map<string, number>,
    raw: string,
    baseWeight: number,
    allowUnknown = true,
): void {
    for (const tag of expandTag(raw)) {
        const dimension = tagDimensionOf(tag);
        if (dimension === 'noise') {
            continue;
        }
        if (!allowUnknown && dimension === 'other') {
            continue;
        }
        mergeTag(target, tag, baseWeight * tagWeightFactor(tag));
    }
}

/**
 * 从候选池构建类型索引
 *
 * lookupStoredTags 由推荐单例注入的「歌曲→标签」历史字典；
 * 不传时算法纯靠当前候选池与来源，结果与历史行为一致
 */
export function buildTagIndex(
    candidates: readonly Candidate[],
    sources: readonly CandidateSource[] = [],
    lookupStoredTags?: StoredTagLookup,
): TagIndex {
    // 来源 → 标签权重表
    const tagsBySource = new Map<string, Map<string, number>>();
    for (const source of sources) {
        const tags = new Map<string, number>();
        for (const raw of source.tags ?? []) {
            mergeRawTags(tags, raw, STRONG_TAG_WEIGHT);
        }
        // 歌单 / 榜单标题里只信曲风、语种这类明确维度，其余碎片（歌手名 / 年份 / 营销词）不猜
        for (const raw of titleTagsOf(source.title)) {
            mergeRawTags(tags, raw, TITLE_TAG_WEIGHT, false);
        }
        tagsBySource.set(source.id, tags);
    }

    const byKey = new Map<string, Bucket>();
    const byIdentity = new Map<string, Bucket>();
    const byArtist = new Map<string, Map<string, number>>();
    const ensure = (map: Map<string, Bucket>, key: string): Bucket => {
        let bucket = map.get(key);
        if (!bucket) {
            bucket = { tags: new Map(), contexts: new Set() };
            map.set(key, bucket);
        }
        return bucket;
    };

    for (const candidate of candidates) {
        const ids =
            candidate.sourceIds ??
            (candidate.sourceId ? [candidate.sourceId] : []);
        if (ids.length === 0) {
            continue;
        }
        const keyBucket = ensure(byKey, mediaKey(candidate.item));
        const idnBucket = ensure(byIdentity, songIdentity(candidate.item));
        for (const id of ids) {
            keyBucket.contexts.add(id);
            idnBucket.contexts.add(id);
            const sourceTags = tagsBySource.get(id);
            if (!sourceTags) {
                continue;
            }
            for (const [tag, weight] of sourceTags) {
                mergeTag(keyBucket.tags, tag, weight);
                mergeTag(idnBucket.tags, tag, weight);
            }
        }
        // 歌手级标签聚合：给没有直接标签的同歌手种子 / 候选兜底
        const artist = normField(candidate.item.artist);
        if (artist && keyBucket.tags.size > 0) {
            let artistTags = byArtist.get(artist);
            if (!artistTags) {
                artistTags = new Map<string, number>();
                byArtist.set(artist, artistTags);
            }
            for (const [tag, weight] of keyBucket.tags) {
                mergeTag(artistTags, tag, weight);
            }
        }
    }

    const emptyTags: ReadonlyMap<string, number> = new Map();
    const emptyContexts: ReadonlySet<string> = new Set();
    const tagCache = new Map<string, ReadonlyMap<string, number>>();
    const ctxCache = new Map<string, ReadonlySet<string>>();
    // 候选 × 种子会反复查同一批对象：再按对象身份兜一层，省掉每次 mediaKey 的序列化
    const tagByItem = new WeakMap<MusicItem, ReadonlyMap<string, number>>();
    const ctxByItem = new WeakMap<MusicItem, ReadonlySet<string>>();

    const tagWeightsOf = (item: MusicItem): ReadonlyMap<string, number> => {
        const byObject = tagByItem.get(item);
        if (byObject) {
            return byObject;
        }
        const key = mediaKey(item);
        const cached = tagCache.get(key);
        if (cached) {
            tagByItem.set(item, cached);
            return cached;
        }
        const out = new Map<string, number>();
        // 1) 曲目自带标签（插件 track-level tags）：显式内容特征，直接信
        for (const raw of cleanItemTags(item.tags)) {
            mergeRawTags(out, raw, ITEM_TAG_WEIGHT);
        }
        // 2) 当前候选池的来源标签 / 跨平台同曲标签
        const direct = byKey.get(key);
        const idn = byIdentity.get(songIdentity(item));
        const source = direct && direct.tags.size > 0 ? direct : idn;
        if (source && source.tags.size > 0) {
            for (const [tag, weight] of source.tags) {
                mergeTag(out, tag, weight);
            }
        }
        // 3) 历史「歌曲→标签」字典兜底：当前池里缺直接标签时，补历来从平台分类学到的标签
        if (out.size === 0 && lookupStoredTags) {
            const stored = lookupStoredTags(item);
            if (stored) {
                for (const [tag, weight] of stored) {
                    mergeTag(out, tag, weight);
                }
            }
        }
        // 4) 歌手级标签传播：仍没有标签时，借同歌手其他曲目的标签
        if (out.size === 0) {
            const artist = normField(item.artist);
            const artistTags = artist ? byArtist.get(artist) : undefined;
            if (artistTags) {
                for (const [tag, weight] of artistTags) {
                    mergeTag(out, tag, Math.min(1, weight * ARTIST_TAG_WEIGHT));
                }
            }
        }
        const version = versionOf(item);
        if (version !== 'main') {
            mergeTag(out, `version:${version}`, VERSION_TAG_WEIGHT);
        }
        const result: ReadonlyMap<string, number> =
            out.size > 0 ? out : emptyTags;
        tagCache.set(key, result);
        tagByItem.set(item, result);
        return result;
    };

    const contextIdsOf = (item: MusicItem): ReadonlySet<string> => {
        const byObject = ctxByItem.get(item);
        if (byObject) {
            return byObject;
        }
        const key = mediaKey(item);
        const cached = ctxCache.get(key);
        if (cached) {
            ctxByItem.set(item, cached);
            return cached;
        }
        const direct = byKey.get(key);
        const idn = byIdentity.get(songIdentity(item));
        const bucket =
            direct && direct.contexts.size > 0
                ? direct
                : idn && idn.contexts.size > 0
                ? idn
                : direct;
        const result: ReadonlySet<string> = bucket
            ? bucket.contexts
            : emptyContexts;
        ctxCache.set(key, result);
        ctxByItem.set(item, result);
        return result;
    };

    return {
        get size() {
            return byKey.size;
        },
        tagWeightsOf,
        contextIdsOf,
    };
}

/** 标签表权重平方和（按表对象缓存：同一首歌的标签表在索引里是复用对象） */
const tagNormCache = new WeakMap<ReadonlyMap<string, number>, number>();

function tagNormSquared(map: ReadonlyMap<string, number>): number {
    const cached = tagNormCache.get(map);
    if (cached !== undefined) {
        return cached;
    }
    let sum = 0;
    for (const weight of map.values()) {
        sum += weight * weight;
    }
    tagNormCache.set(map, sum);
    return sum;
}

/** 加权标签余弦相似度 */
function weightedTagCosine(
    a: ReadonlyMap<string, number>,
    b: ReadonlyMap<string, number>,
): number {
    if (a.size === 0 || b.size === 0) {
        return 0;
    }
    let dot = 0;
    for (const [tag, weight] of a) {
        const other = b.get(tag);
        if (other !== undefined) {
            dot += weight * other;
        }
    }
    if (dot === 0) {
        return 0;
    }
    return dot / Math.sqrt(tagNormSquared(a) * tagNormSquared(b));
}

/** 两个集合的余弦相似度（共享数 / sqrt(|A|·|B|)） */
function setCosine(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
    if (a.size === 0 || b.size === 0) {
        return 0;
    }
    const [small, large] = a.size <= b.size ? [a, b] : [b, a];
    let shared = 0;
    for (const value of small) {
        if (large.has(value)) {
            shared++;
        }
    }
    if (shared === 0) {
        return 0;
    }
    return shared / Math.sqrt(a.size * b.size);
}

/** 同风格标签权重：同一 tag 是平台给的曲风分类，比同歌单语境更可靠 */
const TAG_WEIGHT = 0.78;
/** 同歌单 / 同榜单语境权重：同一来源里出现说明场景相近，但一个歌单可能拼盘 */
const CONTEXT_WEIGHT = 0.22;

/**
 * 两首歌的「同类型」相似度 [0,1]
 *
 * 只衡量曲风 / 语境层面（加权标签余弦 + 来源歌单共现），不含同歌手 / 同专辑 / 文本，
 * 那些由引擎按更高的证据等级单独加权。
 */
export function tagSimilarity(
    index: TagIndex,
    a: MusicItem,
    b: MusicItem,
): number {
    const tagCos = weightedTagCosine(
        index.tagWeightsOf(a),
        index.tagWeightsOf(b),
    );
    const ctxCos = setCosine(index.contextIdsOf(a), index.contextIdsOf(b));
    return Math.min(1, TAG_WEIGHT * tagCos + CONTEXT_WEIGHT * ctxCos);
}
