import {
    addRecommendationQueueKeys,
    isRecommendationQueue,
    markRecommendationQueue,
    pickFeedWindow,
} from './feedQueue';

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

const item = (id: string): MusicItem =>
    ({ platform: 'test', id, title: id } as MusicItem);

beforeEach(() => {
    cells.clear();
    // 模块内缓存清掉：用空队列标记重置为当前空集合再按用例 mark
    markRecommendationQueue([]);
});

describe('推荐队列标识', () => {
    it('标记过的队列按半数命中识别，纯歌单队列不识别', () => {
        const feed = [item('a'), item('b'), item('c'), item('d')];
        markRecommendationQueue(feed);

        expect(isRecommendationQueue(feed)).toBe(true);
        expect(isRecommendationQueue(feed.slice(0, 2))).toBe(true);
        expect(
            isRecommendationQueue([
                item('a'),
                item('x'),
                item('y'),
                item('z'),
            ]),
        ).toBe(false);
        expect(isRecommendationQueue([])).toBe(false);
    });

    it('追加新歌后并入同一推荐队列标识', () => {
        markRecommendationQueue([item('a'), item('b')]);
        addRecommendationQueueKeys([item('c'), item('d')]);

        expect(
            isRecommendationQueue([
                item('a'),
                item('b'),
                item('c'),
                item('d'),
            ]),
        ).toBe(true);
    });
});

describe('pickFeedWindow', () => {
    const list = ['a', 'b', 'c', 'd', 'e'].map(item);

    it('从指定曲起播并环形取满窗口', () => {
        expect(pickFeedWindow(list, 3, 4).map(i => i.id)).toEqual([
            'd',
            'e',
            'a',
            'b',
        ]);
        expect(pickFeedWindow(list, 0, 10).map(i => i.id)).toEqual([
            'a',
            'b',
            'c',
            'd',
            'e',
        ]);
    });

    it('空列表返回空数组', () => {
        expect(pickFeedWindow([], 0, 10)).toEqual([]);
    });
});
