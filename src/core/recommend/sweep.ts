import { withTimeout } from './async';
import { strongTitleTags } from './features';

import type { CandidateSource, PluginPort } from './types';
import type { MusicItem, PlaylistItemBase } from '@/types';

/**
 * 全量来源后台分片扫描：
 * - 榜单（getTopLists / getTopListDetail）与推荐歌单分类（getRecommendPlaylistTags /
 *   getRecommendPlaylistsByTag / getPlaylistInfo）按来源列成清单，排序后每次只抓一片；
 * - 一次只发一片请求，片间由调用方留间隔，界面重排从不等待扫描；
 * - 推荐分类每轮换一张该分类下的歌单，多轮扫描逐步覆盖更多推荐歌单。
 */

/** 每次后台分片抓取的来源数（一个榜单或一个推荐分类算一个来源） */
export const SWEEP_CHUNK_SOURCES = 12;
/** 单个插件目录请求 / 榜单与歌单详情请求的超时 */
const REQUEST_TIMEOUT_MS = 8000;
/** 分片内并发 */
const CONCURRENCY = 4;

/** 后台分片扫描进度（随候选池持久化） */
export interface SweepState {
    /** 当前轮次：每完成一轮全量扫描后 +1，推荐分类据此轮换歌单 */
    round: number;
    /** 本轮已完成的分片数（下一次要抓的分片下标） */
    cursor: number;
    totalChunks: number;
    totalSources: number;
    startedAt: number;
    /** 本轮全量扫描完成的时间（未完成时缺省） */
    doneAt?: number;
}

/** 一个可抓取的来源：榜单条目或推荐歌单分类 */
export interface SweepSource {
    /** 稳定来源键（同时用作候选 sourceId）：用于分片与旧候选替换 */
    key: string;
    kind: 'topList' | 'recommend';
    plugin: PluginPort;
    group: string;
    title?: string;
    /** 榜单条目（topList）或分类 tag（recommend） */
    target: PlaylistItemBase | { id: string; title?: string };
}

export interface SweepFetchResult {
    key: string;
    kind: 'topList' | 'recommend';
    ok: boolean;
    items: MusicItem[];
    source?: CandidateSource;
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

/** 插件是否具备全量扫描需要的任一能力 */
export function canSweepPlugin(plugin: PluginPort): boolean {
    const methods = plugin.supportedMethods;
    return (
        methods.has('getTopLists') ||
        methods.has('getRecommendPlaylistTags')
    );
}

/** 枚举插件的榜单与推荐分类来源（目录接口失败只丢该插件的对应部分） */
async function enumeratePlugin(plugin: PluginPort): Promise<SweepSource[]> {
    const methods = plugin.supportedMethods;
    const out: SweepSource[] = [];

    const chartTask = (async () => {
        if (
            !methods.has('getTopLists') ||
            !methods.has('getTopListDetail')
        ) {
            return;
        }
        try {
            const groups = await withTimeout(
                plugin.methods.getTopLists(),
                REQUEST_TIMEOUT_MS,
            );
            const seen = new Set<string>();
            for (let gi = 0; gi < (groups ?? []).length; gi += 1) {
                const group = groups[gi];
                if (!group) {
                    continue;
                }
                const groupName = groupKeyOf(group.title, gi);
                for (const top of group.data ?? []) {
                    const id =
                        typeof top?.id === 'string' ||
                        typeof top?.id === 'number'
                            ? String(top.id)
                            : '';
                    if (!id) {
                        continue;
                    }
                    const key = `${plugin.platform}:top:${groupName}:${id}`;
                    if (seen.has(key)) {
                        continue;
                    }
                    seen.add(key);
                    out.push({
                        key,
                        kind: 'topList',
                        plugin,
                        group: groupName,
                        ...(typeof top.title === 'string'
                            ? { title: top.title }
                            : {}),
                        target: top,
                    });
                }
            }
        } catch {
            // 榜单目录失败不影响其它来源
        }
    })();

    const tagTask = (async () => {
        if (
            !methods.has('getRecommendPlaylistTags') ||
            !methods.has('getRecommendPlaylistsByTag') ||
            !methods.has('getPlaylistInfo')
        ) {
            return;
        }
        try {
            const res = await withTimeout(
                plugin.methods.getRecommendPlaylistTags(),
                REQUEST_TIMEOUT_MS,
            );
            const seen = new Set<string>();
            const add = (
                tag: { id: string; title?: string } | undefined,
                group: string,
            ) => {
                if (!tag || tag.id === undefined || tag.id === null) {
                    return;
                }
                const id = String(tag.id);
                if (!id) {
                    return;
                }
                // 同一分类可能同时出现在 pinned 与分组里：只收一次
                const tagKey = `${plugin.platform}:tag:${id}`;
                if (seen.has(tagKey)) {
                    return;
                }
                seen.add(tagKey);
                out.push({
                    key: `${plugin.platform}:tag:${group}:${id}`,
                    kind: 'recommend',
                    plugin,
                    group,
                    ...(typeof tag.title === 'string'
                        ? { title: tag.title }
                        : {}),
                    target: {
                        id,
                        ...(typeof tag.title === 'string'
                            ? { title: tag.title }
                            : {}),
                    },
                });
            };
            const groups = res?.data ?? [];
            for (let gi = 0; gi < groups.length; gi += 1) {
                const group = groups[gi];
                if (!group) {
                    continue;
                }
                const groupName = groupKeyOf(group.title, gi);
                for (const tag of group.data ?? []) {
                    add(tag, groupName);
                }
            }
            for (const tag of res?.pinned ?? []) {
                add(tag, 'pinned');
            }
        } catch {
            // 分类目录失败不影响其它来源
        }
    })();

    await Promise.all([chartTask, tagTask]);
    return out;
}

/** 枚举一组插件的全部分片来源 */
export async function enumerateSweepSources(
    plugins: readonly PluginPort[],
): Promise<SweepSource[]> {
    const results = await runPool(
        plugins.map(plugin => () => enumeratePlugin(plugin)),
        plugins.length,
    );
    const out: SweepSource[] = [];
    for (const list of results) {
        if (list) {
            out.push(...list);
        }
    }
    return out;
}

/** 排序：榜单在前、推荐分类在后，组内按来源键稳定排序（分片切片因此稳定可复现） */
export function sortSweepSources(
    sources: readonly SweepSource[],
): SweepSource[] {
    return [...sources].sort((a, b) => {
        const ka = `${a.kind === 'topList' ? '0' : '1'}|${a.key}`;
        const kb = `${b.kind === 'topList' ? '0' : '1'}|${b.key}`;
        if (ka < kb) {
            return -1;
        }
        return ka > kb ? 1 : 0;
    });
}

async function fetchTopList(
    source: SweepSource,
): Promise<SweepFetchResult> {
    try {
        const detail = await withTimeout(
            source.plugin.methods.getTopListDetail(
                source.target as PlaylistItemBase,
                1,
            ),
            REQUEST_TIMEOUT_MS,
        );
        const items = detail?.musicList ?? [];
        if (items.length === 0) {
            return { key: source.key, kind: 'topList', ok: false, items };
        }
        const tags = strongTitleTags(source.title);
        return {
            key: source.key,
            kind: 'topList',
            ok: true,
            items,
            source: {
                id: source.key,
                kind: 'topList',
                platform: source.plugin.platform,
                group: source.group,
                ...(source.title ? { title: source.title } : {}),
                ...(tags.length > 0 ? { tags } : {}),
            },
        };
    } catch {
        return { key: source.key, kind: 'topList', ok: false, items: [] };
    }
}

async function fetchRecommend(
    source: SweepSource,
    round: number,
): Promise<SweepFetchResult> {
    try {
        const tag = source.target as { id: string; title?: string };
        const res = await withTimeout(
            source.plugin.methods.getRecommendPlaylistsByTag(tag, 1),
            REQUEST_TIMEOUT_MS,
        );
        const sheets = (res?.data ?? []).filter(Boolean);
        if (sheets.length === 0) {
            return { key: source.key, kind: 'recommend', ok: false, items: [] };
        }
        // 每轮换一张歌单：多轮扫描逐步覆盖该分类下的更多推荐歌单
        const pick = sheets[Math.abs(Math.trunc(round)) % sheets.length];
        if (!pick) {
            return { key: source.key, kind: 'recommend', ok: false, items: [] };
        }
        const info = await withTimeout(
            source.plugin.methods.getPlaylistInfo(pick, 1),
            REQUEST_TIMEOUT_MS,
        );
        const items = info?.musicList ?? [];
        if (items.length === 0) {
            return { key: source.key, kind: 'recommend', ok: false, items };
        }
        const playlistTitle =
            typeof pick.title === 'string' ? pick.title : undefined;
        const tags = [
            ...(typeof tag.title === 'string' ? [tag.title] : []),
            ...strongTitleTags(playlistTitle),
        ].filter((item, idx, arr) => arr.indexOf(item) === idx);
        return {
            key: source.key,
            kind: 'recommend',
            ok: true,
            items,
            source: {
                id: source.key,
                kind: 'recommend',
                platform: source.plugin.platform,
                group: source.group,
                tags,
                ...(playlistTitle ? { title: playlistTitle } : {}),
            },
        };
    } catch {
        return { key: source.key, kind: 'recommend', ok: false, items: [] };
    }
}

/** 抓取一个分片内的全部来源（有界并发，单个失败不影响其它来源） */
export async function fetchSweepChunk(
    sources: readonly SweepSource[],
    round: number,
): Promise<SweepFetchResult[]> {
    const tasks = sources.map(
        source => () =>
            source.kind === 'topList'
                ? fetchTopList(source)
                : fetchRecommend(source, round),
    );
    const results = await runPool(tasks, CONCURRENCY);
    return results.filter((item): item is SweepFetchResult =>
        Boolean(item),
    );
}
