/**
 * 推荐队列自动续播：
 * - 进入末尾 2 首时由播放器事件直接触发的同步快路径立刻补歌并滑动窗口（不等 React 重渲 / 定时器，后台也能续上）
 * - 快路径没有候选时才落到异步刷新抓取
 */
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { useQueueAutoExtend } from './useQueueAutoExtend';

import type { MusicItem } from '@/types';

jest.mock('@/core/player', () => {
    const listeners = {
        current: new Set<() => void>(),
        queue: new Set<() => void>(),
        state: new Set<() => void>(),
        progress: new Set<() => void>(),
    };
    const state = {
        queue: [] as MusicItem[],
        current: null as MusicItem | null,
        repeatMode: 'QUEUE',
        playbackState: 'paused',
        progress: { position: 0, duration: 200, buffered: 0 },
    };
    const emit = (kind: keyof typeof listeners) => {
        [...listeners[kind]].forEach(cb => cb());
    };
    const player = {
        getQueue: jest.fn(() => state.queue),
        getCurrentMusic: jest.fn(() => state.current),
        getRepeatMode: jest.fn(() => state.repeatMode),
        getPlaybackState: jest.fn(() => state.playbackState),
        getProgress: jest.fn(() => state.progress),
        subscribeCurrentMusic: jest.fn((cb: () => void) => {
            listeners.current.add(cb);
            return () => listeners.current.delete(cb);
        }),
        subscribeQueue: jest.fn((cb: () => void) => {
            listeners.queue.add(cb);
            return () => listeners.queue.delete(cb);
        }),
        subscribePlaybackState: jest.fn((cb: () => void) => {
            listeners.state.add(cb);
            return () => listeners.state.delete(cb);
        }),
        subscribeProgress: jest.fn((cb: () => void) => {
            listeners.progress.add(cb);
            return () => listeners.progress.delete(cb);
        }),
        slideQueueWindow: jest.fn(async () => 0),
        play: jest.fn(async () => {}),
        pause: jest.fn(async () => {}),
    };
    return {
        PlaybackState: { Playing: 'playing', Paused: 'paused', Stopped: 'stopped' },
        RepeatMode: { Queue: 'QUEUE', Single: 'SINGLE', Shuffle: 'SHUFFLE' },
        player,
        __mock: { state, emit },
    };
});

jest.mock('@/core/recommend', () => {
    const state = {
        snapshot: null as { items: { item: MusicItem }[]; generatedAt: number } | null,
        pool: [] as MusicItem[],
        keys: [] as string[],
        refreshed: null as { items: { item: MusicItem }[]; generatedAt: number } | null,
    };
    return {
        RECOMMEND_FEED_SIZE: 10,
        RECOMMEND_FEED_TAIL: 2,
        isRecommendationQueue: jest.fn(() => true),
        getRecommendationQueueKeys: jest.fn(() => state.keys),
        addRecommendationQueueKeys: jest.fn(),
        recommend: {
            getSnapshot: jest.fn(() => state.snapshot),
            takeFromPool: jest.fn((excluded: Set<string>, limit: number) =>
                state.pool
                    .filter(
                        item =>
                            !excluded.has(
                                JSON.stringify([item.platform, item.id]),
                            ),
                    )
                    .slice(0, limit),
            ),
            refresh: jest.fn(async () => state.refreshed),
        },
        __mock: { state },
    };
});

const playerMod = jest.requireMock('@/core/player') as {
    player: { slideQueueWindow: jest.Mock; pause: jest.Mock; play: jest.Mock };
    __mock: {
        state: {
            queue: MusicItem[];
            current: MusicItem | null;
            repeatMode: string;
            playbackState: string;
            progress: { position: number; duration: number; buffered: number };
        };
        emit: (kind: 'current' | 'queue') => void;
    };
};
const recommendMod = jest.requireMock('@/core/recommend') as {
    recommend: { refresh: jest.Mock };
    addRecommendationQueueKeys: jest.Mock;
    __mock: {
        state: {
            snapshot: { items: { item: MusicItem }[]; generatedAt: number } | null;
            pool: MusicItem[];
            keys: string[];
            refreshed: { items: { item: MusicItem }[]; generatedAt: number } | null;
        };
    };
};

const song = (id: string): MusicItem =>
    ({
        platform: 'test',
        id,
        title: id,
        artist: '',
        album: '',
        artwork: '',
        duration: 0,
    }) as MusicItem;

const rec = (id: string) => ({ item: song(id) });

function Probe() {
    useQueueAutoExtend(true);
    return null;
}

let renderer: ReactTestRenderer | undefined;

function mount() {
    act(() => {
        renderer = create(<Probe />);
    });
}

afterEach(() => {
    act(() => renderer?.unmount());
    renderer = undefined;
    jest.clearAllMocks();
});

beforeEach(() => {
    const s = playerMod.__mock.state;
    s.queue = Array.from({ length: 10 }, (_, i) => song(`s${i}`));
    s.current = s.queue[0]!;
    s.repeatMode = 'QUEUE';
    s.playbackState = 'paused';
    s.progress = { position: 0, duration: 200, buffered: 0 };
    const r = recommendMod.__mock.state;
    r.snapshot = {
        items: Array.from({ length: 20 }, (_, i) => rec(`s${i}`)),
        generatedAt: 1,
    };
    r.pool = [];
    r.keys = [];
    r.refreshed = null;
});

function lastSlideIds(): string[] {
    const calls = playerMod.player.slideQueueWindow.mock.calls;
    const last = calls[calls.length - 1];
    return (last?.[0] as MusicItem[]).map(item => item.id);
}

describe('useQueueAutoExtend', () => {
    it('进入末尾 2 首时立刻用现成快照同步补歌并滑动窗口', async () => {
        const s = playerMod.__mock.state;
        s.current = s.queue[8]!;
        mount();
        expect(playerMod.player.slideQueueWindow).toHaveBeenCalledTimes(1);
        expect(lastSlideIds()).toEqual([
            's10',
            's11',
            's12',
            's13',
            's14',
            's15',
            's16',
            's17',
        ]);
        expect(playerMod.player.slideQueueWindow).toHaveBeenCalledWith(
            expect.any(Array),
            10,
        );
        // 快路径不阻塞续播，随后后台温和重排
        await act(async () => {
            for (let i = 0; i < 4; i += 1) {
                await Promise.resolve();
            }
        });
        expect(recommendMod.recommend.refresh).toHaveBeenCalledWith({
            rerank: true,
        });
    });

    it('不依赖 React 重渲：队列切到队尾时由播放器事件直接触发补歌', () => {
        mount();
        expect(playerMod.player.slideQueueWindow).not.toHaveBeenCalled();

        const s = playerMod.__mock.state;
        s.current = s.queue[8]!;
        act(() => {
            playerMod.__mock.emit('current');
        });
        expect(playerMod.player.slideQueueWindow).toHaveBeenCalledTimes(1);
        expect(lastSlideIds()).toHaveLength(8);
    });

    it('快路径没有候选时落到异步刷新抓取', async () => {
        const s = playerMod.__mock.state;
        s.current = s.queue[8]!;
        const r = recommendMod.__mock.state;
        r.snapshot = null;
        r.pool = [];
        r.refreshed = {
            items: Array.from({ length: 20 }, (_, i) => rec(`s${i}`)),
            generatedAt: 2,
        };
        await act(async () => {
            renderer = create(<Probe />);
            for (let i = 0; i < 6; i += 1) {
                await Promise.resolve();
            }
        });
        expect(recommendMod.recommend.refresh).toHaveBeenCalledWith({
            rerank: true,
        });
        expect(playerMod.player.slideQueueWindow).toHaveBeenCalledTimes(1);
        expect(lastSlideIds()[0]).toBe('s10');
    });
});
