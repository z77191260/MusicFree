import { coerceMusicItem, mediaKey } from '@/utils/media';

import { withTimeout } from './async';
import { dedupeAcrossPlatforms } from './dedupe';
import { cleanItemTags, strongTitleTags } from './features';

import type {
    Candidate,
    CandidateOrigin,
    CandidateSource,
    PluginPort,
} from './types';
import type { MusicItem } from '@/types';

/** 候选缓存有效期（6 小时） */
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_CANDIDATES = 600;
const MAX_PLUGINS = 3;
/** 每个插件抓取的推荐分类数（曲风标签来源）：取 3 个，按时间轮换以逐步覆盖更多曲风 */
const MAX_TAGS = 3;
/** 每个插件抓取的榜单总数上限：按分组轮流取，聚合插件里每个子平台都能分到名额 */
const MAX_TOP_LISTS = 4;
/** 候选池里单个分组（子平台 / 无分组时按插件）的曲目上限 */
const MAX_PER_GROUP = 200;
const MAX_CANDIDATES_CEIL = 1600;
/** 分组 / 分类 / 榜单的轮换周期：每 12 小时换一批起点，避免每次刷新都只看同一组 */
const TAG_ROTATE_MS = 12 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 5000;
const CONCURRENCY = 4;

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
    // 跨平台同曲去重后，按分组（子平台）轮流交错输出并各自限额：不让先到的分组把后面的整批挤掉
    const byGroup = new Map<string, Candidate[]>();
    for (const candidate of dedupeAcrossPlatforms([...map.values()])) {
        const group = candidate.group ?? candidate.item.platform ?? '';
        let list = byGroup.get(group);
        if (!list) {
            list = [];
            byGroup.set(group, list);
        }
        if (list.length < MAX_PER_GROUP) {
            list.push(candidate);
        }
    }
    const groups = [...byGroup.values()];
    const limit = Math.min(
        MAX_CANDIDATES_CEIL,
        Math.max(MAX_CANDIDATES, groups.length * MAX_PER_GROUP),
    );
    const out: Candidate[] = [];
    for (let round = 0; out.length < limit; round += 1) {
        let added = false;
        for (const list of groups) {
            const candidate = list[round];
            if (!candidate) {
                continue;
            }
            out.push(candidate);
            added = true;
            if (out.length >= limit) {
                break;
            }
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

/** 分组标识：用分组标题（聚合插件里通常是平台名），缺省用序号兜底，保证各组可分 */
function groupKeyOf(title: unknown, index: number): string {
    if (typeof title === 'string') {
        const trimmed = title.trim();
        if (trimmed.length > 0) {
            return trimmed;
        }
    }
    return `group-${index}`;
}

/** 按桶轮流取前 limit 项（起点随 rotate 轮换）：分组多时每一组都能分到名额 */
function pickRoundRobin<T>(
    buckets: readonly (readonly T[])[],
    limit: number,
    rotate: number,
): T[] {
    if (buckets.length === 0) {
        return [];
    }
    const maxLen = buckets.reduce(
        (most, bucket) => Math.max(most, bucket.length),
        0,
    );
    const picked: T[] = [];
    for (let depth = 0; depth < maxLen && picked.length < limit; depth += 1) {
        for (
            let step = 0;
            step < buckets.length && picked.length < limit;
            step += 1
        ) {
            const bucket = buckets[(rotate + step) % buckets.length];
            const item = bucket?.[depth];
            if (item !== undefined) {
                picked.push(item);
            }
        }
    }
    return picked;
}

interface TagBucket<T> {
    key: string;
    tags: readonly T[];
}

/** 按分组轮流选标签：分组内再按轮换下标取，长期覆盖全部分类 */
function pickTagsRoundRobin<T extends { id: string }>(
    buckets: readonly TagBucket<T>[],
    limit: number,
    rotate: number,
): { tag: T; group: string }[] {
    if (buckets.length === 0) {
        return [];
    }
    const seen = new Set<string>();
    const picked: { tag: T; group: string }[] = [];
    const maxLen = buckets.reduce(
        (most, bucket) => Math.max(most, bucket.tags.length),
        0,
    );
    for (let depth = 0; depth < maxLen && picked.length < limit; depth += 1) {
        for (
            let step = 0;
            step < buckets.length && picked.length < limit;
            step += 1
        ) {
            const bucket = buckets[(rotate + step) % buckets.length];
            if (!bucket || bucket.tags.length === 0) {
                continue;
            }
            const tag = bucket.tags[(rotate + depth) % bucket.tags.length];
            if (!tag || seen.has(tag.id)) {
                continue;
            }
            seen.add(tag.id);
            picked.push({ tag, group: bucket.key });
        }
    }
    return picked;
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

    const rotate = Math.floor(now / TAG_ROTATE_MS);
    const tasks: (() => Promise<void>)[] = [];
    for (const plugin of rankedPlugins) {
        // 榜单：按分组轮流取（聚合插件每个分组通常是一个子平台），总数上限 MAX_TOP_LISTS
        if (
            plugin.supportedMethods.has('getTopLists') &&
            plugin.supportedMethods.has('getTopListDetail')
        ) {
            tasks.push(async () => {
                const groups = await withTimeout(
                    plugin.methods.getTopLists(),
                    REQUEST_TIMEOUT_MS,
                );
                const buckets = (groups ?? []).map((group, gi) => {
                    const key = groupKeyOf(group.title, gi);
                    return (group.data ?? []).map(top => ({
                        top,
                        group: key,
                    }));
                });
                const rotateGroups =
                    buckets.length > 0 ? rotate % buckets.length : 0;
                const pickedTops = pickRoundRobin(
                    buckets,
                    MAX_TOP_LISTS,
                    rotateGroups,
                );
                const detailTasks = pickedTops.map(
                    ({ top, group }, rank) =>
                        async () => {
                            const detail = await withTimeout(
                                plugin.methods.getTopListDetail(top, 1),
                                REQUEST_TIMEOUT_MS,
                            );
                            const list = detail?.musicList ?? [];
                            if (list.length > 0) {
                                // 只进候选池，不进 playlists（榜单不是你的口味）
                                const sourceId = `${
                                    plugin.platform
                                }:top:${group}:${top.id ?? rank}`;
                                batches.push(
                                    toBatch(list, 'topList', sourceId, group),
                                );
                                sources.push({
                                    id: sourceId,
                                    kind: 'topList',
                                    platform: plugin.platform,
                                    group,
                                    // 榜单标题里的曲风 / 语种词（如「摇滚榜」）直接当来源标签
                                    tags: strongTitleTags(
                                        typeof top.title === 'string'
                                            ? top.title
                                            : undefined,
                                    ),
                                    title: top.title,
                                });
                            }
                        },
                );
                await runPool(detailTasks);
            });
        }
        // 推荐歌单：按分组（子平台）轮流取分类，每个分类前 2 个歌单的曲目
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
                const dedupeTags = <T extends { id: string }>(
                    list: readonly T[],
                ): T[] =>
                    list.filter(
                        (tag, idx, arr) =>
                            tag && arr.findIndex(t => t.id === tag.id) === idx,
                    );
                const tagBuckets: TagBucket<{ id: string; title?: string }>[] =
                    [];
                const pinned = dedupeTags(
                    (tagsResult?.pinned ?? []).filter(
                        (tag): tag is { id: string; title?: string } =>
                            Boolean(tag),
                    ),
                );
                if (pinned.length > 0) {
                    tagBuckets.push({ key: 'pinned', tags: pinned });
                }
                const rawGroups = tagsResult?.data ?? [];
                for (let gi = 0; gi < rawGroups.length; gi += 1) {
                    const group = rawGroups[gi];
                    const tags = dedupeTags(
                        (group?.data ?? []).filter(
                            (tag): tag is { id: string; title?: string } =>
                                Boolean(tag),
                        ),
                    );
                    if (tags.length > 0) {
                        tagBuckets.push({
                            key: groupKeyOf(group?.title, gi),
                            tags,
                        });
                    }
                }
                const pickedTags = pickTagsRoundRobin(
                    tagBuckets,
                    MAX_TAGS,
                    tagBuckets.length > 0 ? rotate % tagBuckets.length : 0,
                );
                const listTasks = pickedTags.map(
                    ({ tag, group }) =>
                        async () => {
                            const res = await withTimeout(
                                plugin.methods.getRecommendPlaylistsByTag(
                                    tag,
                                    1,
                                ),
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
                                        const sourceId = `${
                                            plugin.platform
                                        }:tag:${group}:${tag.id}:${
                                            pl.id ?? rank
                                        }`;
                                        batches.push(
                                            toBatch(
                                                list,
                                                'recommend',
                                                sourceId,
                                                group,
                                            ),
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
                                            group,
                                            tags: sourceTags,
                                            title: playlistTitle,
                                        });
                                    }
                                });
                            await runPool(plTasks);
                        },
                );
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
            ...(c.group ? { group: c.group } : {}),
        })),
        playlists,
        sources,
        sourceCount: batches.length,
        pluginCount: rankedPlugins.length,
    };
}
