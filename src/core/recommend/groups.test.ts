import { collectCandidates, mergeCandidates } from './candidates';
import { generateRankings } from './engine';
import { buildProfile } from './profile';

import type { Candidate, PluginPort } from './types';
import type { MusicItem, PlaylistItemBase } from '@/types';

const now = 1_800_000_000_000;

function track(id: string, platform = 'agg'): MusicItem {
    return {
        platform,
        id,
        title: `歌名 ${id}`,
        artist: `歌手 ${id}`,
        album: `专辑 ${id}`,
        artwork: '',
        duration: 200,
    };
}

function candidate(item: MusicItem, extra: Partial<Candidate> = {}): Candidate {
    return { item, origin: 'topList', occurrences: 1, ...extra };
}

function makePlugin() {
    const topIds = {
        QQ音乐: ['q1', 'q2', 'q3'],
        网易云: ['w1', 'w2', 'w3'],
    };
    const calledTopIds: string[] = [];
    const calledTagIds: string[] = [];
    const pickedPlaylistIds: string[] = [];
    const top = (id: string): PlaylistItemBase =>
        ({ platform: 'agg', id, title: `榜单${id}` } as PlaylistItemBase);
    const plugin: PluginPort = {
        platform: 'agg',
        supportedMethods: new Set([
            'getTopLists',
            'getTopListDetail',
            'getRecommendPlaylistTags',
            'getRecommendPlaylistsByTag',
            'getPlaylistInfo',
        ]),
        methods: {
            getTopLists: async () => [
                { title: 'QQ音乐', data: topIds.QQ音乐.map(top) },
                { title: '网易云', data: topIds.网易云.map(top) },
            ],
            getTopListDetail: async item => {
                calledTopIds.push(item.id ?? '');
                return { musicList: [track(`song-${item.id}`, 'agg')] };
            },
            getRecommendPlaylistTags: async () => ({
                pinned: [{ id: 'p0', title: '热门' }],
                data: [
                    {
                        title: 'QQ音乐',
                        data: [
                            { id: 'qq-t1', title: '流行' },
                            { id: 'qq-t2', title: '摇滚' },
                            { id: 'qq-t3', title: '民谣' },
                        ],
                    },
                    {
                        title: '网易云',
                        data: [
                            { id: 'wy-t1', title: '流行' },
                            { id: 'wy-t2', title: '摇滚' },
                            { id: 'wy-t3', title: '民谣' },
                        ],
                    },
                ],
            }),
            getRecommendPlaylistsByTag: async tag => {
                calledTagIds.push(tag.id);
                // 每个分类两张歌单：第 0 轮取第 0 张、第 1 轮取第 1 张
                return {
                    data: [`${tag.id}#0`, `${tag.id}#1`].map(suffix => ({
                        platform: 'agg',
                        id: `pl-${suffix}`,
                        title: `歌单${suffix}`,
                    })),
                };
            },
            getPlaylistInfo: async pl => {
                pickedPlaylistIds.push(pl.id ?? '');
                return { musicList: [track(`song-${pl.id}`, 'agg')] };
            },
        },
    };
    return { plugin, calledTopIds, calledTagIds, pickedPlaylistIds };
}

describe('recommend/聚合插件多平台分组', () => {
    test('候选合并按来源轮询输出：单分组限额 400、两组交替，先到的不把后到的整批挤掉', () => {
        const make = (group: string, prefix: string) =>
            Array.from({ length: 500 }, (_, i) =>
                candidate(track(`${prefix}${i}`), { group }),
            );
        const merged = mergeCandidates([make('A', 'a'), make('B', 'b')]);
        // 每个分组最多 400 首；A/B 交替出现
        expect(merged.filter(c => c.group === 'A')).toHaveLength(400);
        expect(merged.filter(c => c.group === 'B')).toHaveLength(400);
        expect(merged[0]?.group).toBe('A');
        expect(merged[1]?.group).toBe('B');
        expect(merged[2]?.group).toBe('A');
    });

    test('同一分组内多个来源按来源轮询，每个来源都分到名额', () => {
        const mk = (sourceId: string, prefix: string) =>
            Array.from({ length: 10 }, (_, i) =>
                candidate(track(`${prefix}${i}`), {
                    group: 'A',
                    sourceId,
                    sourceIds: [sourceId],
                }),
            );
        const merged = mergeCandidates([mk('s1', 'a'), mk('s2', 'b')]);
        expect(merged.filter(c => c.sourceId === 's1')).toHaveLength(10);
        expect(merged.filter(c => c.sourceId === 's2')).toHaveLength(10);
        // 来自两个来源的歌交替输出，而不是先放完整个 s1
        expect(merged[0]?.sourceId).toBe('s1');
        expect(merged[1]?.sourceId).toBe('s2');
        expect(merged[2]?.sourceId).toBe('s1');
    });

    test('全量来源分片扫描：首片抓 12 个来源，次片续扫同一轮并保留旧候选', async () => {
        const { plugin, calledTopIds, calledTagIds, pickedPlaylistIds } =
            makePlugin();
        const base = {
            history: [],
            favorite: [],
            localPlaylists: [],
            loadLocalPlaylist: async () => null,
            plugins: [plugin],
            now,
        };
        const cache: { round?: number; sources?: unknown[] } = {};

        // 共 6 个榜单 + 7 个推荐分类 = 13 个来源 → 2 片（每片 12 个）
        const pool1 = await collectCandidates({ ...base, sweepCache: cache as never });
        expect(pool1.sweep?.totalSources).toBe(13);
        expect(pool1.sweep?.totalChunks).toBe(2);
        expect(pool1.sweep?.cursor).toBe(1);
        expect(pool1.sweep?.round).toBe(0);
        expect(pool1.sweep?.doneAt).toBeUndefined();
        // 榜单在前 6 个名额（按分组标题稳定排序），推荐分类补满 12 个
        expect(pool1.sweep?.totalSources).toBe(13);
        expect(calledTopIds).toEqual(['q1', 'q2', 'q3', 'w1', 'w2', 'w3']);
        expect(calledTagIds).toEqual([
            'qq-t1',
            'qq-t2',
            'qq-t3',
            'p0',
            'wy-t1',
            'wy-t2',
        ]);
        expect(pickedPlaylistIds.every(id => id.endsWith('#0'))).toBe(true);
        const topSources = (pool1.sources ?? []).filter(
            s => s.kind === 'topList',
        );
        expect(topSources.map(s => s.group)).toEqual([
            'QQ音乐',
            'QQ音乐',
            'QQ音乐',
            '网易云',
            '网易云',
            '网易云',
        ]);
        const recGroups = new Set(
            (pool1.sources ?? [])
                .filter(s => s.kind === 'recommend')
                .map(s => s.group),
        );
        expect(recGroups.has('QQ音乐')).toBe(true);
        expect(recGroups.has('网易云')).toBe(true);
        expect(recGroups.has('pinned')).toBe(true);
        expect(pool1.candidates).toHaveLength(12);

        // 第二片：续扫当前轮，不重抓目录与已完成的榜单，旧候选继续保留
        calledTopIds.length = 0;
        calledTagIds.length = 0;
        const pool2 = await collectCandidates({
            ...base,
            now: now + 1000,
            previous: pool1,
            sweepCache: cache as never,
        });
        expect(calledTopIds).toEqual([]);
        expect(calledTagIds).toEqual(['wy-t3']);
        expect(pool2.sweep?.round).toBe(0);
        expect(pool2.sweep?.cursor).toBe(2);
        expect(pool2.sweep?.doneAt).toBe(now + 1000);
        expect(pool2.sweep?.startedAt).toBe(now);
        // 13 个来源的歌都在，旧候选没被丢掉
        expect(pool2.candidates).toHaveLength(13);
        expect(pool2.sources?.some(s => s.id.includes(':top:QQ音乐:q1'))).toBe(
            true,
        );
        expect(pool2.sources?.some(s => s.title === '歌单wy-t3#0')).toBe(true);

        // 第三轮：换下一张分类歌单，round + 1，从第 0 片重新扫
        pickedPlaylistIds.length = 0;
        const pool3 = await collectCandidates({
            ...base,
            now: now + 2000,
            previous: pool2,
            sweepCache: cache as never,
        });
        expect(pool3.sweep?.round).toBe(1);
        expect(pool3.sweep?.cursor).toBe(1);
        expect(pickedPlaylistIds.length).toBeGreaterThan(0);
        expect(pickedPlaylistIds.every(id => id.endsWith('#1'))).toBe(true);
    });

    test('旧版无扫描进度的缓存不沿用旧插件候选，从第 0 轮开始', async () => {
        const { plugin } = makePlugin();
        const legacy = {
            generatedAt: now - 60_000,
            candidates: [
                candidate(track('legacy-1'), {
                    sourceId: 'agg:old',
                    sourceIds: ['agg:old'],
                }),
            ],
            playlists: [],
            sources: [],
            sourceCount: 1,
            pluginCount: 1,
        };
        const pool = await collectCandidates({
            history: [],
            favorite: [],
            localPlaylists: [],
            loadLocalPlaylist: async () => null,
            plugins: [plugin],
            now,
            previous: legacy,
        });
        expect(pool.sweep?.round).toBe(0);
        expect(pool.candidates.some(c => c.item.id === 'legacy-1')).toBe(false);
    });

    test('输出端按子平台均衡：同一平台不会把结果占满', () => {
        const profile = buildProfile({
            history: [],
            favorite: [],
            feedback: [],
            now,
        });
        const candidates: Candidate[] = [
            ...Array.from({ length: 20 }, (_, i) =>
                candidate(track(`a${i}`), { group: 'A' }),
            ),
            ...Array.from({ length: 10 }, (_, i) =>
                candidate(track(`b${i}`), { group: 'B' }),
            ),
        ];
        const ranked = generateRankings({
            profile,
            candidates,
            playlists: [],
            now,
            limit: 10,
        });
        const fromA = ranked.filter(rec => rec.item.id.startsWith('a')).length;
        const fromB = ranked.filter(rec => rec.item.id.startsWith('b')).length;
        expect(fromB).toBeGreaterThan(0);
        expect(fromA).toBeLessThan(10);
    });
});
