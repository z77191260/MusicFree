import { normField } from './text';

import type { Candidate, CandidateOrigin } from './types';
import type { MusicItem } from '@/types';

/** 来源优先级：用户自己的条目（收藏 > 历史 > 本地）优先保留，其次推荐歌单，最后榜单 */
const ORIGIN_PRIORITY: Record<CandidateOrigin, number> = {
    favorite: 5,
    history: 4,
    local: 3,
    playlist: 2,
    recommend: 1,
    topList: 0,
};

/** 跨平台同曲身份缓存：候选池对象跨分片复用，归一化正则不必每片重算 */
const identityCache = new WeakMap<MusicItem, string>();

/** 跨平台同曲识别键：歌名 + 歌手（归一化后）；缺项返回空串表示不参与去重 */
function identityOf(candidate: Candidate): string {
    const item = candidate.item;
    const cached = identityCache.get(item);
    if (cached !== undefined) {
        return cached;
    }
    const title = normField(item.title);
    const artist = normField(item.artist);
    const identity = title && artist ? `${title}|${artist}` : '';
    identityCache.set(item, identity);
    return identity;
}

function isBetter(a: Candidate, b: Candidate): boolean {
    const pa = ORIGIN_PRIORITY[a.origin] ?? 0;
    const pb = ORIGIN_PRIORITY[b.origin] ?? 0;
    if (pa !== pb) {
        return pa > pb;
    }
    if (a.occurrences !== b.occurrences) {
        return a.occurrences > b.occurrences;
    }
    const ra = a.rank ?? 99;
    const rb = b.rank ?? 99;
    return ra < rb;
}

/**
 * 跨平台同曲去重：多个平台（或聚合插件的多个子平台）都有同一首歌时只保留一条，
 * 其余副本的来源与热度并入保留项，推荐结果里不会出现同一首歌的多个平台版本
 */
export function dedupeAcrossPlatforms(
    candidates: readonly Candidate[],
): Candidate[] {
    const byIdentity = new Map<string, Candidate>();
    const out: Candidate[] = [];
    for (const candidate of candidates) {
        const identity = identityOf(candidate);
        if (!identity) {
            out.push(candidate);
            continue;
        }
        const prev = byIdentity.get(identity);
        if (!prev) {
            byIdentity.set(identity, candidate);
            out.push(candidate);
            continue;
        }
        const keep = isBetter(candidate, prev) ? candidate : prev;
        const drop = keep === candidate ? prev : candidate;
        if (keep === candidate) {
            const idx = out.indexOf(prev);
            if (idx >= 0) {
                out[idx] = keep;
            }
            byIdentity.set(identity, keep);
        }
        keep.occurrences = Math.min(
            20,
            prev.occurrences + candidate.occurrences,
        );
        const mergedIds = [
            ...new Set([...(prev.sourceIds ?? []), ...(candidate.sourceIds ?? [])]),
        ];
        if (mergedIds.length > 0) {
            keep.sourceIds = mergedIds;
            keep.sourceId = keep.sourceId ?? mergedIds[0];
        }
        if (drop.rank !== undefined) {
            keep.rank =
                keep.rank === undefined
                    ? drop.rank
                    : Math.min(keep.rank, drop.rank);
        }
        const dst = keep.item;
        if (!dst.artwork && drop.item.artwork) {
            dst.artwork = drop.item.artwork;
        }
        if (!dst.duration && drop.item.duration) {
            dst.duration = drop.item.duration;
        }
    }
    return out;
}
