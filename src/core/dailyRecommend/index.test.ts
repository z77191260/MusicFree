import { DailyRecommend } from '.';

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

const song = (id: string): MusicItem =>
    ({ platform: 'test', id, title: id } as MusicItem);

describe('DailyRecommend', () => {
    beforeEach(() => {
        cells.clear();
        jest.useRealTimers();
    });
    afterEach(() => {
        jest.useRealTimers();
    });

    it('生成 30 首并持久化；当天重复刷新不重新拉候选', async () => {
        const candidates = Array.from({ length: 40 }, (_, i) => song(`c${i}`));
        const loadCandidates = jest.fn(async () => candidates);
        const daily = new DailyRecommend({
            loadCandidates,
            now: () => new Date(2026, 11, 25, 10, 0, 0).getTime(),
        });

        await daily.refresh();

        const snap = daily.getSnapshot();
        expect(snap.dateKey).toBe('2026-12-25');
        expect(snap.items).toHaveLength(30);
        expect(cells.get('state.v1')).toMatchObject({
            dateKey: '2026-12-25',
        });
        expect(loadCandidates).toHaveBeenCalledTimes(1);

        await daily.refresh();
        expect(loadCandidates).toHaveBeenCalledTimes(1);

        await daily.refresh(true);
        expect(loadCandidates).toHaveBeenCalledTimes(2);
    });

    it('当天已有缓存时直接复用，不再拉候选', async () => {
        const cached = Array.from({ length: 30 }, (_, i) => song(`old${i}`));
        cells.set('state.v1', {
            dateKey: '2026-12-25',
            items: cached,
            generatedAt: 1,
        });
        const loadCandidates = jest.fn(async () => []);
        const daily = new DailyRecommend({
            loadCandidates,
            now: () => new Date(2026, 11, 25, 10, 0, 0).getTime(),
        });

        expect(daily.getSnapshot().items).toHaveLength(30);
        await daily.refresh();

        expect(loadCandidates).not.toHaveBeenCalled();
    });

    it('候选不足 30 首时用历史 / 收藏 / 候选池兜底补齐', async () => {
        const daily = new DailyRecommend({
            loadCandidates: async () => [song('c0'), song('c1')],
            getFallbackItems: () => [song('h0'), song('f0')],
            takeFromPool: (_keys, limit) =>
                Array.from({ length: limit }, (_, i) => song(`p${i}`)),
            now: () => new Date(2026, 11, 25, 10, 0, 0).getTime(),
        });

        await daily.refresh();

        expect(daily.getSnapshot().items).toHaveLength(30);
        const ids = new Set(daily.getSnapshot().items.map(i => i.id));
        expect(ids.has('c0')).toBe(true);
        expect(ids.has('h0')).toBe(true);
        expect(ids.has('p0')).toBe(true);
    });

    it('跨零点定时重新生成新一天歌单', async () => {
        jest.useFakeTimers();
        jest.setSystemTime(new Date(2026, 11, 25, 23, 59, 50));
        const candidates = Array.from({ length: 40 }, (_, i) => song(`c${i}`));
        const loadCandidates = jest.fn(async () => candidates);
        const daily = new DailyRecommend({
            loadCandidates,
            now: () => Date.now(),
        });
        daily.setup();
        await Promise.resolve();
        await Promise.resolve();
        expect(daily.getSnapshot().dateKey).toBe('2026-12-25');
        expect(daily.getSnapshot().items).toHaveLength(30);

        jest.setSystemTime(new Date(2026, 11, 26, 0, 0, 1));
        jest.advanceTimersByTime(12_000);
        await Promise.resolve();
        await Promise.resolve();

        expect(loadCandidates).toHaveBeenCalledTimes(2);
        expect(daily.getSnapshot().dateKey).toBe('2026-12-26');
        daily.dispose();
    });
});
