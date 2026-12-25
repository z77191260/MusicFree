/**
 * 首页三张通栏入口的封面位：每日推荐 / 猜你喜欢取各自歌单第一首封面；
 * 最近播放特殊——优先正在播放曲的封面，未播放才退回最近一首，无图时把空源交给 MediaCover 回退图标
 */
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { DailyRecommendEntryCard } from './DailyRecommendEntryCard';
import { GuessYouLikeEntryCard } from './GuessYouLikeEntryCard';
import { HistoryEntryCard } from './HistoryEntryCard';

import type { MusicItem } from '@/types';
import type { ReactElement } from 'react';

const mockState: {
    daily: MusicItem[];
    history: MusicItem[];
    current: MusicItem | null;
    snapshot: { items: { item: MusicItem }[]; generatedAt: number } | null;
} = {
    daily: [],
    history: [],
    current: null,
    snapshot: null,
};

jest.mock('@react-navigation/native', () => ({
    useNavigation: () => ({ navigate: jest.fn() }),
}));
jest.mock('@/i18n', () => ({ useT: () => (key: string) => key }));
jest.mock('@/design', () => ({
    borderWidth: { hairline: 1 },
    opacity: { pressed: 0.7 },
    radius: { md: 8 },
    space: { xs: 4, sm: 8, md: 12 },
    useColors: () => ({ surface: '#fff', border: '#eee' }),
}));
jest.mock('@/components/ui/Icon', () => ({ Icon: 'Icon' }));
jest.mock('@/components/ui/Text', () => ({ Text: 'Text' }));
jest.mock('@/components/ui/MediaCover', () => ({ MediaCover: 'MediaCover' }));
jest.mock('@/core/dailyRecommend', () => ({
    useDailyRecommend: () => ({ items: mockState.daily }),
}));
jest.mock('@/core/history', () => ({
    useHistory: () => mockState.history,
}));
jest.mock('@/core/player', () => ({
    useCurrentMusic: () => mockState.current,
}));
jest.mock('@/core/recommend', () => ({
    recommend: {
        getSnapshot: () => mockState.snapshot,
        subscribe: () => () => {},
    },
}));

const song = (id: string, artwork = ''): MusicItem =>
    ({ platform: 'test', id, title: id, artist: '', album: '', artwork, duration: 0 }) as MusicItem;

let renderer: ReactTestRenderer | undefined;

afterEach(() => {
    act(() => renderer?.unmount());
    renderer = undefined;
});

function mockPropsOf(element: ReactElement) {
    act(() => {
        renderer = create(element);
    });
    const cover = renderer!.root.findByType('MediaCover' as never);
    return cover.props as { source?: string; fallbackIcon: string };
}

describe('首页入口封面位', () => {
    beforeEach(() => {
        mockState.daily = [];
        mockState.history = [];
        mockState.current = null;
        mockState.snapshot = null;
    });

    it('每日推荐显示今日歌单第一首封面', () => {
        mockState.daily = [song('a', 'https://img/a.jpg'), song('b', 'https://img/b.jpg')];
        expect(mockPropsOf(<DailyRecommendEntryCard />)).toMatchObject({
            source: 'https://img/a.jpg',
            fallbackIcon: 'sun',
        });
    });

    it('猜你喜欢显示推荐队列第一首封面，空快照回退图标', () => {
        mockState.snapshot = {
            items: [{ item: song('r1', 'https://img/r1.jpg') }],
            generatedAt: 1,
        };
        expect(mockPropsOf(<GuessYouLikeEntryCard />)).toMatchObject({
            source: 'https://img/r1.jpg',
            fallbackIcon: 'disc-3',
        });

        act(() => renderer?.unmount());
        renderer = undefined;
        mockState.snapshot = null;
        expect(mockPropsOf(<GuessYouLikeEntryCard />)).toMatchObject({
            source: undefined,
            fallbackIcon: 'disc-3',
        });
    });

    it('最近播放优先显示正在播放的封面，而不是历史第一首', () => {
        mockState.history = [song('h1', 'https://img/h1.jpg')];
        mockState.current = song('now', 'https://img/now.jpg');
        expect(mockPropsOf(<HistoryEntryCard />)).toMatchObject({
            source: 'https://img/now.jpg',
            fallbackIcon: 'history',
        });
    });

    it('最近播放未播放时退回最近一首封面，都为空则交空源回退图标', () => {
        mockState.history = [song('h1', 'https://img/h1.jpg')];
        expect(mockPropsOf(<HistoryEntryCard />).source).toBe('https://img/h1.jpg');

        act(() => renderer?.unmount());
        renderer = undefined;
        mockState.history = [song('h2', '   ')];
        expect(mockPropsOf(<HistoryEntryCard />).source).toBeUndefined();
    });
});
