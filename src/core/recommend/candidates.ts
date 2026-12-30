import { coerceMusicItem, mediaKey } from '@/utils/media';

import { dedupeAcrossPlatforms } from './dedupe';
import { cleanItemTags, strongTitleTags } from './features';
import {
    enumerateSweepSources,
    fetchSweepChunk,
    runPool,
    sortSweepSources,
    SWEEP_CHUNK_SOURCES,
    type SweepSource,
    type SweepState,
} from './sweep';

import type {
    Candidate,
    CandidateOrigin,
    CandidateSource,
    PluginPort,
} from './types';
import type { MusicItem } from '@/types';

const MAX_CANDIDATES = 600;
const MAX_PLUGINS = 3;
/** 候选池里单个分组（子平台 / 无分组时按插件）的曲目上限 */
const MAX_PER_GROUP = 400;
/** 单个来源（一张榜单 / 一个推荐歌单 / 历史 / 收藏）进池的曲目上限 */
const MAX_PER_SOURCE = 400;
/** 候选池总上限：各来源轮询后的池子大小，控制重排耗时与持久化体积 */
const MAX_CANDIDATES_CEIL = 2000;

export interface StoredCandidate {
    item: MusicItem;
    origin: CandidateOrigin;
    sourceId?: string;
    /** 该曲出现过的全部来源 id（同一首歌可能同时在多个歌单 / 榜单里） */
    sourceIds?: string[];
    rank?: number;
    occurrences: number;
    /** 所属子平台 / 分组（聚合插件内部区分平台用） */
    group?: string;
}

export interface CandidatePool {
    generatedAt: number;
    candidates: StoredCandidate[];
    /** 只含用户自建歌单：用于共现建模与偏好画像；插件榜单 / 推荐歌单只贡献候选，不进入这里 */
    playlists: MusicItem[][];
    /** 候选来源元信息（含推荐歌单 tag）：用于「同类型」判断 */
    sources?: CandidateSource[];
    sourceCount: number;
    pluginCount: number;
    /** 后台分片扫描进度（旧版缓存没有，按尚未扫描处理） */
    sweep?: SweepState;
}

/** 裁剪插件扩展字段，仅保留播放与展示必需字段 */
export function slimMusicItem(item: MusicItem): MusicItem {
    const clean = coerceMusicItem(item);
    if (!clean) {
        return item;
    }
    const tags = cleanItemTags(clean.tags);
    const headers = cleanArtworkHeaders(clean.artworkHeaders);
    return {
        platform: clean.platform,
        id: clean.id,
        title: typeof clean.title === 'string' ? clean.title : '',
        artist: typeof clean.artist === 'string' ? clean.artist : '',
        album: typeof clean.album === 'string' ? clean.album : '',
        artwork: typeof clean.artwork === 'string' ? clean.artwork : '',
        duration: typeof clean.duration === 'number' ? clean.duration : 0,
        ...(headers ? { artworkHeaders: headers } : {}),
        ...(typeof clean.alias === 'string' ? { alias: clean.alias } : {}),
        ...(tags.length > 0 ? { tags } : {}),
        ...(typeof clean.url === 'string' ? { url: clean.url } : {}),
    };
}

/** 封面请求头：只收字符串值映射，其余丢弃（缓存条目需保持扁平可序列化） */
function cleanArtworkHeaders(
    value: unknown,
): Record<string, string> | undefined {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return undefined;
    }
    const rec = value as Record<string, unknown>;
    if (
        Object.keys(rec).length === 0 ||
        !Object.values(rec).every(v => typeof v === 'string')
    ) {
        return undefined;
    }
    return rec as Record<string, string>;
}

/** mediaKey 缓存：候选池对象跨分片复用，避免每片对整池重复 JSON 序列化 */
const keyCache = new WeakMap<MusicItem, string>();
function keyOf(item: MusicItem): string {
    let key = keyCache.get(item);
    if (key === undefined) {
        key = mediaKey(item);
        keyCache.set(item, key);
    }
    return key;
}

/** 合并候选并保证身份唯一：重复出现提升热度，信息更全的条目优先 */
export function mergeCandidates(
    batches: readonly (readonly Candidate[])[],
): Candidate[] {
    return mergeInternal([], batches);
}

/**
 * 增量合并：seed 为上一片已合并好的候选（可信、已清洗），只把新片批次合入，
 * 不重新清洗 / 计数整池，后台分片扫描每片只做增量工作
 */
export function mergeCandidatesWithSeed(
    seed: readonly Candidate[],
    batches: readonly (readonly Candidate[])[],
): Candidate[] {
    return mergeInternal(seed, batches);
}

function mergeInternal(
    seed: readonly Candidate[],
    batches: readonly (readonly Candidate[])[],
): Candidate[] {
    const map = new Map<string, Candidate>();
    for (const candidate of seed) {
        map.set(keyOf(candidate.item), candidate);
    }
    for (const batch of batches) {
        for (const candidate of batch) {
            const clean = coerceMusicItem(candidate.item);
            if (!clean) {
                continue;
            }
            const key = keyOf(clean);
            const incomingIds = [
                ...(candidate.sourceIds ?? []),
                ...(candidate.sourceId ? [candidate.sourceId] : []),
            ];
            const prev = map.get(key);
            if (!prev) {
                const sourceIds = [...new Set(incomingIds)];
                map.set(key, {
                    ...candidate,
                    item: slimMusicItem(clean),
                    occurrences: 1,
                    ...(sourceIds.length > 0
                        ? { sourceIds, sourceId: sourceIds[0] }
                        : {}),
                    ...(candidate.group ? { group: candidate.group } : {}),
                });
                continue;
            }
            prev.occurrences = Math.min(20, prev.occurrences + 1);
            if (!prev.group && candidate.group) {
                prev.group = candidate.group;
            }
            if (incomingIds.length > 0) {
                const merged = [
                    ...new Set([...(prev.sourceIds ?? []), ...incomingIds]),
                ];
                prev.sourceIds = merged;
                prev.sourceId = merged[0];
            }
            if (candidate.rank !== undefined) {
                prev.rank =
                    prev.rank === undefined
                        ? candidate.rank
                        : Math.min(prev.rank, candidate.rank);
            }
            // 补全缺失的封面 / 时长 / 别名 / 曲目标签
            const dst = prev.item;
            if (!dst.artwork && clean.artwork) {
                dst.artwork = clean.artwork;
                // 封面换成了别条目的地址：请求头必须跟着换，否则需鉴权封面带不上鉴权
                const headers = cleanArtworkHeaders(clean.artworkHeaders);
                if (headers) {
                    dst.artworkHeaders = headers;
                } else {
                    delete dst.artworkHeaders;
                }
            }
            if (!dst.alias && clean.alias) {
                dst.alias = clean.alias;
            }
            if (!dst.duration && clean.duration) {
                dst.duration = clean.duration;
            }
            const incomingTags = cleanItemTags(clean.tags);
            if (incomingTags.length > 0) {
                dst.tags = cleanItemTags([
                    ...(dst.tags ?? []),
                    ...incomingTags,
                ]);
            }
        }
    }
    // 跨平台同曲去重后，按「来源」轮询选取（来源内保持排名顺序），各分组再设硬上限：
    // 榜单 / 推荐歌单 / 用户数据一视同仁，全部来源都能分到名额，不按抓取先后截断
    const buckets = new Map<
        string,
        { group: string; items: Candidate[] }
    >();
    for (const candidate of dedupeAcrossPlatforms([...map.values()])) {
        const group = candidate.group ?? candidate.item.platform ?? '';
        const sourceKey = candidate.sourceId ?? candidate.origin;
        const bucketKey = `${group}\u0000${sourceKey}`;
        let bucket = buckets.get(bucketKey);
        if (!bucket) {
            bucket = { group, items: [] };
            buckets.set(bucketKey, bucket);
        }
        if (bucket.items.length < MAX_PER_SOURCE) {
            bucket.items.push(candidate);
        }
    }
    const streams = [...buckets.values()];
    const groupCount = new Set(streams.map(stream => stream.group)).size;
    const limit = Math.min(
        MAX_CANDIDATES_CEIL,
        Math.max(MAX_CANDIDATES, groupCount * MAX_PER_GROUP),
    );
    const groupCounts = new Map<string, number>();
    const out: Candidate[] = [];
    for (let round = 0; out.length < limit; round += 1) {
        let added = false;
        for (const stream of streams) {
            if (out.length >= limit) {
                break;
            }
            const candidate = stream.items[round];
            if (!candidate) {
                continue;
            }
            const used = groupCounts.get(stream.group) ?? 0;
            if (used >= MAX_PER_GROUP) {
                continue;
            }
            groupCounts.set(stream.group, used + 1);
            out.push(candidate);
            added = true;
        }
        if (!added) {
            break;
        }
    }
    return out;
}

/** 把曲目列表转成候选批次 */
function toBatch(
    items: readonly MusicItem[],
    origin: CandidateOrigin,
    sourceId?: string,
    group?: string,
): Candidate[] {
    return items
        .filter(item => coerceMusicItem(item) !== null)
        .map((item, rank) => ({
            item,
            origin,
            ...(sourceId ? { sourceId, sourceIds: [sourceId] } : {}),
            ...(group ? { group } : {}),
            rank,
            occurrences: 1,
        }));
}

/** 挑能力最全的前几个启用源（与原来的插件优先级一致） */
function rankPlugins(plugins: readonly PluginPort[]): PluginPort[] {
    return [...plugins]
        .filter(
            p =>
                p.supportedMethods.has('getTopLists') ||
                p.supportedMethods.has('getRecommendPlaylistTags'),
        )
        .sort((a, b) => {
            const score = (p: PluginPort) =>
                (p.supportedMethods.has('getTopLists') ? 2 : 0) +
                (p.supportedMethods.has('getRecommendPlaylistTags') ? 2 : 0);
            return score(b) - score(a);
        })
        .slice(0, MAX_PLUGINS);
}

/**
 * 抓取候选池：本地（历史 / 收藏 / 自建歌单）+ 插件（榜单 / 推荐歌单分类）
 *
 * 插件榜单与推荐歌单只是「平台内容」，只用来补充候选曲目，不当作你的口味：
 * 它们不进入 playlists（共现图只由你的会话 + 自建歌单构成），也不进偏好画像。
 *
 * 全量来源（聚合插件下可达上百个榜单 / 分类）按分片增量扫描：每次调用只抓一片，
 * 未刷新的来源沿用 previous 里的旧候选；多轮扫描覆盖全部来源，推荐分类每轮轮换歌单。
 * 全部失败时也至少返回本地数据；不阻塞首屏，由调用方异步触发
 */
export async function collectCandidates(input: {
    history: readonly MusicItem[];
    favorite: readonly MusicItem[];
    localPlaylists: readonly { id: string; title: string }[];
    loadLocalPlaylist(
        id: string,
    ): Promise<{ musicList: readonly MusicItem[] } | null>;
    plugins: readonly PluginPort[];
    now: number;
    /** 上一份候选池：增量扫描时保留未刷新来源的旧候选 */
    previous?: CandidatePool | null;
    /** 同一次后台扫描的分片间复用目录枚举结果，避免反复请求目录接口 */
    sweepCache?: { round?: number; sources?: SweepSource[] };
}): Promise<CandidatePool> {
    const {
        history,
        favorite,
        localPlaylists,
        loadLocalPlaylist,
        plugins,
        now,
        previous,
    } = input;
    const prevSweep = previous?.sweep;
    const resume = Boolean(prevSweep && prevSweep.cursor < prevSweep.totalChunks);
    const freshBatches: Candidate[][] = [
        toBatch(history, 'history'),
        toBatch(favorite, 'favorite'),
    ];
    const playlists: MusicItem[][] = [];
    const freshSources: CandidateSource[] = [];

    // 本地自建歌单：优先加载前 20 张，够建共现图；
    // 后台续扫的后续分片沿用上一份本地结果，不重复读本地库（旧候选里也会保留它们）
    if (resume && previous) {
        for (const list of previous.playlists ?? []) {
            playlists.push(list);
        }
    } else {
        const loadedLocal = await runPool(
            localPlaylists.slice(0, 20).map(p => () => loadLocalPlaylist(p.id)),
        );
        for (let i = 0; i < loadedLocal.length; i++) {
            const list = loadedLocal[i]?.musicList;
            if (list && list.length > 0) {
                const sourceId = `local:${localPlaylists[i]?.id ?? i}`;
                freshBatches.push(toBatch(list, 'playlist', sourceId));
                freshSources.push({
                    id: sourceId,
                    kind: 'playlist',
                    platform: 'local',
                    tags: strongTitleTags(localPlaylists[i]?.title),
                    title: localPlaylists[i]?.title,
                });
                playlists.push(list.map(slimMusicItem));
            }
        }
    }

    // 插件来源：榜单 / 推荐歌单分类，按轮次背景分片扫描
    const rankedPlugins = rankPlugins(plugins);
    const round = resume
        ? (prevSweep as SweepState).round
        : prevSweep
        ? prevSweep.round + 1
        : 0;

    let sources: SweepSource[] = [];
    if (rankedPlugins.length > 0) {
        const cache = input.sweepCache;
        if (cache && cache.round === round && cache.sources) {
            sources = cache.sources;
        } else {
            sources = await enumerateSweepSources(rankedPlugins);
            if (cache) {
                cache.round = round;
                cache.sources = sources;
            }
        }
    }
    const sorted = sortSweepSources(sources);
    const validKeys = new Set(sorted.map(s => s.key));
    const totalChunks = Math.ceil(sorted.length / SWEEP_CHUNK_SOURCES);
    const startCursor = resume
        ? Math.min((prevSweep as SweepState).cursor, totalChunks)
        : 0;
    const refreshedKeys = new Set<string>();
    if (startCursor < totalChunks) {
        const chunk = sorted.slice(
            startCursor * SWEEP_CHUNK_SOURCES,
            (startCursor + 1) * SWEEP_CHUNK_SOURCES,
        );
        const results = await fetchSweepChunk(chunk, round);
        for (const result of results) {
            if (!result.ok || result.items.length === 0) {
                continue;
            }
            refreshedKeys.add(result.key);
            if (result.source) {
                freshSources.push(result.source);
            }
            freshBatches.push(
                toBatch(
                    result.items,
                    result.kind === 'topList' ? 'topList' : 'recommend',
                    result.key,
                    result.source?.group,
                ),
            );
        }
    }
    const cursor = startCursor < totalChunks ? startCursor + 1 : startCursor;
    const done = cursor >= totalChunks;

    // 上一片已合并好的候选直接作增量底子：只摘掉被本次刷新覆盖的来源与已失效来源，
    // 未刷新的插件来源 / 续扫沿用中的本地歌单候选原样保留（增量扫描的累积效应）
    const seed: Candidate[] = [];
    if (previous?.sweep) {
        for (const candidate of previous.candidates) {
            const isPluginOrigin =
                candidate.origin === 'topList' ||
                candidate.origin === 'recommend';
            if (!isPluginOrigin) {
                // 历史 / 收藏 / 本地歌单每片重新读；续扫分片不读本地库，本地歌单候选沿用
                if (candidate.origin === 'playlist' && resume) {
                    seed.push(candidate);
                }
                continue;
            }
            const ids =
                candidate.sourceIds ??
                (candidate.sourceId ? [candidate.sourceId] : []);
            const keptIds = ids.filter(
                id =>
                    !refreshedKeys.has(id) &&
                    (validKeys.size === 0 || validKeys.has(id)),
            );
            if (keptIds.length === 0) {
                continue;
            }
            if (keptIds.length === ids.length) {
                seed.push(candidate);
            } else {
                seed.push({
                    ...candidate,
                    sourceIds: keptIds,
                    sourceId: keptIds[0],
                });
            }
        }
    }

    const candidates = mergeCandidatesWithSeed(seed, freshBatches);
    const sourceMap = new Map<string, CandidateSource>();
    for (const source of previous?.sources ?? []) {
        sourceMap.set(source.id, source);
    }
    for (const source of freshSources) {
        sourceMap.set(source.id, source);
    }
    const usedSourceIds = new Set<string>();
    for (const candidate of candidates) {
        const ids =
            candidate.sourceIds ??
            (candidate.sourceId ? [candidate.sourceId] : []);
        for (const id of ids) {
            usedSourceIds.add(id);
        }
    }
    const sweep: SweepState = {
        round,
        cursor,
        totalChunks,
        totalSources: sorted.length,
        startedAt: resume ? (prevSweep as SweepState).startedAt : now,
        ...(done ? { doneAt: now } : {}),
    };
    return {
        generatedAt: now,
        candidates: candidates.map(c => ({
            item: c.item,
            origin: c.origin,
            sourceId: c.sourceId,
            sourceIds: c.sourceIds,
            rank: c.rank,
            occurrences: c.occurrences,
            ...(c.group ? { group: c.group } : {}),
        })),
        playlists,
        sources: [...sourceMap.values()].filter(source =>
            usedSourceIds.has(source.id),
        ),
        sourceCount: freshBatches.length,
        pluginCount: rankedPlugins.length,
        sweep,
    };
}
