import { coerceMusicItem, mediaKey } from '@/utils/media';

import { withTimeout } from './async';

import type { Candidate, CandidateOrigin, PluginPort } from './types';
import type { MusicItem, PlaylistItemBase } from '@/types';

/** 候选缓存有效期（6 小时） */
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
/** 候选池曲目上限 */
const MAX_CANDIDATES = 500;
/** 参与抓取的插件上限（避免一次拉太多网络请求） */
const MAX_PLUGINS = 3;
/** 单请求超时 */
const REQUEST_TIMEOUT_MS = 5000;
/** 并发请求上限 */
const CONCURRENCY = 4;

/** 缓存的候选条目（只保留推荐所需字段，防止插件扩展字段撑爆 MMKV） */
export interface StoredCandidate {
    item: MusicItem;
    origin: CandidateOrigin;
    sourceId?: string;
    rank?: number;
    occurrences: number;
}

export interface CandidatePool {
    generatedAt: number;
    candidates: StoredCandidate[];
    /** 只含用户自建歌单：用于共现建模与偏好画像；插件榜单 / 推荐歌单只贡献候选，不进入这里 */
    playlists: MusicItem[][];
    sourceCount: number;
    pluginCount: number;
}

/** 裁剪插件扩展字段，仅保留播放与展示必需字段 */
export function slimMusicItem(item: MusicItem): MusicItem {
    const clean = coerceMusicItem(item);
    if (!clean) {
        return item;
    }
    return {
        platform: clean.platform,
        id: clean.id,
        title: typeof clean.title === 'string' ? clean.title : '',
        artist: typeof clean.artist === 'string' ? clean.artist : '',
        album: typeof clean.album === 'string' ? clean.album : '',
        artwork: typeof clean.artwork === 'string' ? clean.artwork : '',
        duration: typeof clean.duration === 'number' ? clean.duration : 0,
        ...(typeof clean.alias === 'string' ? { alias: clean.alias } : {}),
        ...(typeof clean.url === 'string' ? { url: clean.url } : {}),
    };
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
            const prev = map.get(key);
            if (!prev) {
                map.set(key, {
                    ...candidate,
                    item: slimMusicItem(clean),
                    occurrences: 1,
                });
                continue;
            }
            prev.occurrences = Math.min(20, prev.occurrences + 1);
            if (candidate.rank !== undefined) {
                prev.rank =
                    prev.rank === undefined
                        ? candidate.rank
                        : Math.min(prev.rank, candidate.rank);
            }
            // 补全缺失的封面 / 时长 / 别名
            const dst = prev.item;
            if (!dst.artwork && clean.artwork) {
                dst.artwork = clean.artwork;
            }
            if (!dst.alias && clean.alias) {
                dst.alias = clean.alias;
            }
            if (!dst.duration && clean.duration) {
                dst.duration = clean.duration;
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
            sourceId,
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

    // 本地自建歌单：优先加载前 20 张，够建共现图
    const loadedLocal = await runPool(
        localPlaylists.slice(0, 20).map(p => () => loadLocalPlaylist(p.id)),
    );
    for (let i = 0; i < loadedLocal.length; i++) {
        const list = loadedLocal[i]?.musicList;
        if (list && list.length > 0) {
            batches.push(
                toBatch(
                    list,
                    'playlist',
                    `local:${localPlaylists[i]?.id ?? i}`,
                ),
            );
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
                            batches.push(
                                toBatch(
                                    list,
                                    'topList',
                                    `${plugin.platform}:top:${rank}`,
                                ),
                            );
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
                const listTasks = tags.slice(0, 2).map(tag => async () => {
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
                                batches.push(
                                    toBatch(
                                        list,
                                        'recommend',
                                        `${plugin.platform}:tag:${tag.id}:${rank}`,
                                    ),
                                );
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
            rank: c.rank,
            occurrences: c.occurrences,
        })),
        playlists,
        sourceCount: batches.length,
        pluginCount: rankedPlugins.length,
    };
}
