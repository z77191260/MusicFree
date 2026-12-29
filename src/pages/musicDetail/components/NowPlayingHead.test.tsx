/**
 * 封面页顶部歌词：字号档位与译文 / 音译开关跟随歌词设置，主行与译文都随档位变化；
 * 下一句整体降一级亮度；没有文字的行不占位
 */
import { StyleSheet, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { NowPlayingHead } from './NowPlayingHead';

import type { LyricLine } from '@/types';

const mockConfig: Record<string, unknown> = {};
const mockLyricState: {
    status: 'loaded' | 'loading';
    lines: LyricLine[];
    timed?: boolean;
} = {
    status: 'loaded',
    lines: [],
    timed: false,
};
const mockClock = { value: 0 };
const mockActive: { index: number; line: LyricLine | undefined } = {
    index: 0,
    line: undefined,
};
let mockFontFamily: string | undefined;

jest.mock('react-native-reanimated', () => {
    const RN = jest.requireActual('react-native') as typeof import('react-native');
    return {
        __esModule: true,
        default: { Text: RN.Text, View: RN.View },
        useSharedValue: (value: unknown) => ({ value }),
        useDerivedValue: (compute: () => unknown) => ({ value: compute() }),
        useAnimatedStyle: (compute: () => unknown) => compute(),
    };
});
jest.mock('../hooks/useLyricClock', () => ({
    useLyricClock: () => mockClock,
}));

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
    __esModule: true,
    default: () => ({
        width: 390,
        height: 844,
        scale: 2,
        fontScale: 1,
    }),
}));
jest.mock('@/core/config', () => ({
    useConfig: (key: string) => mockConfig[key],
}));
jest.mock('@/core/lyric', () => ({
    useLyric: () => mockLyricState,
    useCurrentLyricLine: () => mockActive,
}));
jest.mock('@/core/lyricFont', () => ({
    useLyricFontFamily: () => mockFontFamily,
}));
jest.mock('@/design', () => ({
    fontSize: { xs: 12, sm: 13, md: 15, lg: 17, xl: 20, '2xl': 24, '3xl': 30 },
    space: { xs: 4, sm: 8, md: 12, lg: 16 },
    layout: { screenGutter: 16 },
    breakpoints: { tabletMinEdge: 600 },
    lineHeightMultiplier: { normal: 1.4 },
    useColors: () => ({
        coverText: '#ffffff',
        coverTextSecondary: 'rgba(255,255,255,0.78)',
    }),
}));

const LINES: LyricLine[] = [
    {
        time: 0,
        text: '星海之间',
        translation: 'Between the stars',
        romanization: 'xing hai zhi jian',
    },
    { time: 4, text: '听见你的歌', translation: 'Hear your song' },
    { time: 8, text: '下一句' },
];

let renderer: ReactTestRenderer | null = null;

function render() {
    if (renderer) {
        const previous = renderer;
        act(() => previous.unmount());
    }
    act(() => {
        renderer = create(<NowPlayingHead />);
    });
}

interface Line {
    text: string;
    style: Record<string, unknown>;
}

function lines(): Line[] {
    if (!renderer) {
        throw new Error('not rendered');
    }
    return renderer.root.findAllByType(Text).map(node => ({
        text: String(node.props.children),
        style: (StyleSheet.flatten(node.props.style as never) ?? {}) as Record<
            string,
            unknown
        >,
    }));
}

beforeEach(() => {
    mockConfig['lyric.fontSize'] = 'standard';
    mockConfig['lyric.showTranslation'] = false;
    mockConfig['lyric.showRomanization'] = false;
    mockFontFamily = undefined;
    mockLyricState.status = 'loaded';
    mockLyricState.lines = LINES;
    mockLyricState.timed = false;
    mockClock.value = 0;
    mockActive.index = 0;
    mockActive.line = LINES[0];
});

afterEach(() => {
    if (renderer) {
        const previous = renderer;
        act(() => previous.unmount());
        renderer = null;
    }
});

describe('NowPlayingHead', () => {
    it('默认只显示当前句与下一句，字号取歌词标准档', () => {
        render();
        const shown = lines();
        expect(shown.map(line => line.text)).toEqual([
            '星海之间',
            '听见你的歌',
        ]);
        expect(shown[0]?.style.fontSize).toBe(17);
        expect(shown[0]?.style.lineHeight).toBeCloseTo(17 * 1.4, 9);
        expect(shown[0]?.style.color).toBe('#ffffff');
        expect(shown[1]?.style.color).toBe('rgba(255,255,255,0.78)');
    });

    it.each([
        ['small', 15],
        ['standard', 17],
        ['large', 20],
        ['xlarge', 24],
    ] as const)('字号档位 %s → 主行 %i', (level, size) => {
        mockConfig['lyric.fontSize'] = level;
        render();
        expect(lines().map(line => line.style.fontSize)).toEqual([size, size]);
    });

    it('打开翻译：当前句与下一句各自带译文，译文小一档且用次文字色', () => {
        mockConfig['lyric.fontSize'] = 'xlarge';
        mockConfig['lyric.showTranslation'] = true;
        render();
        const shown = lines();
        expect(shown.map(line => line.text)).toEqual([
            '星海之间',
            'Between the stars',
            '听见你的歌',
            'Hear your song',
        ]);
        expect(shown[0]?.style.fontSize).toBe(24);
        expect(shown[1]?.style.fontSize).toBe(20);
        expect(shown[3]?.style.fontSize).toBe(20);
        expect(shown[1]?.style.color).toBe('rgba(255,255,255,0.78)');
    });

    it('只开音译也生效（音译在上、原文在下）；无译文行不占位', () => {
        mockConfig['lyric.showRomanization'] = true;
        render();
        expect(lines().map(line => line.text)).toEqual([
            'xing hai zhi jian',
            '星海之间',
            '听见你的歌',
        ]);

        mockConfig['lyric.showTranslation'] = true;
        mockActive.index = 1;
        mockActive.line = LINES[1];
        render();
        expect(lines().map(line => line.text)).toEqual([
            '听见你的歌',
            'Hear your song',
            '下一句',
        ]);
    });

    it('前奏未进当前行时取第一句可读歌词；加载中不渲染', () => {
        mockActive.line = undefined;
        mockActive.index = -1;
        render();
        expect(lines().map(line => line.text)).toEqual([
            '星海之间',
            '听见你的歌',
        ]);

        mockLyricState.status = 'loading';
        render();
        expect(lines()).toEqual([]);
    });

    it('定时歌词的当前行逐字渲染：按片段拆开、随时间变色，长句滑动不截断', () => {
        mockLyricState.timed = true;
        mockClock.value = 2;
        render();
        const shown = lines();
        // 当前句被拆成逐字片段（星/海/之/间），下一句仍是整句
        expect(
            shown
                .slice(0, 4)
                .map(line => line.text)
                .join(''),
        ).toBe('星海之间');
        expect(shown[4]?.text).toBe('听见你的歌');
        // 片段带颜色且首个片段已亮起（不是未唱的次文字色）
        expect(typeof shown[0]?.style.color).toBe('string');
        expect(shown[0]?.style.color).not.toBe('rgba(255,255,255,0.78)');
    });

    it('自定义歌词字体应用到所有行，并压平字重避免合成粗体', () => {
        mockFontFamily = 'xuanhe-shoujin';
        mockConfig['lyric.showTranslation'] = true;
        render();
        const shown = lines();
        expect(shown.length).toBe(4);
        for (const line of shown) {
            expect(line.style.fontFamily).toBe('xuanhe-shoujin');
            expect(line.style.fontWeight).toBe('normal');
        }
    });
});
