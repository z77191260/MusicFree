import { getObject, getOrCreateMMKV, setObject } from '@/infra/storage';

import { cleanItemTags, expandTag, tagWeightFactor } from './features';
import { normField } from './text';

import type { Candidate, CandidateSource } from './types';
import type { MusicItem } from '@/types';

/**
 * 持久「歌曲→标签」字典：把候选池里带平台分类标签 / 曲目自带标签的歌按跨平台同曲身份记下来，
 * 跨刷新、跨平台复用。给历史 / 收藏 / 榜单 / 本地歌单这些当前没有直接标签的种子与候选兜底，
 * 避免每次都退回到「歌单标题猜」或「同歌手传播」。
 *
 * 只记「强标签」（来源分类 tag、曲目自带 tags）；歌单标题猜的弱标签与歌手传播不落盘，防噪声放大。
 */

/** 与推荐缓存同一 MMKV 实例（独立 key，互不影响） */
const STORE_ID = 'recommend';
const TAGS_KEY = 'tagStore.v1';
/** 字典容量上限：超出按最近学习时间淘汰最旧条目 */
const MAX_TAG_ENTRIES = 3000;
/** 每首歌最多保留几个标签：避免长尾噪声无限堆积 */
const MAX_TAGS_PER_ITEM = 6;
/** 来源分类标签基准权重（与 similarity 的 STRONG_TAG_WEIGHT 一致） */
const SOURCE_TAG_BASE = 1.0;
/** 曲目自带标签基准权重（与 similarity 的 ITEM_TAG_WEIGHT 一致） */
const ITEM_TAG_BASE = 0.9;
/** 从历史字典读回时的权重折算：历史证据略低于当前来源直证，高于歌单标题 */
const STORED_TAG_SCALE = 0.85;

interface StoredTagEntry {
    tags: Record<string, number>;
    at: number;
}

type StoredTagMap = Record<string, StoredTagEntry>;

let entries: Map<string, StoredTagEntry> | null = null;

/** 跨平台同曲识别键：与 similarity / scoring 的 songIdentity 一致（歌名 + 歌手） */
function identityOf(item: MusicItem): string {
    return `${normField(item.title)}|${normField(item.artist)}`;
}

function sanitizeEntry(value: unknown): StoredTagEntry | null {
    if (!value || typeof value !== 'object') {
        return null;
    }
    const raw = value as { tags?: unknown; at?: unknown };
    if (!raw.tags || typeof raw.tags !== 'object') {
        return null;
    }
    const tags: Record<string, number> = {};
    for (const [tag, weight] of Object.entries(
        raw.tags as Record<string, unknown>,
    )) {
        if (typeof weight !== 'number' || !Number.isFinite(weight)) {
            continue;
        }
        if (weight <= 0) {
            continue;
        }
        tags[tag] = Math.min(1, weight);
    }
    if (Object.keys(tags).length === 0) {
        return null;
    }
    const at =
        typeof raw.at === 'number' && Number.isFinite(raw.at) ? raw.at : 0;
    return { tags, at };
}

function load(): Map<string, StoredTagEntry> {
    if (entries) {
        return entries;
    }
    const map = new Map<string, StoredTagEntry>();
    try {
        const raw = getObject<unknown>(getOrCreateMMKV(STORE_ID), TAGS_KEY);
        if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
            for (const [key, value] of Object.entries(
                raw as Record<string, unknown>,
            )) {
                const entry = sanitizeEntry(value);
                if (entry) {
                    map.set(key, entry);
                }
            }
        }
    } catch {
        // 读盘失败按空字典处理，不影响推荐
    }
    entries = map;
    return map;
}

function persist(): void {
    const map = load();
    try {
        const data: StoredTagMap = {};
        for (const [key, entry] of map) {
            data[key] = entry;
        }
        setObject(getOrCreateMMKV(STORE_ID), TAGS_KEY, data);
    } catch {
        // 落盘失败只影响跨会话复用，不影响本次推荐
    }
}

/** 把一组原始标签按维度折算后合并进目标表（noise 丢弃） */
function mergeWeighted(
    target: Map<string, number>,
    rawTags: readonly string[],
    baseWeight: number,
): void {
    for (const raw of rawTags) {
        for (const tag of expandTag(raw)) {
            const factor = tagWeightFactor(tag);
            if (factor <= 0) {
                continue;
            }
            const weight = baseWeight * factor;
            const prev = target.get(tag) ?? 0;
            if (weight > prev) {
                target.set(tag, weight);
            }
        }
    }
}

/**
 * 从一次候选池抓取里学习强标签并落盘
 * 返回本次写入字典的曲目数（0 表示候选池里没有带强标签的歌）
 */
export function learnTagsFromPool(
    candidates: readonly Candidate[],
    sources: readonly CandidateSource[],
): number {
    if (candidates.length === 0) {
        return 0;
    }
    const tagsBySource = new Map<string, Map<string, number>>();
    for (const source of sources) {
        const tags = new Map<string, number>();
        mergeWeighted(tags, source.tags ?? [], SOURCE_TAG_BASE);
        if (tags.size > 0) {
            tagsBySource.set(source.id, tags);
        }
    }
    const map = load();
    const now = Date.now();
    let touched = 0;
    for (const candidate of candidates) {
        const merged = new Map<string, number>();
        const ids =
            candidate.sourceIds ??
            (candidate.sourceId ? [candidate.sourceId] : []);
        for (const id of ids) {
            const tags = tagsBySource.get(id);
            if (!tags) {
                continue;
            }
            for (const [tag, weight] of tags) {
                const prev = merged.get(tag) ?? 0;
                if (weight > prev) {
                    merged.set(tag, weight);
                }
            }
        }
        mergeWeighted(
            merged,
            cleanItemTags(candidate.item.tags),
            ITEM_TAG_BASE,
        );
        if (merged.size === 0) {
            continue;
        }
        const key = identityOf(candidate.item);
        if (!key || key === '|') {
            continue;
        }
        const prevEntry = map.get(key);
        const combined: Record<string, number> = { ...(prevEntry?.tags ?? {}) };
        for (const [tag, weight] of merged) {
            const rounded = Math.round(weight * 100) / 100;
            combined[tag] = Math.max(combined[tag] ?? 0, rounded);
        }
        const kept = Object.entries(combined)
            .sort((a, b) => b[1] - a[1])
            .slice(0, MAX_TAGS_PER_ITEM);
        const nextTags: Record<string, number> = {};
        for (const [tag, weight] of kept) {
            nextTags[tag] = weight;
        }
        map.set(key, { tags: nextTags, at: now });
        touched += 1;
    }
    if (touched > 0) {
        // 容量淘汰：最久没再被观察到的条目先出局
        while (map.size > MAX_TAG_ENTRIES) {
            let oldestKey: string | null = null;
            let oldestAt = Infinity;
            for (const [key, entry] of map) {
                if (entry.at < oldestAt) {
                    oldestAt = entry.at;
                    oldestKey = key;
                }
            }
            if (!oldestKey) {
                break;
            }
            map.delete(oldestKey);
        }
        persist();
    }
    return touched;
}

/**
 * 查历史字典：命中返回折算后的标签权重映射，未命中返回 undefined
 * 每次返回新 Map（调用方只读合并，且 tagWeightsOf 会按曲目缓存结果）
 */
export function getStoredTags(
    item: MusicItem,
): ReadonlyMap<string, number> | undefined {
    const entry = load().get(identityOf(item));
    if (!entry) {
        return undefined;
    }
    const out = new Map<string, number>();
    for (const [tag, weight] of Object.entries(entry.tags)) {
        out.set(tag, weight * STORED_TAG_SCALE);
    }
    return out;
}

/** 清空字典（用户主动清理推荐数据 / 隐私重置时调用） */
export function clearTagStore(): void {
    entries = new Map();
    persist();
}

/** 当前字典里的歌曲数（诊断用） */
export function getTagStoreSize(): number {
    return load().size;
}

/** 仅供单测：丢弃内存缓存，下次访问重新从存储读取 */
export function resetTagStoreCacheForTest(): void {
    entries = null;
}
