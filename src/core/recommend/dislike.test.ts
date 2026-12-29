import { dislikeIdOf } from './dislike';
import { generateRankings } from './engine';
import { buildProfile } from './profile';

import { Recommend } from '.';

import type { RecommendDeps } from './types';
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

function song(
    platform: string,
    id: string,
    title: string,
    artist: string,
): MusicItem {
    return {
        platform,
        id,
        title,
        artist,
        album: `专辑-${id}`,
        artwork: '',
        duration: 200,
    };
}

function makeDeps(): RecommendDeps {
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
        now: () => NOW,
    };
}

describe('recommend/不喜欢', () => {
    test('同一首歌跨平台身份一致；缺歌名 / 歌手时退回 mediaKey', () => {
        const qq = song('qq', '1', '夜曲', '周杰伦');
        const wy = song('wy', '9', '夜曲', '周杰伦');
        expect(dislikeIdOf(qq)).toBe(dislikeIdOf(wy));
        expect(dislikeIdOf(song('qq', '2', '夜曲', '别人'))).not.toBe(
            dislikeIdOf(qq),
        );
        expect(dislikeIdOf(song('qq', '3', '', ''))).toBe(
            JSON.stringify(['qq', '3']),
        );
    });

    test('标记不喜欢的歌不参与画像：不算正反馈、歌手权重、会话与最近收听', () => {
        const liked = song('qq', '1', '夜曲', '周杰伦');
        const disliked = song('qq', '2', '告白气球', '周杰伦');
        const onlyDisliked = song('wy', '3', '晴天', '周杰伦');
        const profile = buildProfile({
            history: [disliked, liked],
            favorite: [disliked, liked],
            playlists: [[onlyDisliked]],
            feedback: [],
            disliked: new Set([dislikeIdOf(disliked), dislikeIdOf(onlyDisliked)]),
            now: NOW,
        });
        expect(profile.dislikedIds.has(dislikeIdOf(disliked))).toBe(true);
        expect(
            profile.positive.has(JSON.stringify(['qq', '2'])),
        ).toBe(false);
        expect(profile.positive.has(JSON.stringify(['qq', '1']))).toBe(true);
        expect(profile.sessions.flat()).toHaveLength(1);
        expect(profile.recent).toHaveLength(1);
        // 歌手权重只剩喜欢的那一首，不被不喜欢的拉高
        const total = [...profile.positive.values()].reduce(
            (sum, entry) => sum + entry.weight,
            0,
        );
        expect(profile.artistWeights.get('周杰伦')).toBeCloseTo(total, 5);
    });

    test('排序直接排除不喜欢的歌，跨平台副本也不推', () => {
        const seed = song('qq', '1', '夜曲', '周杰伦');
        const disliked = song('qq', '2', '告白气球', '周杰伦');
        const dislikedCopy = song('wy', '22', '告白气球', '周杰伦');
        const target = song('wy', '3', '七里香', '周杰伦');
        const profile = buildProfile({
            history: [seed],
            favorite: [],
            feedback: [],
            disliked: new Set([dislikeIdOf(disliked)]),
            now: NOW,
        });
        const ranked = generateRankings({
            profile,
            candidates: [
                {
                    item: disliked,
                    origin: 'topList',
                    occurrences: 3,
                    group: 'QQ音乐',
                },
                {
                    item: dislikedCopy,
                    origin: 'topList',
                    occurrences: 3,
                    group: '网易云',
                },
                {
                    item: target,
                    origin: 'topList',
                    occurrences: 1,
                    group: '网易云',
                },
            ],
            playlists: [],
            now: NOW,
            limit: 10,
        });
        expect(ranked.some(r => r.item.title === '告白气球')).toBe(false);
        expect(ranked.some(r => r.item.id === '3')).toBe(true);
    });

    test('切换不喜欢后持久化，实例重建仍生效；再点一次取消', async () => {
        const a = song('qq', '1', '夜曲', '周杰伦');
        const copy = song('wy', '9', '夜曲', '周杰伦');
        const first = new Recommend(makeDeps());
        expect(first.toggleDislike(a)).toBe(true);
        expect(first.isDisliked(copy)).toBe(true);
        await new Promise(resolve => setTimeout(resolve, 0));

        // 新实例从存储恢复
        const second = new Recommend(makeDeps());
        expect(second.isDisliked(a)).toBe(true);
        expect(second.toggleDislike(a)).toBe(false);
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(new Recommend(makeDeps()).isDisliked(a)).toBe(false);
    });
});
