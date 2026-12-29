jest.mock('@/infra/storage', () => ({
    getOrCreateMMKV: () => ({}),
    getObject: (_mmkv: unknown, key: string) => mockCells().get(key),
    setObject: (_mmkv: unknown, key: string, value: unknown) =>
        mockSetObject(key, value),
}));

import { createEmptyStats } from './data';

import { PlayStats } from '.';

import type { PlaybackStatsDeps } from './types';
import type { MusicItem } from '@/types';

const cells = new Map<string, unknown>();
const setObjectSpy = jest.fn((key: string, value: unknown) => {
    cells.set(key, value);
    return true;
});
const mockCells = () => cells;
const mockSetObject = (key: string, value: unknown) => setObjectSpy(key, value);

function song(id: string): MusicItem {
    return {
        platform: 'demo',
        id,
        title: `Song ${id}`,
        artist: 'Artist',
        album: 'Album',
        artwork: '',
        duration: 200,
    };
}

type Listener<T> = (value: T) => void;

function createHarness() {
    const started = new Set<Listener<MusicItem>>();
    const current = new Set<Listener<MusicItem | null>>();
    const states = new Set<Listener<string>>();
    const progresses = new Set<(position: number, duration: number) => void>();
    let clock = 1_000_000;
    const deps: PlaybackStatsDeps = {
        subscribePlaybackStarted: cb => {
            started.add(cb);
            return () => started.delete(cb);
        },
        subscribeCurrentMusic: cb => {
            current.add(cb);
            return () => current.delete(cb);
        },
        subscribePlaybackState: cb => {
            states.add(cb);
            return () => states.delete(cb);
        },
        subscribeProgress: cb => {
            progresses.add(cb);
            return () => progresses.delete(cb);
        },
        now: () => clock,
    };
    return {
        deps,
        advance(ms: number) {
            clock += ms;
        },
        emitStart: (item: MusicItem) => started.forEach(cb => cb(item)),
        emitCurrent: (item: MusicItem | null) =>
            current.forEach(cb => cb(item)),
        emitState: (state: string) => states.forEach(cb => cb(state)),
        emitProgress: (position: number, duration = 0) =>
            progresses.forEach(cb => cb(position, duration)),
    };
}

const AT = new Date(2026, 11, 29, 20, 30).getTime();

beforeEach(() => {
    cells.clear();
    setObjectSpy.mockClear();
});

describe('PlayStats', () => {
    it('低于 5 秒或非法时长不记；有效收听写入快照并落盘', () => {
        const stats = new PlayStats(createHarness().deps);
        stats.record(song('a'), 4.9, AT);
        stats.record(song('a'), Number.NaN, AT);
        expect(stats.getStats()).toEqual(createEmptyStats());
        expect(setObjectSpy).not.toHaveBeenCalled();

        stats.record(song('a'), 5, AT);
        const snap = stats.getStats();
        expect(snap.totals).toEqual({ plays: 1, seconds: 5 });
        expect(snap.days['2026-12-29']!.hours[20]).toBe(1);
        expect(setObjectSpy).toHaveBeenCalledTimes(1);
        expect(setObjectSpy.mock.calls[0]?.[0]).toBe('stats');
        expect(cells.get('stats')).toEqual(snap);
    });

    it('单次收听封顶 6 小时', () => {
        const stats = new PlayStats(createHarness().deps);
        stats.record(song('a'), 999_999, AT);
        expect(stats.getStats().totals.seconds).toBe(6 * 60 * 60);
    });

    it('重启后从盘上恢复；损坏数据降级为空统计', () => {
        const first = new PlayStats(createHarness().deps);
        first.record(song('a'), 30, AT);
        first.record(song('b'), 40, AT + 24 * 3600 * 1000);

        const second = new PlayStats(createHarness().deps);
        expect(second.getStats().totals).toEqual({ plays: 2, seconds: 70 });
        expect(Object.keys(second.getStats().days)).toHaveLength(2);

        cells.set('stats', { version: 999 });
        const broken = new PlayStats(createHarness().deps);
        expect(broken.getStats()).toEqual(createEmptyStats());
    });

    it('clear 后清空内存与盘上数据', () => {
        const stats = new PlayStats(createHarness().deps);
        stats.record(song('a'), 30, AT);
        stats.clear();
        expect(stats.getStats()).toEqual(createEmptyStats());
        expect(cells.get('stats')).toEqual(createEmptyStats());
    });

    it('start 挂接播放事件：切歌 / 停止时按实际进度结算；stop 后不再采集', () => {
        const h = createHarness();
        const stats = new PlayStats(h.deps);
        stats.start();
        stats.start(); // 幂等

        h.emitStart(song('a'));
        h.advance(1000);
        h.emitProgress(12);
        h.advance(1000);
        h.emitProgress(33, 200);
        h.emitStart(song('b')); // 切歌结算 a
        h.emitProgress(8);
        h.emitState('stopped'); // 结算 b

        const snap = stats.getStats();
        expect(snap.totals).toEqual({ plays: 2, seconds: 41 });
        expect(snap.tracks[JSON.stringify(['demo', 'a'])]!.plays).toBe(1);
        expect(snap.tracks[JSON.stringify(['demo', 'b'])]!.plays).toBe(1);

        stats.stop();
        h.emitStart(song('c'));
        h.emitProgress(20);
        h.emitState('stopped');
        expect(stats.getStats().totals.plays).toBe(2);
    });
});
