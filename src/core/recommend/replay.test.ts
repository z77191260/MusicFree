import {
    buildProfile,
    REPLAY_BOOST_CAP,
    REPLAY_MIN_PLAYS,
    REPLAY_MIN_SECONDS,
    replayBoost,
} from './profile';

import { Recommend } from '.';

import type { PlayStatTrack, RecommendDeps } from './types';
import type { MusicItem } from '@/types';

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

const NOW = 1_800_000_000_000;
const DAY = 24 * 60 * 60 * 1000;

function track(id: string, artist = '歌手A', album = '专辑-' + id): MusicItem {
    return {
        platform: 'test',
        id,
        title: '歌-' + id,
        artist,
        album,
        artwork: '',
        duration: 200,
    };
}

function trackKey(id: string): string {
    return JSON.stringify(['test', id]);
}

function stat(
    item: MusicItem,
    extra: Partial<PlayStatTrack> = {},
): PlayStatTrack {
    return {
        item,
        plays: 4,
        seconds: 800,
        lastAt: NOW,
        ...extra,
    };
}

describe('replayBoost 长期重听加成', () => {
    test('累计不足门槛返回 0（次数或时长任一不够）', () => {
        expect(replayBoost(REPLAY_MIN_PLAYS - 1, 9999, NOW, NOW)).toBe(0);
        expect(replayBoost(99, REPLAY_MIN_SECONDS - 1, NOW, NOW)).toBe(0);
        expect(replayBoost(NaN, 999, NOW, NOW)).toBe(0);
        expect(replayBoost(5, NaN, NOW, NOW)).toBe(0);
    });

    test('按播放次数对数增长并封顶', () => {
        // 3 次：0.25 × log2(3) ≈ 0.396
        expect(replayBoost(3, 600, NOW, NOW)).toBeCloseTo(
            0.25 * Math.log2(3),
            6,
        );
        // 4 次：0.5
        expect(replayBoost(4, 600, NOW, NOW)).toBeCloseTo(0.5, 6);
        // 8 次：0.75 → 封顶 0.6
        expect(replayBoost(8, 600, NOW, NOW)).toBeCloseTo(REPLAY_BOOST_CAP, 6);
        expect(replayBoost(1000, 99999, NOW, NOW)).toBeCloseTo(
            REPLAY_BOOST_CAP,
            6,
        );
    });

    test('按最近播放时间做 14 天半衰衰减', () => {
        const fresh = replayBoost(64, 3000, NOW, NOW);
        const aged = replayBoost(64, 3000, NOW - 14 * DAY, NOW);
        expect(fresh).toBeCloseTo(REPLAY_BOOST_CAP, 6);
        expect(aged).toBeCloseTo(REPLAY_BOOST_CAP / 2, 6);
    });
});

describe('buildProfile 接入听歌统计', () => {
    test('未传 trackStats 时行为不变', () => {
        const profile = buildProfile({
            history: [],
            favorite: [],
            feedback: [],
            now: NOW,
        });
        expect(profile.positive.size).toBe(0);
    });

    test('达到门槛的曲目进入画像，歌手 / 专辑权重与 heardKeys 同步', () => {
        const a = track('a', '歌手甲', '专辑甲');
        const profile = buildProfile({
            history: [],
            favorite: [],
            feedback: [],
            trackStats: [stat(a, { plays: 4, seconds: 800 })],
            now: NOW,
        });
        expect(profile.positive.size).toBe(1);
        expect(profile.positive.get(trackKey('a'))?.weight).toBeCloseTo(0.5, 6);
        expect(profile.positive.get(trackKey('a'))?.lastAt).toBe(NOW);
        expect(profile.artistWeights.get('歌手甲')).toBeCloseTo(0.5, 6);
        expect(profile.albumWeights.get('专辑甲')).toBeCloseTo(0.5, 6);
        expect(profile.heardKeys.has(trackKey('a'))).toBe(true);
        expect(profile.dislikedKeys.size).toBe(0);
    });

    test('门槛不足（次数或时长）不加权，但曲目仍记为听过', () => {
        const few = track('few');
        const short = track('short');
        const profile = buildProfile({
            history: [],
            favorite: [],
            feedback: [],
            trackStats: [
                stat(few, { plays: 2, seconds: 600 }),
                stat(short, { plays: 5, seconds: 60 }),
            ],
            now: NOW,
        });
        expect(profile.positive.size).toBe(0);
        expect(profile.heardKeys.has(trackKey('few'))).toBe(true);
        expect(profile.heardKeys.has(trackKey('short'))).toBe(true);
    });

    test('已有反馈正权重的曲目只取两者较大值，不叠加', () => {
        // 14 天前的历史：权重 0.5
        const old = { ...track('x'), playedAt: NOW - 14 * DAY };

        // 情形一：反馈（单次完整收听打折后 0.6）高于统计加成（3 次 ≈ 0.396）→ 只记反馈
        const feedbackHigh = buildProfile({
            history: [old],
            favorite: [],
            feedback: [
                {
                    key: trackKey('x'),
                    kind: 'play',
                    at: NOW,
                    seconds: 180,
                    ratio: 1,
                    completed: true,
                },
            ],
            trackStats: [stat(old, { plays: 3, seconds: 600 })],
            now: NOW,
        });
        expect(feedbackHigh.positive.get(trackKey('x'))?.weight).toBeCloseTo(
            0.5 + 0.6,
            6,
        );

        // 情形二：统计加成（6 次 ≈ 0.6 封顶）高于反馈（比例 0.7 → 0.4，单次打折 0.24）→ 补差额
        const feedbackLow = buildProfile({
            history: [old],
            favorite: [],
            feedback: [
                {
                    key: trackKey('x'),
                    kind: 'play',
                    at: NOW,
                    seconds: 140,
                    ratio: 0.7,
                },
            ],
            trackStats: [stat(old, { plays: 6, seconds: 1200 })],
            now: NOW,
        });
        expect(feedbackLow.positive.get(trackKey('x'))?.weight).toBeCloseTo(
            0.5 + 0.6,
            6,
        );
    });

    test('最近一次反馈是明确负分时不因统计抬权重', () => {
        const old = { ...track('y'), playedAt: NOW - 14 * DAY };
        const profile = buildProfile({
            history: [old],
            favorite: [],
            feedback: [
                {
                    key: trackKey('y'),
                    kind: 'skip',
                    at: NOW,
                    seconds: 10,
                    ratio: 0.1,
                },
            ],
            trackStats: [stat(old, { plays: 20, seconds: 3000 })],
            now: NOW,
        });
        // 历史 0.5 + 负反馈（ratio 0.1 → -0.6，单次打折 -0.36）= 0.14；
        // 统计加成被跳过（若加回 0.6 会到 0.74）
        expect(profile.positive.get(trackKey('y'))?.weight).toBeCloseTo(
            0.14,
            6,
        );
        expect(profile.dislikedKeys.has(trackKey('y'))).toBe(true);
    });

    test('只有统计数据的曲目也能撑起非冷启动画像', () => {
        const z = track('z', '歌手丙', '专辑丙');
        const profile = buildProfile({
            history: [],
            favorite: [],
            feedback: [],
            trackStats: [stat(z, { plays: 16, seconds: 3200 })],
            now: NOW,
        });
        expect(profile.positive.size).toBe(1);
        expect(profile.positive.get(trackKey('z'))?.item.artist).toBe('歌手丙');
        expect(profile.positive.get(trackKey('z'))?.weight).toBeCloseTo(
            REPLAY_BOOST_CAP,
            6,
        );
        expect(profile.artistWeights.get('歌手丙')).toBeCloseTo(
            REPLAY_BOOST_CAP,
            6,
        );
    });
});

describe('Recommend 统计快照联动', () => {
    let now = 1_000_000_000;

    beforeEach(() => {
        cells.clear();
        now = 1_000_000_000;
    });

    function makeDeps(
        getPlayStats: () => readonly PlayStatTrack[],
    ): RecommendDeps {
        return {
            getHistory: () => [],
            getFavorite: () => [],
            getLocalPlaylists: () => [],
            loadLocalPlaylist: async () => null,
            getEnabledPlugins: () => [],
            subscribePlaybackStarted: () => () => {},
            subscribeCurrentMusic: () => () => {},
            subscribePlaybackState: () => () => {},
            subscribeProgress: () => () => {},
            getPlayStats,
            now: () => now,
        };
    }

    test('统计新增或清空后旧快照失效并按新统计重算', async () => {
        let stats: PlayStatTrack[] = [];
        const recommend = new Recommend(makeDeps(() => stats));

        const first = await recommend.refresh();
        expect(first.generatedAt).toBe(now);
        expect(first.coldStart).toBe(true);

        // 同一 now、无变化：命中缓存
        const cached = await recommend.refresh();
        expect(cached.generatedAt).toBe(now);

        // 统计新增：指纹变化 → 过期重算，画像不再冷启动，但曲目不进推荐列表
        now += 5000;
        stats = [stat(track('a'))];
        const withStats = await recommend.refresh();
        expect(withStats.generatedAt).toBe(now);
        expect(withStats.coldStart).toBe(false);
        expect(withStats.items.some(r => r.item.id === 'a')).toBe(false);

        // 清空统计：指纹回到 0:0:0 → 重算后恢复冷启动，不报错
        now += 5000;
        stats = [];
        const cleared = await recommend.refresh();
        expect(cleared.generatedAt).toBe(now);
        expect(cleared.coldStart).toBe(true);
    });
});
