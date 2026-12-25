import { mergeCandidates, slimMusicItem, collectCandidates } from './candidates';
import {
    cleanItemTags,
    expandTag,
    strongTitleTags,
    tagDimensionOf,
    tagWeightFactor,
    titleTagsOf,
} from './features';
import { buildTagIndex, tagSimilarity } from './similarity';

import type { Candidate, CandidateSource, PluginPort } from './types';
import type { MusicItem } from '@/types';

function track(
    id: string,
    title: string,
    artist: string,
    album = '专辑-' + id,
    platform = 'test',
): MusicItem {
    return { platform, id, title, artist, album, artwork: '', duration: 200 };
}

function candidate(item: MusicItem, extra: Partial<Candidate> = {}): Candidate {
    return { item, origin: 'recommend', occurrences: 1, ...extra };
}

describe('recommend/features 标签维度与清洗', () => {
    test('按维度区分曲风 / 语种 / 情绪 / 场景 / 泛词', () => {
        expect(tagDimensionOf('流行')).toBe('genre');
        expect(tagDimensionOf('华语')).toBe('language');
        expect(tagDimensionOf('治愈')).toBe('mood');
        expect(tagDimensionOf('夜晚')).toBe('scene');
        expect(tagDimensionOf('钢琴')).toBe('other');
        expect(tagDimensionOf('金曲')).toBe('noise');
        expect(tagDimensionOf('经典老歌')).toBe('noise');
        expect(tagDimensionOf('怀旧金曲')).toBe('noise');
        expect(tagWeightFactor('摇滚')).toBe(1);
        expect(tagWeightFactor('治愈')).toBe(0.6);
        expect(tagWeightFactor('夜晚')).toBe(0.4);
        expect(tagWeightFactor('钢琴')).toBe(0.5);
        expect(tagWeightFactor('网络')).toBe(0);
    });

    test('舞曲归并到电子；营销词不再从标题混进标签', () => {
        expect(expandTag('舞曲')).toEqual(['电子']);
        expect(expandTag('Disco')).toEqual(['电子']);
        expect(titleTagsOf('华语流行｜治愈系｜2024 每日更新')).toEqual([
            '华语流行',
            '治愈系',
        ]);
        expect(titleTagsOf('经典老歌｜怀旧金曲｜神曲')).toEqual([]);
    });

    test('标题里只把曲风 / 语种升级为强标签，品牌词与情绪词不升级', () => {
        expect(strongTitleTags('摇滚精选')).toEqual(['摇滚']);
        expect(strongTitleTags('华语流行｜治愈系')).toEqual(['华语', '流行']);
        expect(strongTitleTags('飙升榜')).toEqual([]);
        expect(strongTitleTags('抖音热歌2024')).toEqual([]);
        expect(strongTitleTags(undefined)).toEqual([]);
    });

    test('曲目自带 tags 清洗：去空、去重、限量', () => {
        expect(cleanItemTags([' 流行 ', '', 123, '流行', '摇滚'])).toEqual([
            '流行',
            '摇滚',
        ]);
        expect(cleanItemTags('流行')).toEqual([]);
        expect(
            cleanItemTags(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']),
        ).toHaveLength(6);
    });
});

describe('recommend/similarity 维度权重与兜底', () => {
    test('泛词标签丢出相似度；场景标签权重低于曲风 / 语种', () => {
        const a = track('a', 'A', 'A1');
        const b = track('b', 'B', 'B1');
        const sources: CandidateSource[] = [
            {
                id: 's:a',
                kind: 'recommend',
                platform: 'test',
                tags: ['网络', '流行', '夜晚'],
            },
            {
                id: 's:b',
                kind: 'recommend',
                platform: 'test',
                tags: ['流行'],
            },
        ];
        const index = buildTagIndex(
            [
                candidate(a, { sourceId: 's:a', sourceIds: ['s:a'] }),
                candidate(b, { sourceId: 's:b', sourceIds: ['s:b'] }),
            ],
            sources,
        );
        const tagsA = index.tagWeightsOf(a);
        expect(tagsA.has('网络')).toBe(false);
        expect(tagsA.get('流行')).toBe(1);
        expect(tagsA.get('夜晚')).toBe(0.4);
        // 只有「流行」是强共享维度，仍有较高相似度，但不会被「网络」这类泛词拉满
        expect(tagSimilarity(index, a, b)).toBeGreaterThan(0.5);
        expect(tagSimilarity(index, a, b)).toBeLessThan(1);
    });

    test('曲目自带 tags 直接生效，无需来源标签', () => {
        const a: MusicItem = { ...track('a', 'A', 'A1'), tags: ['民谣'] };
        const b: MusicItem = { ...track('b', 'B', 'B1'), tags: ['民谣'] };
        const c = track('c', 'C', 'C1');
        const index = buildTagIndex(
            [candidate(a), candidate(b), candidate(c)],
            [],
        );
        expect(index.tagWeightsOf(a).get('民谣')).toBe(0.9);
        expect(tagSimilarity(index, a, b)).toBeGreaterThan(0.5);
        expect(tagSimilarity(index, a, c)).toBe(0);
    });

    test('历史字典兜底：当前池里没有直接标签的种子可借到历史标签', () => {
        const seed = track('seed', '稻香', '周杰伦');
        const rock = track('r', 'Rock Song', 'Band');
        const pop = track('p', 'Pop Song', 'Singer');
        const sources: CandidateSource[] = [
            {
                id: 's:rock',
                kind: 'recommend',
                platform: 'test',
                tags: ['摇滚'],
            },
            {
                id: 's:pop',
                kind: 'recommend',
                platform: 'test',
                tags: ['华语流行'],
            },
        ];
        const lookup = (item: MusicItem) =>
            item.id === 'seed'
                ? new Map<string, number>([['摇滚', 0.85]])
                : undefined;
        const index = buildTagIndex(
            [
                candidate(rock, {
                    sourceId: 's:rock',
                    sourceIds: ['s:rock'],
                }),
                candidate(pop, { sourceId: 's:pop', sourceIds: ['s:pop'] }),
            ],
            sources,
            lookup,
        );
        expect(index.tagWeightsOf(seed).get('摇滚')).toBe(0.85);
        expect(tagSimilarity(index, seed, rock)).toBeGreaterThan(0.5);
        expect(tagSimilarity(index, seed, pop)).toBe(0);
    });
});

describe('recommend/candidates 来源标签下沉与字段保留', () => {
    test('slimMusicItem 保留合法 tags，丢弃非法值；合并候选时标签取并集', () => {
        const withTags: MusicItem = {
            ...track('a', 'A', 'A1'),
            tags: ['流行', '', '流行', '摇滚'],
        };
        expect(slimMusicItem(withTags).tags).toEqual(['流行', '摇滚']);
        expect(slimMusicItem(track('b', 'B', 'B1')).tags).toBeUndefined();

        const merged = mergeCandidates([
            [candidate(track('a', 'A', 'A1'))],
            [
                candidate({
                    ...track('a', 'A', 'A1'),
                    tags: ['摇滚', '民谣'],
                }),
            ],
        ]);
        expect(merged[0]?.item.tags).toEqual(['摇滚', '民谣']);
    });

    test('本地歌单与榜单标题里的曲风词写入来源 tags', async () => {
        const topItem = {
            platform: 'test',
            id: 't1',
            title: '摇滚榜',
        };
        const plugin: PluginPort = {
            platform: 'test',
            supportedMethods: new Set(['getTopLists', 'getTopListDetail']),
            methods: {
                getTopLists: async () => [{ title: '榜单', data: [topItem] }],
                getTopListDetail: async () => ({
                    musicList: [track('t1', 'Track', 'Artist')],
                }),
                getRecommendPlaylistTags: async () => ({ data: [] }),
                getRecommendPlaylistsByTag: async () => ({ data: [] }),
                getPlaylistInfo: async () => ({ musicList: [] }),
            },
        };
        const pool = await collectCandidates({
            history: [],
            favorite: [],
            localPlaylists: [{ id: 'lp1', title: '华语民谣合集' }],
            loadLocalPlaylist: async () => ({
                musicList: [track('l1', 'Local', 'LocalArtist')],
            }),
            plugins: [plugin],
            now: 1_800_000_000_000,
        });
        const top = pool.sources?.find(s => s.kind === 'topList');
        const local = pool.sources?.find(s => s.kind === 'playlist');
        expect(top?.tags).toEqual(['摇滚']);
        expect(local?.tags).toEqual(['华语', '民谣']);
    });
});
