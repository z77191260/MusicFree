import { attachPlayStatsTracker } from './logger';

import type { PlayStatsTrackerDeps } from './logger';
import type { MusicItem } from '@/types';

function song(id: string, duration = 200): MusicItem {
    return {
        platform: 'demo',
        id,
        title: `Song ${id}`,
        artist: 'Artist',
        album: '',
        artwork: '',
        duration,
    };
}

type Listener<T> = (value: T) => void;

function createHarness() {
    const started = new Set<Listener<MusicItem>>();
    const current = new Set<Listener<MusicItem | null>>();
    const states = new Set<Listener<string>>();
    const progresses = new Set<(position: number, duration: number) => void>();
    const records: { item: MusicItem; seconds: number; at: number }[] = [];
    let clock = 1_000_000;
    let failRecord = false;

    const deps: PlayStatsTrackerDeps = {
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
        recordPlay: (item, seconds, at) => {
            if (failRecord) {
                throw new Error('disk full');
            }
            records.push({ item, seconds, at });
        },
    };

    return {
        deps,
        records,
        advance(ms: number) {
            clock += ms;
        },
        setFail(fail: boolean) {
            failRecord = fail;
        },
        emitStart(item: MusicItem) {
            started.forEach(cb => cb(item));
        },
        emitCurrent(item: MusicItem | null) {
            current.forEach(cb => cb(item));
        },
        emitState(state: string) {
            states.forEach(cb => cb(state));
        },
        emitProgress(position: number, duration = 0) {
            progresses.forEach(cb => cb(position, duration));
        },
    };
}

describe('attachPlayStatsTracker', () => {
    it('按进度最大值结算收听秒数，停止时落一条记录', () => {
        const h = createHarness();
        const detach = attachPlayStatsTracker(h.deps);
        h.emitStart(song('a'));
        h.emitProgress(10);
        h.emitProgress(30.4, 200);
        h.emitProgress(25); // 回退不减少已到达的最大位置
        h.advance(5000);
        h.emitState('stopped');

        expect(h.records).toHaveLength(1);
        expect(h.records[0]!.item.id).toBe('a');
        expect(h.records[0]!.seconds).toBeCloseTo(30.4, 5);
        expect(h.records[0]!.at).toBe(1_005_000);
        detach();
    });

    it('低于 5 秒的误触 / 划走不计数，也未收到有效进度时不靠墙上时间充数', () => {
        const h = createHarness();
        const detach = attachPlayStatsTracker(h.deps);
        h.emitStart(song('a'));
        h.emitProgress(3);
        h.advance(30_000);
        h.emitState('idle');
        expect(h.records).toHaveLength(0);

        // 无任何进度回调（如加载阶段）：即使等了很久也不算收听
        h.emitStart(song('b'));
        h.advance(20_000);
        h.emitState('error');
        expect(h.records).toHaveLength(0);
        detach();
    });

    it('切歌 / 重新起播先结算上一首，当前曲被清空也结算', () => {
        const h = createHarness();
        const detach = attachPlayStatsTracker(h.deps);
        h.emitStart(song('a'));
        h.emitProgress(20);
        h.emitStart(song('a')); // 重新播放同一首
        expect(h.records.map(r => r.item.id)).toEqual(['a']);
        h.emitProgress(12);
        h.emitCurrent(null);
        expect(h.records).toHaveLength(2);
        expect(h.records[1]!.seconds).toBeCloseTo(12, 5);
        detach();
    });

    it('收听秒数不超过曲目总时长；进度里拿到的时长也生效', () => {
        const h = createHarness();
        const detach = attachPlayStatsTracker(h.deps);
        h.emitStart(song('a', 60));
        h.emitProgress(80);
        h.emitState('stopped');
        expect(h.records[0]!.seconds).toBe(60);

        h.emitStart(song('b', 0)); // 曲目未带时长，靠进度回调补
        h.emitProgress(30, 45);
        h.emitProgress(70);
        h.emitState('stopped');
        expect(h.records[1]!.seconds).toBe(45);
        detach();
    });

    it('写入抛错被吞掉，不影响后续播放事件；退订后不再采集', () => {
        const h = createHarness();
        const detach = attachPlayStatsTracker(h.deps);
        h.setFail(true);
        h.emitStart(song('a'));
        h.emitProgress(10);
        expect(() => h.emitState('stopped')).not.toThrow();
        h.setFail(false);
        h.emitStart(song('b'));
        h.emitProgress(15);
        h.emitState('stopped');
        expect(h.records).toHaveLength(1);
        expect(h.records[0]!.item.id).toBe('b');

        detach();
        h.emitStart(song('c'));
        h.emitProgress(20);
        h.emitState('stopped');
        expect(h.records).toHaveLength(1);
    });
});
