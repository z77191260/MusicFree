import {
    clearTagStore,
    getStoredTags,
    getTagStoreSize,
    learnTagsFromPool,
    resetTagStoreCacheForTest,
} from './tagStore';

import type { Candidate, CandidateSource } from './types';
import type { MusicItem } from '@/types';

const cells = new Map<string, unknown>();
const mockCells = () => cells;
const mockSetObject = (key: string, value: unknown) => {
    cells.set(key, value);
    return true;
};
jest.mock('@/infra/storage', () => ({
    getOrCreateMMKV: () => ({}),
    getObject: (_s: unknown, key: string) => mockCells().get(key),
    setObject: (_s: unknown, key: string, value: unknown) =>
        mockSetObject(key, value),
}));

function track(
    id: string,
    title: string,
    artist: string,
    platform = 'test',
): MusicItem {
    return {
        platform,
        id,
        title,
        artist,
        album: '专辑-' + id,
        artwork: '',
        duration: 200,
    };
}

function candidate(item: MusicItem, sourceId?: string): Candidate {
    return {
        item,
        origin: 'recommend',
        occurrences: 1,
        ...(sourceId ? { sourceId, sourceIds: [sourceId] } : {}),
    };
}

const source: CandidateSource = {
    id: 's:pop',
    kind: 'recommend',
    platform: 'test',
    tags: ['华语流行', '网络'],
};

beforeEach(() => {
    cells.clear();
    resetTagStoreCacheForTest();
});

describe('recommend/tagStore 持久歌曲标签字典', () => {
    test('学习来源分类标签：噪声丢弃、跨平台同曲可查、权重折算 0.85', () => {
        const learned = learnTagsFromPool(
            [candidate(track('a', '晴天', '周杰伦'), 's:pop')],
            [source],
        );
        expect(learned).toBe(1);
        expect(getTagStoreSize()).toBe(1);
        const stored = getStoredTags(track('other', '晴天', '周杰伦', 'qq'));
        expect(stored).toBeDefined();
        expect(stored?.get('华语')).toBeCloseTo(0.85, 2);
        expect(stored?.get('流行')).toBeCloseTo(0.85, 2);
        expect(stored?.has('网络')).toBe(false);
        expect(getStoredTags(track('x', '别的歌', '别人'))).toBeUndefined();
    });

    test('曲目自带 tags 也会入字典（舞曲归并为电子）', () => {
        const item: MusicItem = {
            ...track('b', 'Fade', 'DJ'),
            tags: ['舞曲'],
        };
        expect(learnTagsFromPool([candidate(item)], [])).toBe(1);
        const stored = getStoredTags(item);
        expect(stored?.get('电子')).toBeCloseTo(0.9 * 0.85, 2);
    });

    test('落盘后可跨会话重读，清空后归零', () => {
        learnTagsFromPool(
            [candidate(track('a', '晴天', '周杰伦'), 's:pop')],
            [source],
        );
        resetTagStoreCacheForTest();
        expect(getStoredTags(track('a', '晴天', '周杰伦'))?.get('流行')).toBeCloseTo(
            0.85,
            2,
        );
        clearTagStore();
        expect(getTagStoreSize()).toBe(0);
        expect(getStoredTags(track('a', '晴天', '周杰伦'))).toBeUndefined();
    });

    test('同一首歌多次学习时标签取并集且权重取大', () => {
        learnTagsFromPool(
            [candidate(track('a', '晴天', '周杰伦'), 's:pop')],
            [source],
        );
        const rock: CandidateSource = {
            id: 's:rock',
            kind: 'recommend',
            platform: 'test',
            tags: ['摇滚'],
        };
        learnTagsFromPool(
            [candidate(track('a', '晴天', '周杰伦'), 's:rock')],
            [rock],
        );
        const stored = getStoredTags(track('a', '晴天', '周杰伦'));
        expect(stored?.get('流行')).toBeCloseTo(0.85, 2);
        expect(stored?.get('摇滚')).toBeCloseTo(0.85, 2);
    });
});
