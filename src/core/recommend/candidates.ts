import { coerceMusicItem, mediaKey } from '@/utils/media';

import { withTimeout } from './async';
import { cleanItemTags, strongTitleTags } from './features';

import type {
    Candidate,
    CandidateOrigin,
    CandidateSource,
    PluginPort,
} from './types';
import type { MusicItem, PlaylistItemBase } from '@/types';

/** 候选缓存有效期（6 小时） */
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
/** 候选池曲目上限 */
const MAX_CANDIDATES = 600;
/** 参与抓取的插件上限（避免一次拉太多网络请求） */
const MAX_PLUGINS = 3;
/** 每个插件抓取的推荐分类数（曲风标签来源）：取 3 个，按时间轮换以逐步覆盖更多曲风 */
const MAX_TAGS = 3;
/** 分类轮换周期：每 12 小时从下一个分类开始取，避免每次刷新都只看同一批曲风 */
const TAG_ROTATE_MS = 12 * 60 * 60 * 1000;
/** 单请求超时 */
const REQUEST_TIMEOUT_MS = 5000;
/** 并发请求上限 */
const CONCURRENCY = 4;

/** 缓存的候选条目（只保留推荐所需字段，防止插件扩展字段撑爆 MMKV） */
export interface StoredCandidate {
    item: MusicItem;
    origin: CandidateOrigin;
    sourceId?: string;
    /** 该曲出现过的全部来源 id（同一首歌可能同时在多个歌单 / 榜单里） */
    sourceIds?: string[];
    rank?: number;
    occurrences: number;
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

/** 有界并发执行，单个失败不影响其它任务 */
export async function runPool<T>(
    tasks: readonly (() => Promise<T>)[],
    concurrency = CONCURRENCY,
): Promise<T[]> {
    const results: T[] = new Array(tasks.length);
    let cursor = 0;
    const workers = Array.from(
        { length: Math.min(concurrency, tasks.length) },
        async () => {
            while (cursor < tasks.length) {
                const idx = cursor++;
                const task = tasks[idx];
                if (!task) {
                    continue;
                }
                try {
                    results[idx] = await task();
                } catch {
                    // 单个来源失败不影响其它来源
                }
            }
        },
    );
    await Promise.all(workers);
    return results;
}

/** 合并候选并保证身份唯一：重复出现提升热度，信息更全的条目优先 */
export function mergeCandidates(
    batches: readonly (readonly Candidate[])[],
): Candidate[] {
    const map = new Map<string, Candidate>();
    for (const batch of batches) {
        for (const candidate of batch) {
            const clean = coerceMusicItem(candidate.item);
            if (!clean) {
                continue;
            }
            const key = mediaKey(clean);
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
                });
                continue;
            }
            prev.occurrences = Math.min(20, prev.occurrences + 1);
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
    return [...map.values()].slice(0, MAX_CANDIDATES);
}

/** 把曲目列表转成候选批次 */
function toBatch(
    items: readonly MusicItem[],
    origin: CandidateOrigin,
    sourceId?: string,
): Candidate[] {
    return items
        .filter(item => coerceMusicItem(item) !== null)
        .map((item, rank) => ({
            item,
            origin,
            ...(sourceId ? { sourceId, sourceIds: [sourceId] } : {}),
            rank,
            occurrences: 1,
        }));
}

/** 候选池是否仍新鲜 */
export function isPoolFresh(pool: CandidatePool | null, now: number): boolean {
    return pool !== null && now - pool.generatedAt < CACHE_TTL_MS;
}

/**
 * 抓取候选池：本地（历史 / 收藏 / 自建歌单）+ 插件（榜单 / 推荐歌单里的曲目）
 *
 * 插件榜单与推荐歌单只是「平台内容」，只用来补充候选曲目，不当作你的口味：
 * 它们不进入 playlists（共现图只由你的会话 + 自建歌单构成），也不进偏好画像。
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
}): Promise<CandidatePool> {
    const {
        history,
        favorite,
        localPlaylists,
        loadLocalPlaylist,
        plugins,
        now,
    } = input;
    const batches: Candidate[][] = [
        toBatch(history, 'history'),
        toBatch(favorite, 'favorite'),
    ];
    const playlists: MusicItem[][] = [];
    const sources: CandidateSource[] = [];

    // 本地自建歌单：优先加载前 20 张，够建共现图
    const loadedLocal = await runPool(
        localPlaylists.slice(0, 20).map(p => () => loadLocalPlaylist(p.id)),
    );
    for (let i = 0; i < loadedLocal.length; i++) {
        const list = loadedLocal[i]?.musicList;
        if (list && list.length > 0) {
            const sourceId = `local:${localPlaylists[i]?.id ?? i}`;
            batches.push(toBatch(list, 'playlist', sourceId));
            sources.push({
                id: sourceId,
                kind: 'playlist',
                platform: 'local',
                // 本地歌单标题里明确的曲风 / 语种词也升级为来源标签
                tags: strongTitleTags(localPlaylists[i]?.title),
                title: localPlaylists[i]?.title,
            });
            playlists.push(list.map(slimMusicItem));
        }
    }

    // 插件：挑能力最全的前 3 个启用源
    const rankedPlugins = [...plugins]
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

    const tasks: (() => Promise<void>)[] = [];
    for (const plugin of rankedPlugins) {
        // 榜单：取前 3 个榜单的首页曲目
        if (
            plugin.supportedMethods.has('getTopLists') &&
            plugin.supportedMethods.has('getTopListDetail')
        ) {
            tasks.push(async () => {
                const groups = await withTimeout(
                    plugin.methods.getTopLists(),
                    REQUEST_TIMEOUT_MS,
                );
                const tops: PlaylistItemBase[] = [];
                for (const group of groups ?? []) {
                    for (const item of group.data ?? []) {
                        tops.push(item);
                    }
                }
                const detailTasks = tops
                    .slice(0, 3)
                    .map((top, rank) => async () => {
                        const detail = await withTimeout(
                            plugin.methods.getTopListDetail(top, 1),
                            REQUEST_TIMEOUT_MS,
                        );
                        const list = detail?.musicList ?? [];
                        if (list.length > 0) {
                            // 只进候选池，不进 playlists（榜单不是你的口味）
                            const sourceId = `${plugin.platform}:top:${
                                top.id ?? rank
                            }`;
                            batches.push(toBatch(list, 'topList', sourceId));
                            sources.push({
                                id: sourceId,
                                kind: 'topList',
                                platform: plugin.platform,
                                // 榜单标题里的曲风 / 语种词（如「摇滚榜」）直接当来源标签
                                tags: strongTitleTags(
                                    typeof top.title === 'string'
                                        ? top.title
                                        : undefined,
                                ),
                                title: top.title,
                            });
                        }
                    });
                await runPool(detailTasks);
            });
        }
        // 推荐歌单：取前 2 个分类 × 前 2 个歌单的曲目
        if (
            plugin.supportedMethods.has('getRecommendPlaylistTags') &&
            plugin.supportedMethods.has('getRecommendPlaylistsByTag') &&
            plugin.supportedMethods.has('getPlaylistInfo')
        ) {
            tasks.push(async () => {
                const tagsResult = await withTimeout(
                    plugin.methods.getRecommendPlaylistTags(),
                    REQUEST_TIMEOUT_MS,
                );
                const tags = [
                    ...(tagsResult?.pinned ?? []),
                    ...(tagsResult?.data ?? []).flatMap(
                        group => group.data ?? [],
                    ),
                ].filter(
                    (tag, idx, arr) =>
                        tag && arr.findIndex(t => t.id === tag.id) === idx,
                );
                // 轮换起点：不同时段从不同的分类开始取，长期能覆盖更多曲风；
                // 每个分类的 tag 名就是平台给的「曲风」标签，写进 source 供同类型判断
                const offset =
                    tags.length > 0
                        ? Math.floor(now / TAG_ROTATE_MS) % tags.length
                        : 0;
                const pickedTags = Array.from(
                    { length: Math.min(MAX_TAGS, tags.length) },
                    (_, i) => tags[(offset + i) % tags.length],
                ).filter(tag => tag !== undefined);
                const listTasks = pickedTags.map(tag => async () => {
                    const res = await withTimeout(
                        plugin.methods.getRecommendPlaylistsByTag(tag, 1),
                        REQUEST_TIMEOUT_MS,
                    );
                    const plTasks = (res?.data ?? [])
                        .slice(0, 2)
                        .map((pl, rank) => async () => {
                            const info = await withTimeout(
                                plugin.methods.getPlaylistInfo(pl, 1),
                                REQUEST_TIMEOUT_MS,
                            );
                            const list = info?.musicList ?? [];
                            if (list.length > 0) {
                                const sourceId = `${plugin.platform}:tag:${
                                    tag.id
                                }:${pl.id ?? rank}`;
                                batches.push(
                                    toBatch(list, 'recommend', sourceId),
                                );
                                const playlistTitle =
                                    typeof pl.title === 'string'
                                        ? pl.title
                                        : undefined;
                                const sourceTags = [
                                    ...(tag.title ? [tag.title] : []),
                                    ...strongTitleTags(playlistTitle),
                                ].filter(
                                    (item, idx, arr) =>
                                        arr.indexOf(item) === idx,
                                );
                                sources.push({
                                    id: sourceId,
                                    kind: 'recommend',
                                    platform: plugin.platform,
                                    tags: sourceTags,
                                    title: playlistTitle,
                                });
                            }
                        });
                    await runPool(plTasks);
                });
                await runPool(listTasks);
            });
        }
    }
    await runPool(tasks, 2);

    const candidates = mergeCandidates(batches);
    return {
        generatedAt: now,
        candidates: candidates.map(c => ({
            item: c.item,
            origin: c.origin,
            sourceId: c.sourceId,
            sourceIds: c.sourceIds,
            rank: c.rank,
            occurrences: c.occurrences,
        })),
        playlists,
        sources,
        sourceCount: batches.length,
        pluginCount: rankedPlugins.length,
    };
}
