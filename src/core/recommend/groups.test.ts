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

describe('recommend/聚合插件多平台分组', () => {
    test('候选合并按分组交错输出，单分组限额、总池随分组数放大', () => {
        const make = (group: string, prefix: string) =>
            Array.from({ length: 250 }, (_, i) =>
                candidate(track(`${prefix}${i}`), { group }),
            );
        const merged = mergeCandidates([make('A', 'a'), make('B', 'b')]);
        // 每个分组最多 200 首；A/B 交替出现，先到的不把后到的整批挤掉
        expect(merged.filter(c => c.group === 'A')).toHaveLength(200);
        expect(merged.filter(c => c.group === 'B')).toHaveLength(200);
        expect(merged[0]?.group).toBe('A');
        expect(merged[1]?.group).toBe('B');
        expect(merged[2]?.group).toBe('A');
    });

    test('聚合插件榜单与推荐分类都按分组轮流取样，每个子平台都有来源与候选', async () => {
        const topIds = {
            QQ音乐: ['q1', 'q2', 'q3'],
            网易云: ['w1', 'w2', 'w3'],
        };
        const calledTopIds: string[] = [];
        const calledTagIds: string[] = [];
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
                    {
                        title: 'QQ音乐',
                        data: topIds.QQ音乐.map(top),
                    },
                    {
                        title: '网易云',
                        data: topIds.网易云.map(top),
                    },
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
                    return {
                        data: [
                            {
                                platform: 'agg',
                                id: `pl-${tag.id}`,
                                title: `歌单${tag.id}`,
                            },
                        ],
                    };
                },
                getPlaylistInfo: async pl => ({
                    musicList: [track(`song-${pl.id}`, 'agg')],
                }),
            },
        };

        const pool = await collectCandidates({
            history: [],
            favorite: [],
            localPlaylists: [],
            loadLocalPlaylist: async () => null,
            plugins: [plugin],
            now,
        });

        // 榜单：4 个名额分给两个分组，而不是第一个分组的前 3 个
        const topSources = (pool.sources ?? []).filter(
            s => s.kind === 'topList',
        );
        expect(topSources.map(s => s.group)).toEqual([
            'QQ音乐',
            '网易云',
            'QQ音乐',
            '网易云',
        ]);
        expect(calledTopIds).toEqual(['q1', 'w1', 'q2', 'w2']);

        // 推荐分类：3 个名额覆盖两个子平台分组（以及 pinned 桶）
        const recommendSources = (pool.sources ?? []).filter(
            s => s.kind === 'recommend',
        );
        const recGroups = new Set(recommendSources.map(s => s.group));
        expect(recGroups.has('QQ音乐')).toBe(true);
        expect(recGroups.has('网易云')).toBe(true);
        expect(calledTagIds).toHaveLength(3);

        // 候选里两个子平台的歌都在，且带上了各自分组
        const groups = new Set(pool.candidates.map(c => c.group));
        expect(groups.has('QQ音乐')).toBe(true);
        expect(groups.has('网易云')).toBe(true);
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
