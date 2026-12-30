import { mediaKey } from '@/utils/media';

import { generateRankings } from './engine';
import { buildProfile } from './profile';
import {
    canSweepPlugin,
    enumerateSweepSources,
    fetchSweepChunk,
    runPool,
    sortSweepSources,
    type SweepSource,
} from './sweep';

import { Recommend } from '.';

import type { PluginPort, Candidate } from './types';
import type { MusicItem } from '@/types';

const now = 1_800_000_000_000;

const cells = new Map<string, unknown>();
const mockCells = () => cells;
jest.mock('@/infra/storage', () => ({
    getOrCreateMMKV: () => ({}),
    getObject: (_s: unknown, key: string) => mockCells().get(key),
    setObject: (_s: unknown, key: string, value: unknown) => {
        mockCells().set(key, value);
        return true;
    },
}));

function track(id: string, extra: Partial<MusicItem> = {}): MusicItem {
    return {
        platform: 'agg',
        id,
        title: `歌名 ${id}`,
        artist: `歌手 ${id}`,
        album: `专辑 ${id}`,
        artwork: '',
        duration: 200,
        ...extra,
    };
}

function makePlugin(overrides: Partial<PluginPort['methods']> = {}): PluginPort {
    return {
        platform: 'agg',
        supportedMethods: new Set([
            'getTopLists',
            'getTopListDetail',
            'getRecommendPlaylistTags',
            'getRecommendPlaylistsByTag',
            'getPlaylistInfo',
        ]),
        methods: {
            getTopLists: async () => [],
            getTopListDetail: async () => ({ musicList: [] }),
            getRecommendPlaylistTags: async () => ({ data: [], pinned: [] }),
            getRecommendPlaylistsByTag: async () => ({ data: [] }),
            getPlaylistInfo: async () => ({ musicList: [] }),
            ...overrides,
        },
    };
}

describe('recommend/sweep 全量来源枚举与分片', () => {
    test('目录去重、榜单在前推荐在后、稳定排序', async () => {
        const plugin = makePlugin({
            getTopLists: async () => [
                {
                    title: 'QQ音乐',
                    data: [
                        { platform: 'agg', id: 'b', title: '榜B' },
                        { platform: 'agg', id: 'a', title: '榜A' },
                        { platform: 'agg', id: 'a', title: '重复' },
                    ],
                },
                {
                    title: '',
                    data: [{ platform: 'agg', id: 'z', title: '榜Z' }],
                },
            ],
            getRecommendPlaylistTags: async () => ({
                data: [
                    {
                        title: 'QQ音乐',
                        data: [
                            { id: 't1', title: '流行' },
                            { id: 't2', title: '摇滚' },
                        ],
                    },
                ],
                pinned: [
                    { id: 't1', title: '重复分类' },
                    { id: 'p0', title: '热门' },
                ],
            }),
        });
        const sources = await enumerateSweepSources([plugin]);
        const sorted = sortSweepSources(sources);
        expect(sorted.map(s => s.key)).toEqual([
            'agg:top:QQ音乐:a',
            'agg:top:QQ音乐:b',
            'agg:top:group-1:z',
            'agg:tag:QQ音乐:t1',
            'agg:tag:QQ音乐:t2',
            'agg:tag:pinned:p0',
        ]);
        expect(sorted[2]?.group).toBe('group-1');
        expect(sorted[5]?.group).toBe('pinned');
    });

    test('无榜单 / 推荐能力的插件不参与扫描', () => {
        const bare: PluginPort = {
            platform: 'bare',
            supportedMethods: new Set(['search']),
            methods: makePlugin().methods,
        };
        expect(canSweepPlugin(bare)).toBe(false);
        expect(canSweepPlugin(makePlugin())).toBe(true);
    });

    test('分片抓取有界并发、单个来源失败不影响其它来源', async () => {
        let active = 0;
        let peak = 0;
        const tops = Array.from({ length: 6 }, (_, i) => ({
            platform: 'agg',
            id: `t${i}`,
            title: '摇滚榜',
        }));
        const sources: SweepSource[] = tops.map(top => ({
            key: `agg:top:榜单:${top.id}`,
            kind: 'topList' as const,
            plugin: makePlugin({
                getTopListDetail: async item => {
                    active += 1;
                    peak = Math.max(peak, active);
                    await Promise.resolve();
                    active -= 1;
                    if (item.id === 't1') {
                        throw new Error('boom');
                    }
                    if (item.id === 't2') {
                        return { musicList: [] };
                    }
                    return { musicList: [track(`song-${item.id}`)] };
                },
            }),
            group: '榜单',
            title: top.title,
            target: top,
        }));
        const results = await fetchSweepChunk(sources, 0);
        expect(peak).toBeLessThanOrEqual(4);
        const ok = results.filter(r => r.ok);
        expect(ok.map(r => r.key).sort()).toEqual([
            'agg:top:榜单:t0',
            'agg:top:榜单:t3',
            'agg:top:榜单:t4',
            'agg:top:榜单:t5',
        ]);
        expect(ok[0]?.source?.tags).toEqual(['摇滚']);
        const failed = results.filter(r => !r.ok);
        expect(failed.length).toBeGreaterThan(0);
    });

    test('推荐分类每轮换一张歌单，标签合并分类与歌单标题的强标签', async () => {
        const picks: string[] = [];
        const plugin = makePlugin({
            getRecommendPlaylistsByTag: async tag => ({
                data: [
                    { platform: 'agg', id: `${tag.id}-0`, title: '流行精选' },
                    { platform: 'agg', id: `${tag.id}-1`, title: '摇滚现场' },
                ],
            }),
            getPlaylistInfo: async pl => {
                picks.push(pl.id ?? '');
                return { musicList: [track(`song-${pl.id}`)] };
            },
        });
        const source: SweepSource = {
            key: 'agg:tag:QQ音乐:style',
            kind: 'recommend',
            plugin,
            group: 'QQ音乐',
            title: '华语',
            target: { id: 'style', title: '华语' },
        };
        const r0 = await fetchSweepChunk([source], 0);
        expect(picks).toEqual(['style-0']);
        expect(r0[0]?.ok).toBe(true);
        // 分类标签「华语」与歌单标题里的强标签「流行」
        expect(r0[0]?.source?.tags).toEqual(['华语', '流行']);
        const r1 = await fetchSweepChunk([source], 1);
        expect(picks).toEqual(['style-0', 'style-1']);
        expect(r1[0]?.source?.tags).toEqual(['华语', '摇滚']);
        expect(r1[0]?.source?.group).toBe('QQ音乐');
    });

    test('runPool 忽略单个任务异常并保持并发上限', async () => {
        let active = 0;
        let peak = 0;
        const results = await runPool(
            [0, 1, 2, 3, 4].map(i => async () => {
                active += 1;
                peak = Math.max(peak, active);
                await new Promise(resolve => setTimeout(resolve, 5));
                active -= 1;
                if (i === 1) {
                    throw new Error('fail');
                }
                return i;
            }),
            2,
        );
        expect(peak).toBeLessThanOrEqual(2);
        expect(results[1]).toBeUndefined();
        expect(results[0]).toBe(0);
    });
});

describe('recommend/换一批排除上一批', () => {
    test('剩余候选足够时排除上一批已展示曲目，不足时放宽', () => {
        const profile = buildProfile({
            history: [],
            favorite: [],
            feedback: [],
            now,
        });
        const candidates: Candidate[] = Array.from({ length: 12 }, (_, i) => ({
            item: track(`c${i}`),
            origin: 'topList',
            occurrences: 1,
        }));
        const first = generateRankings({
            profile,
            candidates,
            playlists: [],
            now,
            limit: 4,
        });
        expect(first).toHaveLength(4);
        const exclude = new Set(first.map(r => mediaKey(r.item)));
        const second = generateRankings({
            profile,
            candidates,
            playlists: [],
            now,
            limit: 4,
            excludeKeys: exclude,
        });
        expect(second).toHaveLength(4);
        expect(second.some(r => exclude.has(mediaKey(r.item)))).toBe(false);
        // 候选不足 limit 时不排除，避免结果打空
        const tight = generateRankings({
            profile,
            candidates: candidates.slice(0, 4),
            playlists: [],
            now,
            limit: 4,
            excludeKeys: exclude,
        });
        expect(tight).toHaveLength(4);
    });
});

describe('recommend/Recommend 后台分片接入', () => {
    test('refresh 首片、force 续扫下一片、完成后重排并标记完成', async () => {
        cells.clear();
        let current = 1_000_000_000_000;
        let detailCalls = 0;
        const tops = Array.from({ length: 14 }, (_, i) => ({
            platform: 'agg',
            id: `t${String(i).padStart(2, '0')}`,
            title: `榜单${i}`,
        }));
        const plugin = makePlugin({
            getTopLists: async () => [{ title: '平台', data: tops }],
            getTopListDetail: async item => {
                detailCalls += 1;
                return { musicList: [track(`song-${item.id}`)] };
            },
        });
        const deps = {
            getHistory: () => [],
            getFavorite: () => [],
            getLocalPlaylists: () => [],
            loadLocalPlaylist: async () => null,
            getEnabledPlugins: () => [plugin],
            subscribePlaybackStarted: () => () => {},
            subscribeCurrentMusic: () => () => {},
            subscribePlaybackState: () => () => {},
            subscribeProgress: () => () => {},
            now: () => current,
        };
        const recommend = new Recommend(deps);

        // 14 个榜单 → 2 片（12 + 2）
        const first = await recommend.refresh();
        expect(detailCalls).toBe(12);
        expect(first.candidateCount).toBe(12);

        // 快照新鲜时普通刷新不再发网络
        await recommend.refresh();
        expect(detailCalls).toBe(12);

        // force：继续下一片（不重抓目录、不从头开始）
        current += 1000;
        const second = await recommend.refresh({ force: true });
        expect(detailCalls).toBe(14);
        expect(second.candidateCount).toBe(14);

        // 已完成一轮：普通刷新在新快照新鲜期内直接命中缓存，不发网络
        current += 1000;
        await recommend.refresh();
        expect(detailCalls).toBe(14);

        // 换一批：清探索位后再 force，开新一轮（从第 0 片重新扫）
        recommend.clearCache();
        current += 1000;
        const third = await recommend.refresh({ force: true });
        expect(detailCalls).toBe(26);
        expect(third.candidateCount).toBe(14);
        expect(recommend.getSnapshot()?.generatedAt).toBe(current);
    });

    test('force 续扫后候选数与快照同步增长', async () => {
        cells.clear();
        let current = 2_000_000_000_000;
        const tops = Array.from({ length: 20 }, (_, i) => ({
            platform: 'agg',
            id: `t${String(i).padStart(2, '0')}`,
            title: `榜单${i}`,
        }));
        const plugin = makePlugin({
            getTopLists: async () => [{ title: '平台', data: tops }],
            getTopListDetail: async item => ({
                musicList: [
                    track(`song-${item.id}-a`),
                    track(`song-${item.id}-b`),
                ],
            }),
        });
        const recommend = new Recommend({
            getHistory: () => [],
            getFavorite: () => [],
            getLocalPlaylists: () => [],
            loadLocalPlaylist: async () => null,
            getEnabledPlugins: () => [plugin],
            subscribePlaybackStarted: () => () => {},
            subscribeCurrentMusic: () => () => {},
            subscribePlaybackState: () => () => {},
            subscribeProgress: () => () => {},
            now: () => current,
        });
        // 首片 12 个榜单 × 2 首 = 24 首；再 force 续扫剩下 8 个榜单 → 40 首
        const first = await recommend.refresh();
        expect(first.candidateCount).toBe(24);
        current += 1000;
        const second = await recommend.refresh({ force: true });
        expect(second.candidateCount).toBe(40);
        expect(recommend.getSnapshot()?.candidateCount).toBe(40);
    });
});
