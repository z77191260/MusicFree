import { mediaKey } from '@/utils/media';

import { normField } from './text';

import type { Candidate, CandidateSource } from './types';
import type { MusicItem } from '@/types';

/**
 * 类型索引：回答「什么歌才算同一类」的最低层证据
 *
 * 本机没有曲风 / 音频指纹元数据，平台推荐歌单的 tag 名称就是唯一现成的曲风标签
 * （如「华语流行」「摇滚」「民谣」「电子」）。同一 tag 下的歌 = 同风格；
 * 同一歌单 / 榜单来源 = 同语境。两者都只是代理信号，权威度低于「同歌手 / 同专辑」。
 */
export interface TagIndex {
    /** 曲目所属的风格标签（已归一化，去重） */
    tagsOf(item: MusicItem): readonly string[];
    /** 曲目出现过的来源歌单 / 榜单 id */
    contextsOf(item: MusicItem): readonly string[];
    /** 索引里有多少首歌带上了标签或语境 */
    readonly size: number;
}

interface Bucket {
    tags: Set<string>;
    contexts: Set<string>;
}

/** 跨平台同曲的识别键：歌名 + 歌手（用于把别的平台候选身上的标签借给收藏 / 历史里的同一首歌） */
function songIdentity(item: MusicItem): string {
    return `${normField(item.title)}|${normField(item.artist)}`;
}

/**
 * 从候选池构建类型索引
 *
 * 标签来源：CandidateSource.tags（推荐歌单的分类 tag 名）
 * 语境来源：候选的 sourceIds（同一歌单 / 榜单）
 * 同一首歌在不同平台出现时，标签按 songIdentity 合并兜底
 */
export function buildTagIndex(
    candidates: readonly Candidate[],
    sources: readonly CandidateSource[] = [],
): TagIndex {
    const tagsBySource = new Map<string, string[]>();
    for (const source of sources) {
        const tags = (source.tags ?? [])
            .map(tag => normField(tag))
            .filter(Boolean);
        tagsBySource.set(source.id, [...new Set(tags)]);
    }

    const byKey = new Map<string, Bucket>();
    const byIdentity = new Map<string, Bucket>();
    const ensure = (map: Map<string, Bucket>, key: string): Bucket => {
        let bucket = map.get(key);
        if (!bucket) {
            bucket = { tags: new Set(), contexts: new Set() };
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
            for (const tag of tagsBySource.get(id) ?? []) {
                keyBucket.tags.add(tag);
                idnBucket.tags.add(tag);
            }
        }
    }

    const empty: readonly string[] = [];
    const tagsCache = new Map<string, readonly string[]>();
    const ctxCache = new Map<string, readonly string[]>();

    const resolve = (
        item: MusicItem,
        cache: Map<string, readonly string[]>,
        pick: (bucket: Bucket) => Set<string>,
    ): readonly string[] => {
        const key = mediaKey(item);
        const cached = cache.get(key);
        if (cached) {
            return cached;
        }
        const direct = byKey.get(key);
        const fallback = byIdentity.get(songIdentity(item));
        const bucket = direct && pick(direct).size > 0 ? direct : fallback;
        const list = bucket ? [...pick(bucket)] : empty;
        cache.set(key, list);
        return list;
    };

    return {
        get size() {
            return byKey.size;
        },
        tagsOf: item => resolve(item, tagsCache, b => b.tags),
        contextsOf: item => resolve(item, ctxCache, b => b.contexts),
    };
}

/** 两个集合的余弦相似度（共享数 / sqrt(|A|·|B|)） */
function setCosine(a: readonly string[], b: readonly string[]): number {
    if (a.length === 0 || b.length === 0) {
        return 0;
    }
    const setB = new Set(b);
    let shared = 0;
    for (const value of a) {
        if (setB.has(value)) {
            shared++;
        }
    }
    if (shared === 0) {
        return 0;
    }
    return shared / Math.sqrt(a.length * b.length);
}

/** 同风格标签权重：同一 tag 是平台给的曲风分类，比同歌单语境更可靠 */
const TAG_WEIGHT = 0.78;
/** 同歌单 / 同榜单语境权重：同一来源里出现说明场景相近，但一个歌单可能拼盘 */
const CONTEXT_WEIGHT = 0.22;

/**
 * 两首歌的「同类型」相似度 [0,1]
 *
 * 只衡量曲风 / 语境层面（tag 共现 + 来源歌单共现），不含同歌手 / 同专辑 / 文本，
 * 那些由引擎按更高的证据等级单独加权。
 */
export function tagSimilarity(
    index: TagIndex,
    a: MusicItem,
    b: MusicItem,
): number {
    const tagCos = setCosine(index.tagsOf(a), index.tagsOf(b));
    const ctxCos = setCosine(index.contextsOf(a), index.contextsOf(b));
    return Math.min(1, TAG_WEIGHT * tagCos + CONTEXT_WEIGHT * ctxCos);
}
