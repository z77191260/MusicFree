import { mediaKey } from '@/utils/media';

import { dislikeIdOf } from './dislike';
import { versionFamily, versionOf } from './features';
import { zeroBreakdown } from './scoring';
import { normField } from './text';

import type { Candidate, Recommendation, UserProfile } from './types';

/** 同一歌手在结果中最多出现几首 */
export const MAX_PER_ARTIST = 2;
/** 探索位默认比例：每 10 首插 1 首新资源 */
const DEFAULT_EXPLORE_RATE = 0.1;
/** 探索池门槛：榜单 / 推荐歌单前 N 名 */
const EXPLORE_TOP_RANK = 10;

/** 探索候选 → 推荐结果（不走类型打分，理由固定为「发现新歌」） */
function toExploreRecommendation(candidate: Candidate): Recommendation {
    const popularity =
        0.05 * (Math.log1p(candidate.occurrences) / Math.log1p(6)) +
        (candidate.rank !== undefined && candidate.rank < 10 ? 0.02 : 0);
    return {
        item: candidate.item,
        score: Math.round(popularity * 1000) / 1000,
        reason: 'explore',
        breakdown: { ...zeroBreakdown(), popularity },
    };
}

export interface ExploreOptions {
    /** 探索比例：默认 0.1（每 10 首 1 首），保底可降到 0.05 */
    rate?: number;
    /** 近 7 天已探索过的曲目 key，避免重复轰炸同一首热歌 */
    excludeKeys?: ReadonlySet<string>;
}

/** 计算探索位下标：每 step 首放 1 个，固定在每段第 4 个位置（0 起第 3 位） */
function exploreSlots(length: number, rate: number): number[] {
    const step = rate >= DEFAULT_EXPLORE_RATE - 0.01 ? 10 : 20;
    const count = Math.floor(length / step);
    const slots: number[] = [];
    for (let i = 0; i < count; i++) {
        const pos = i * step + 3;
        if (pos < length) {
            slots.push(pos);
        }
    }
    return slots;
}

/**
 * 在已选结果里插入探索位（榜单 / 推荐歌单前 10 名的新资源）
 * 过滤：已听过、已跳过、已讨厌、上一批探索过、同歌手已满、同版本族已存在
 */
export function insertExplores(input: {
    picked: Recommendation[];
    candidates: readonly Candidate[];
    profile: UserProfile;
    options: ExploreOptions;
    limit: number;
}): Recommendation[] {
    const { picked, candidates, profile, options, limit } = input;
    const rate = options.rate ?? DEFAULT_EXPLORE_RATE;
    const slots = exploreSlots(Math.min(picked.length, limit), rate);
    if (slots.length === 0) {
        return picked;
    }
    const excludeKeys = options.excludeKeys ?? new Set<string>();
    const usedKeys = new Set(picked.map(rec => mediaKey(rec.item)));
    const usedFamilies = new Set(
        picked.map(rec => versionFamily(rec.item)).filter(Boolean),
    );
    const pickedIndex = new Map<string, number>();
    picked.forEach((rec, idx) => pickedIndex.set(mediaKey(rec.item), idx));
    const artistCounts = new Map<string, number>();
    for (const rec of picked) {
        const artist = normField(rec.item.artist);
        if (artist) {
            artistCounts.set(artist, (artistCounts.get(artist) ?? 0) + 1);
        }
    }

    const sortedPool = candidates
        .filter(candidate => {
            if (
                candidate.origin !== 'topList' &&
                candidate.origin !== 'recommend'
            ) {
                return false;
            }
            if (
                candidate.rank === undefined ||
                candidate.rank >= EXPLORE_TOP_RANK
            ) {
                return false;
            }
            const key = mediaKey(candidate.item);
            if (excludeKeys.has(key) || profile.heardKeys.has(key)) {
                return false;
            }
            if (
                (profile.skipCounts.get(key) ?? 0) > 0 ||
                profile.dislikedKeys.has(key) ||
                profile.dislikedIds?.has(key) ||
                profile.dislikedIds?.has(dislikeIdOf(candidate.item))
            ) {
                return false;
            }
            const version = versionOf(candidate.item);
            if (
                version === 'instrumental' ||
                version === 'cover' ||
                version === 'dj'
            ) {
                return false;
            }
            // 已在结果里的热榜歌允许「原位换到探索位」；否则再做去重与配额检查
            if (pickedIndex.has(key)) {
                return true;
            }
            const family = versionFamily(candidate.item);
            if (family && usedFamilies.has(family)) {
                return false;
            }
            const artist = normField(candidate.item.artist);
            if (artist && (artistCounts.get(artist) ?? 0) >= MAX_PER_ARTIST) {
                return false;
            }
            return true;
        })
        .sort(
            (a, b) =>
                b.occurrences - a.occurrences ||
                (a.rank ?? 99) - (b.rank ?? 99),
        );

    // 按子平台 / 分组交错：探索位轮流给不同平台，避免榜单多的平台独占
    const buckets = new Map<string, Candidate[]>();
    for (const candidate of sortedPool) {
        const key = candidate.group ?? candidate.item.platform ?? '';
        let list = buckets.get(key);
        if (!list) {
            list = [];
            buckets.set(key, list);
        }
        list.push(candidate);
    }
    const groups = [...buckets.values()];
    const explorePool: Candidate[] = [];
    const longest = groups.reduce(
        (most, list) => Math.max(most, list.length),
        0,
    );
    for (let round = 0; round < longest; round += 1) {
        for (const list of groups) {
            const candidate = list[round];
            if (candidate) {
                explorePool.push(candidate);
            }
        }
    }

    if (explorePool.length === 0) {
        return picked;
    }

    const result = [...picked];
    let cursor = 0;
    for (const pos of slots) {
        if (result[pos]?.reason === 'explore') {
            continue;
        }
        let chosen: Candidate | undefined;
        let moveFrom = -1;
        while (cursor < explorePool.length) {
            const candidate = explorePool[cursor++];
            if (!candidate) {
                continue;
            }
            const key = mediaKey(candidate.item);
            const existing = pickedIndex.get(key);
            if (existing !== undefined) {
                // 已在结果里：直接换到探索位，不丢歌也不重复
                if (existing === pos) {
                    continue;
                }
                chosen = candidate;
                moveFrom = existing;
                break;
            }
            if (usedKeys.has(key)) {
                continue;
            }
            const family = versionFamily(candidate.item);
            if (family && usedFamilies.has(family)) {
                continue;
            }
            const artist = normField(candidate.item.artist);
            if (artist && (artistCounts.get(artist) ?? 0) >= MAX_PER_ARTIST) {
                continue;
            }
            chosen = candidate;
            break;
        }
        if (!chosen) {
            break;
        }
        if (moveFrom >= 0) {
            // 换位：把原本在别处的热榜歌标成「发现新歌」放到探索位，原探索位的歌移过去
            const chosenKey = mediaKey(chosen.item);
            const displaced = result[pos];
            result[pos] = toExploreRecommendation(chosen);
            pickedIndex.set(chosenKey, pos);
            if (displaced) {
                result[moveFrom] = displaced;
                pickedIndex.set(mediaKey(displaced.item), moveFrom);
            }
            continue;
        }
        const replaced = result[pos];
        // 被替换掉的原结果要从计数里移除，保持歌手配额准确
        if (replaced) {
            const replacedKey = mediaKey(replaced.item);
            pickedIndex.delete(replacedKey);
            const replacedArtist = normField(replaced.item.artist);
            if (replacedArtist) {
                artistCounts.set(
                    replacedArtist,
                    Math.max(0, (artistCounts.get(replacedArtist) ?? 1) - 1),
                );
            }
            const replacedFamily = versionFamily(replaced.item);
            if (replacedFamily) {
                usedFamilies.delete(replacedFamily);
            }
            usedKeys.delete(replacedKey);
        }
        const chosenKey = mediaKey(chosen.item);
        result[pos] = toExploreRecommendation(chosen);
        pickedIndex.set(chosenKey, pos);
        usedKeys.add(chosenKey);
        const family = versionFamily(chosen.item);
        if (family) {
            usedFamilies.add(family);
        }
        const artist = normField(chosen.item.artist);
        if (artist) {
            artistCounts.set(artist, (artistCounts.get(artist) ?? 0) + 1);
        }
    }
    return result;
}
