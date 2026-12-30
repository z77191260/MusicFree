/**
 * 合并后的播放页「更多」面板：一张表装下播放 / 歌词 / 投放 / 歌曲，去掉与封面按键重复的项
 * 结构看分段标题、快捷键与动作行；交互看各动作是否先收面板再走既有面板 / 导航
 */
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { showNowPlayingMenuPanel } from './NowPlayingMenuPanel';

import type { ActionSheetItem } from './ActionSheetPanel';
import type { MusicItem } from '@/types';

const ITEM = {
    platform: '示例插件',
    id: '1874650223',
    title: '示例歌曲',
    artist: '示例歌手',
    album: '示例专辑',
    artwork: 'https://example.test/a.jpg',
} as MusicItem;

const mockState = {
    music: ITEM as MusicItem | null,
    quality: 'super' as string,
    eqAvailable: true,
    effectSummary: '均衡 · 音效' as string | undefined,
    rating: 0,
    hasLocalFile: false,
    castAvailable: false,
    castPhase: 'idle' as string,
    castTarget: null as { name: string } | null,
    floatingEnabled: false,
    hasTranslation: false,
    hasRomanization: false,
    timed: true,
    deviceOs: 'android',
};
const mockConfig: Record<string, unknown> = {};
const mockSet: jest.Mock = jest.fn((..._args: unknown[]) => undefined);
const mockToast: jest.Mock = jest.fn((..._args: unknown[]) => undefined);
const mockCopy: jest.Mock = jest.fn((_text: string) => Promise.resolve());
const mockNavigate: jest.Mock = jest.fn((..._args: unknown[]) => undefined);
const mockStash: jest.Mock = jest.fn((item: MusicItem) => item.id);
const mockOpenAudioEffect: jest.Mock = jest.fn((..._args: unknown[]) => undefined);
const mockToggleFloating: jest.Mock = jest.fn((..._args: unknown[]) => undefined);
const mockLyricMoreOnPress: jest.Mock = jest.fn((..._args: unknown[]) => undefined);
const mockShowAddToPlaylist: jest.Mock = jest.fn((..._args: unknown[]) => undefined);
const mockShowCast: jest.Mock = jest.fn((..._args: unknown[]) => undefined);
const mockShowRating: jest.Mock = jest.fn((..._args: unknown[]) => undefined);
const mockShowShare: jest.Mock = jest.fn((..._args: unknown[]) => undefined);
const mockShowQuality: jest.Mock = jest.fn((..._args: unknown[]) => undefined);
const mockShowLyricOffset: jest.Mock = jest.fn((..._args: unknown[]) => undefined);
const mockShowLyricFontSize: jest.Mock = jest.fn((..._args: unknown[]) => undefined);
const mockShowLyricColor: jest.Mock = jest.fn((..._args: unknown[]) => undefined);
const mockShowLyricSearch: jest.Mock = jest.fn((..._args: unknown[]) => undefined);
const mockDeleteFile: jest.Mock = jest.fn((_args: unknown) => Promise.resolve());

jest.mock('@/components/overlay', () => ({
    definePanel: (view: unknown) => view,
    showToast: (...args: unknown[]) => mockToast(...args),
}));
jest.mock('@/components/ui/MediaCover', () => ({ MediaCover: 'MediaCover' }));
jest.mock('@/components/ui/PanelRow', () => ({ PanelRow: 'PanelRow' }));
jest.mock('@/components/ui/QuickAction', () => ({
    QuickAction: 'QuickAction',
    QuickActionRow: 'QuickActionRow',
}));
jest.mock('@/components/ui/Text', () => ({ Text: 'Text' }));
jest.mock('@/core/audioEffect', () => ({
    useAudioEffectAvailable: () => mockState.eqAvailable,
}));
jest.mock('@/core/cast', () => ({
    cast: {
        get available() {
            return mockState.castAvailable;
        },
    },
    useCastState: () => ({
        phase: mockState.castPhase,
        target: mockState.castTarget,
    }),
}));
jest.mock('@/core/config', () => ({
    config: {
        get: (key: string) => mockConfig[key],
        set: (key: string, value: unknown) => mockSet(key, value),
    },
    useConfig: (key: string) => mockConfig[key],
}));
jest.mock('@/core/lyric', () => ({
    useLyric: () => ({
        timed: mockState.timed,
        hasTranslation: mockState.hasTranslation,
        hasRomanization: mockState.hasRomanization,
    }),
}));
jest.mock('@/core/mediaMeta', () => ({
    useHasLocalFile: () => mockState.hasLocalFile,
}));
jest.mock('@/core/player', () => ({
    player: { getCurrentMusic: () => mockState.music },
    useCurrentMusic: () => mockState.music,
    usePreferredQuality: () => mockState.quality,
}));
jest.mock('@/core/ratings', () => ({ useRating: () => mockState.rating }));
jest.mock('@/design', () => {
    const token = new Proxy({}, { get: () => 8 });
    return { layout: token, space: token };
});
jest.mock('@/i18n', () => ({ useT: () => (key: string) => key }));
jest.mock('@/infra/clipboard', () => ({
    copyText: (text: string) => mockCopy(text),
}));
jest.mock('@/infra/device', () => ({
    get os() {
        return mockState.deviceOs;
    },
}));
jest.mock('@/infra/navigation', () => ({
    navigationRef: { navigate: (...args: unknown[]) => mockNavigate(...args) },
}));
jest.mock('@/infra/stash', () => ({
    stash: (item: MusicItem) => mockStash(item),
}));
jest.mock('@/utils/media', () => ({
    isLocalPlatform: (platform: string | undefined) => platform === 'local',
}));
jest.mock('@/utils/text', () => ({
    firstNonBlank: (value: unknown) =>
        typeof value === 'string' && value.trim() ? value.trim() : undefined,
}));
jest.mock('@/widgets/hooks/useAudioEffectSummary', () => ({
    useAudioEffectSummary: () => mockState.effectSummary,
}));
jest.mock('@/widgets/hooks/useFloatingLyricToggle', () => ({
    useFloatingLyricToggle: () => ({
        enabled: mockState.floatingEnabled,
        toggle: mockToggleFloating,
    }),
}));
jest.mock('@/widgets/hooks/useLyricMoreItems', () => ({
    useLyricMoreItems: () => [
        {
            icon: 'copy',
            label: 'musicDetail.copyLyric',
            onPress: mockLyricMoreOnPress,
        },
        {
            icon: 'pencil',
            label: 'musicItemOptionsPanel.actions.editLyric',
            onPress: mockLyricMoreOnPress,
        },
        {
            icon: 'settings',
            label: 'musicDetail.lyricTools.floatingLyricSettings',
            onPress: mockLyricMoreOnPress,
        },
    ],
}));
jest.mock('@/widgets/hooks/useOpenAudioEffect', () => ({
    useOpenAudioEffect: () => mockOpenAudioEffect,
}));
jest.mock('./AddToPlaylistPanel', () => ({
    showAddToPlaylistPanel: (...args: unknown[]) =>
        mockShowAddToPlaylist(...args),
}));
jest.mock('./CastDevicePanel', () => ({
    showCastDevicePanel: (...args: unknown[]) => mockShowCast(...args),
}));
jest.mock('./deleteLocalFile', () => ({
    deleteLocalFileWithConfirm: (...args: unknown[]) => mockDeleteFile(...args),
}));
jest.mock('./LyricColorPanel', () => ({
    showLyricColorPanel: (...args: unknown[]) => mockShowLyricColor(...args),
}));
jest.mock('./LyricFontSizePanel', () => ({
    showLyricFontSizePanel: (...args: unknown[]) =>
        mockShowLyricFontSize(...args),
}));
jest.mock('./LyricOffsetPanel', () => ({
    showLyricOffsetPanel: (...args: unknown[]) => mockShowLyricOffset(...args),
}));
jest.mock('./LyricSearchPanel', () => ({
    showLyricSearchPanel: (...args: unknown[]) => mockShowLyricSearch(...args),
}));
jest.mock('./MusicItemQuickActions', () => ({
    PlaybackRateQuickAction: 'PlaybackRateQuickAction',
    SleepTimerQuickAction: 'SleepTimerQuickAction',
}));
jest.mock('./RatingPanel', () => ({
    showRatingPanel: (...args: unknown[]) => mockShowRating(...args),
}));
jest.mock('./SharePosterPanel', () => ({
    showSharePosterPanel: (...args: unknown[]) => mockShowShare(...args),
}));
jest.mock('./qualityPicker', () => ({
    showQualityPicker: (...args: unknown[]) => mockShowQuality(...args),
}));

const Panel = showNowPlayingMenuPanel as unknown as React.ComponentType<{
    payload: { extraItems?: readonly ActionSheetItem[] };
    close: () => void;
}>;

let renderer!: ReactTestRenderer;
const close = jest.fn((..._args: unknown[]) => undefined);

function render(extraItems?: ActionSheetItem[]) {
    act(() => {
        renderer = create(
            <Panel
                payload={extraItems ? { extraItems } : {}}
                close={close}
            />,
        );
    });
}

function rows() {
    return renderer.root.findAllByType('PanelRow' as never);
}

function rowLabels(): string[] {
    return rows().map(node => node.props.label as string);
}

function rowOf(label: string) {
    return rows().find(node => node.props.label === label);
}

function quickRow() {
    return renderer.root.findByType('QuickActionRow' as never);
}

/** 快捷键排：普通格取图标名，定制格取组件名（与单曲面板测试同规则） */
function quickActions(): string[] {
    return quickRow()
        .findAll(node => {
            const type = String(node.type);
            return type !== 'QuickActionRow' && type.endsWith('QuickAction');
        })
        .map(node => {
            const type = String(node.type);
            return type === 'QuickAction' ? String(node.props.icon) : type;
        });
}

function quickByIcon(icon: string) {
    return renderer.root
        .findAllByType('QuickAction' as never)
        .find(node => node.props.icon === icon);
}

function texts(): string[] {
    return renderer.root
        .findAllByType('Text' as never)
        .map(node => node.props.children)
        .flatMap(value => (Array.isArray(value) ? value : [value]))
        .filter((value): value is string => typeof value === 'string');
}

beforeEach(() => {
    jest.clearAllMocks();
    mockState.music = ITEM;
    mockState.quality = 'super';
    mockState.eqAvailable = true;
    mockState.effectSummary = '均衡 · 音效';
    mockState.rating = 0;
    mockState.hasLocalFile = false;
    mockState.castAvailable = false;
    mockState.castPhase = 'idle';
    mockState.castTarget = null;
    mockState.floatingEnabled = false;
    mockState.hasTranslation = false;
    mockState.hasRomanization = false;
    mockState.timed = true;
    mockState.deviceOs = 'android';
    for (const key of Object.keys(mockConfig)) {
        delete mockConfig[key];
    }
    mockCopy.mockResolvedValue(undefined);
});

afterEach(() => {
    act(() => renderer.unmount());
});

describe('合并后的单页结构', () => {
    it('歌曲头 + 五格快捷键 + 四段；不再有「更多」与封面重复的下载 / 评论 / 收藏 / 音乐库 / 下一首', () => {
        mockState.castAvailable = true;
        render();
        expect(texts()).toEqual(expect.arrayContaining([
            '示例歌曲',
            '示例歌手 · 示例专辑',
            'nowPlayingMenu.sections.play',
            'nowPlayingMenu.sections.lyric',
            'nowPlayingMenu.sections.device',
            'nowPlayingMenu.sections.song',
        ]));
        expect(quickActions()).toEqual([
            'folder-plus',
            'share-2',
            'star',
            'SleepTimerQuickAction',
            'PlaybackRateQuickAction',
        ]);
        const labels = rowLabels();
        for (const removed of [
            'common.download',
            'musicItemOptionsPanel.actions.viewComment',
            'common.more',
            'musicDetail.tools.favorite',
            'musicDetail.tools.dislike',
            'musicItemOptionsPanel.actions.favorite',
            'discover.library',
            'musicItemOptionsPanel.actions.addToQueue',
            'musicItemOptionsPanel.actions.playNext',
        ]) {
            expect(labels).not.toContain(removed);
        }
    });

    it('原两份菜单重合的项各只出现一次：搜索歌词 / 编辑歌词 / 投放', () => {
        mockState.castAvailable = true;
        render();
        const labels = rowLabels();
        expect(labels.filter(label => label === 'musicDetail.searchLyric')).toHaveLength(1);
        expect(
            labels.filter(
                label => label === 'musicItemOptionsPanel.actions.editLyric',
            ),
        ).toHaveLength(1);
        expect(labels.filter(label => label === 'cast.entry')).toHaveLength(1);
    });

    it('动作行覆盖播放 / 歌词 / 投放 / 歌曲四段，信息行带复制图标', () => {
        mockState.castAvailable = true;
        mockState.hasLocalFile = true;
        render();
        expect(rowLabels()).toEqual([
            'musicDetail.quality',
            'media.audioEffect.title',
            'musicDetail.lyricTools.offset',
            'musicDetail.lyricTools.fontSize',
            'musicDetail.lyricTools.color',
            'musicDetail.searchLyric',
            'musicDetail.lyricTools.floatingLyric',
            'musicDetail.copyLyric',
            'musicItemOptionsPanel.actions.editLyric',
            'musicDetail.lyricTools.floatingLyricSettings',
            'cast.entry',
            'musicItemOptionsPanel.actions.editTags.label',
            'musicItemOptionsPanel.actions.audioInfo.label',
            'musicItemOptionsPanel.info.artist',
            'musicItemOptionsPanel.info.album',
            'musicItemOptionsPanel.info.source',
            'musicItemOptionsPanel.info.id',
            'musicItemOptionsPanel.actions.deleteFile',
        ]);
        const copyRows = rows().filter(node => node.props.trailingIcon === 'copy');
        expect(copyRows).toHaveLength(4);
    });

    it('首页 extraItems：单独成「推荐」段并排在最前；点了先收面板再执行', () => {
        const refresh = jest.fn((..._args: unknown[]) => undefined);
        render([{ icon: 'refresh-cw', label: 'discover.refresh', onPress: refresh }]);
        expect(texts()).toContain('nowPlayingMenu.sections.recommend');
        expect(rowLabels()[0]).toBe('discover.refresh');
        expect(rowOf('discover.refresh')?.props).toMatchObject({
            icon: 'refresh-cw',
            separatorBefore: false,
        });
        act(() => rowOf('discover.refresh')?.props.onPress());
        expect(close).toHaveBeenCalledTimes(1);
        expect(refresh).toHaveBeenCalledTimes(1);
    });

    it('没有 extraItems 时不出现「推荐」段', () => {
        render();
        expect(texts()).not.toContain('nowPlayingMenu.sections.recommend');
    });
});

describe('播放段', () => {
    it('音质行：行尾写当前音质，点了先收面板再开音质选择器', () => {
        render();
        expect(rowOf('musicDetail.quality')?.props).toMatchObject({
            icon: 'audio-lines',
            value: 'media.quality.super',
            disabled: false,
        });
        act(() => rowOf('musicDetail.quality')?.props.onPress());
        expect(close).toHaveBeenCalledTimes(1);
        expect(mockShowQuality).toHaveBeenCalledWith('super');
    });

    it('本地来源：音质行置灰', () => {
        mockState.music = { ...ITEM, platform: 'local' };
        render();
        expect(rowOf('musicDetail.quality')?.props.disabled).toBe(true);
    });

    it('音效可用：列音效行（行尾是当前摘要），点了走音效入口；倍速仍在快捷键里', () => {
        render();
        const effect = rowOf('media.audioEffect.title');
        expect(effect?.props).toMatchObject({
            icon: 'sliders-vertical',
            value: '均衡 · 音效',
        });
        act(() => effect?.props.onPress());
        expect(close).toHaveBeenCalledTimes(1);
        expect(mockOpenAudioEffect).toHaveBeenCalledTimes(1);
        expect(quickActions()).toContain('PlaybackRateQuickAction');
    });

    it('音效不可用：不列音效行，倍速快捷键仍在', () => {
        mockState.eqAvailable = false;
        render();
        expect(rowLabels()).not.toContain('media.audioEffect.title');
        expect(quickActions()).toContain('PlaybackRateQuickAction');
    });
});

describe('歌词段', () => {
    it('纯文本歌词：时间偏移置灰；其余歌词行照常打开各自面板', () => {
        mockState.timed = false;
        render();
        expect(rowOf('musicDetail.lyricTools.offset')?.props.disabled).toBe(true);
        act(() => rowOf('musicDetail.lyricTools.fontSize')?.props.onPress());
        expect(mockShowLyricFontSize).toHaveBeenCalledTimes(1);
        act(() => rowOf('musicDetail.lyricTools.color')?.props.onPress());
        expect(mockShowLyricColor).toHaveBeenCalledTimes(1);
        act(() => rowOf('musicDetail.searchLyric')?.props.onPress());
        expect(mockShowLyricSearch).toHaveBeenCalledWith({ item: ITEM });
    });

    it('歌词溢出项：点了先收面板再执行原动作', () => {
        render();
        act(() => rowOf('musicDetail.copyLyric')?.props.onPress());
        expect(close).toHaveBeenCalledTimes(1);
        expect(mockLyricMoreOnPress).toHaveBeenCalledTimes(1);
    });

    it('翻译 / 音译：没有对应内容就不列；有则是开关，按最新配置翻转且不收面板', () => {
        render();
        expect(rowLabels()).not.toContain('musicDetail.lyricTools.translate');
        expect(rowLabels()).not.toContain('musicDetail.lyricTools.romanization');
        act(() => renderer.unmount());

        mockState.hasTranslation = true;
        mockState.hasRomanization = true;
        mockConfig['lyric.showTranslation'] = true;
        mockConfig['lyric.showRomanization'] = false;
        render();
        const translate = rowOf('musicDetail.lyricTools.translate');
        expect(translate?.props).toMatchObject({
            icon: 'languages',
            toggle: true,
            selected: true,
        });
        // 面板开着时别处已把它关掉：翻转要基于最新值
        mockConfig['lyric.showTranslation'] = false;
        act(() => translate?.props.onPress());
        expect(mockSet).toHaveBeenCalledWith('lyric.showTranslation', true);
        expect(close).not.toHaveBeenCalled();

        const romanization = rowOf('musicDetail.lyricTools.romanization');
        expect(romanization?.props).toMatchObject({
            icon: 'romanization',
            toggle: true,
            selected: false,
        });
        mockConfig['lyric.showRomanization'] = true;
        act(() => romanization?.props.onPress());
        expect(mockSet).toHaveBeenCalledWith('lyric.showRomanization', false);
    });

    it('Android 才列悬浮歌词开关与设置；iOS 不列', () => {
        render();
        const floating = rowOf('musicDetail.lyricTools.floatingLyric');
        expect(floating?.props).toMatchObject({
            icon: 'captions',
            toggle: true,
            selected: false,
        });
        act(() => floating?.props.onPress());
        expect(mockToggleFloating).toHaveBeenCalledTimes(1);
        expect(rowLabels()).toContain(
            'musicDetail.lyricTools.floatingLyricSettings',
        );
        act(() => renderer.unmount());

        mockState.deviceOs = 'ios';
        render();
        expect(rowLabels()).not.toContain('musicDetail.lyricTools.floatingLyric');
        // 悬浮歌词设置来自共用溢出项列表，iOS 下真实 hook 不会返回它；这里只核对开关不出现
    });
});

describe('投放段', () => {
    it('支持投放时列出，行尾写正在投放的设备；点了先收面板再开投放面板', () => {
        mockState.castAvailable = true;
        mockState.castPhase = 'casting';
        mockState.castTarget = { name: '客厅音箱' };
        render();
        const castRow = rowOf('cast.entry');
        expect(castRow?.props).toMatchObject({ icon: 'cast', value: '客厅音箱' });
        act(() => castRow?.props.onPress());
        expect(close).toHaveBeenCalledTimes(1);
        expect(mockShowCast).toHaveBeenCalledTimes(1);
    });

    it('不支持投放时没有设备段', () => {
        render();
        expect(rowLabels()).not.toContain('cast.entry');
        expect(texts()).not.toContain('nowPlayingMenu.sections.device');
    });
});

describe('歌曲段', () => {
    it('插件未下载的歌：只有音频信息与四条信息复制行，没有编辑标签 / 删除文件', () => {
        render();
        expect(rowLabels()).not.toContain(
            'musicItemOptionsPanel.actions.editTags.label',
        );
        expect(rowLabels()).not.toContain(
            'musicItemOptionsPanel.actions.deleteFile',
        );
        expect(rowOf('musicItemOptionsPanel.actions.audioInfo.label')?.props)
            .toMatchObject({ icon: 'info' });
    });

    it('本地来源或有本地文件：列编辑标签；仅有本地文件才列删除文件（危险行）', () => {
        mockState.hasLocalFile = true;
        render();
        expect(rowLabels()).toContain(
            'musicItemOptionsPanel.actions.editTags.label',
        );
        expect(rowOf('musicItemOptionsPanel.actions.deleteFile')?.props)
            .toMatchObject({ icon: 'trash-2', danger: true });
        act(() => renderer.unmount());

        mockState.hasLocalFile = false;
        mockState.music = { ...ITEM, platform: 'local' };
        render();
        expect(rowLabels()).toContain(
            'musicItemOptionsPanel.actions.editTags.label',
        );
        expect(rowLabels()).not.toContain(
            'musicItemOptionsPanel.actions.deleteFile',
        );
    });

    it('信息行点按复制并给成功回执；失败给错误回执', async () => {
        render();
        await act(async () => rowOf('musicItemOptionsPanel.info.artist')?.props.onPress());
        expect(mockCopy).toHaveBeenCalledWith('示例歌手');
        expect(mockToast).toHaveBeenCalledWith('feedback.copied', {
            type: 'success',
        });
        mockCopy.mockRejectedValueOnce(new Error('denied'));
        await act(async () => rowOf('musicItemOptionsPanel.info.id')?.props.onPress());
        expect(mockCopy).toHaveBeenLastCalledWith('1874650223');
        expect(mockToast).toHaveBeenLastCalledWith(
            'feedback.operationFailed',
            { type: 'error' },
        );
    });

    it('编辑标签 / 音频信息：先收面板再按 ticket 导航', () => {
        mockState.hasLocalFile = true;
        render();
        act(() =>
            rowOf('musicItemOptionsPanel.actions.editTags.label')?.props.onPress(),
        );
        expect(close).toHaveBeenCalledTimes(1);
        expect(mockNavigate).toHaveBeenCalledWith('TagEditor', {
            ticket: '1874650223',
        });
        act(() =>
            rowOf('musicItemOptionsPanel.actions.audioInfo.label')?.props.onPress(),
        );
        expect(mockNavigate).toHaveBeenCalledWith('AudioInfo', {
            ticket: '1874650223',
        });
    });

    it('删除文件：先收面板再走共用确认 / 权限 / 删除流程', () => {
        mockState.hasLocalFile = true;
        render();
        act(() =>
            rowOf('musicItemOptionsPanel.actions.deleteFile')?.props.onPress(),
        );
        expect(close).toHaveBeenCalledTimes(1);
        expect(mockDeleteFile).toHaveBeenCalledWith(
            expect.objectContaining({
                item: ITEM,
                title: '示例歌曲',
                isLocal: false,
            }),
        );
    });
});

describe('快捷键', () => {
    it('添加到歌单：先收面板再开歌单选择且标为已添加', () => {
        render();
        act(() => quickByIcon('folder-plus')?.props.onPress());
        expect(close).toHaveBeenCalledTimes(1);
        expect(mockShowAddToPlaylist).toHaveBeenCalledWith({
            items: [ITEM],
            markAdded: true,
        });
    });

    it('分享：直接走全屏海报（exclusive 替换本面板）', () => {
        render();
        act(() => quickByIcon('share-2')?.props.onPress());
        expect(mockShowShare).toHaveBeenCalledWith(
            {
                title: '示例歌曲',
                artist: '示例歌手',
                artwork: ITEM.artwork,
            },
            { behavior: 'exclusive' },
        );
        expect(close).not.toHaveBeenCalled();
    });

    it('评分：未评分显示文案，已评分显示星星并强调；点了先收面板再开评分面板', () => {
        render();
        expect(quickByIcon('star')?.props).toMatchObject({
            label: 'musicItemOptionsPanel.actions.rating.label',
            accent: false,
        });
        act(() => quickByIcon('star')?.props.onPress());
        expect(close).toHaveBeenCalledTimes(1);
        expect(mockShowRating).toHaveBeenCalledWith({ item: ITEM });
        act(() => renderer.unmount());

        mockState.rating = 3;
        render();
        expect(quickByIcon('star')?.props).toMatchObject({
            label: '★★★',
            accent: true,
            accessibilityValue: '3',
        });
    });
});

describe('当前无歌曲', () => {
    it('不渲染快捷键与歌曲段；音质 / 搜索歌词置灰，歌词设置仍可打开', () => {
        mockState.music = null;
        render();
        expect(renderer.root.findAllByType('QuickActionRow' as never)).toHaveLength(0);
        expect(texts()).not.toContain('nowPlayingMenu.sections.song');
        expect(rowOf('musicDetail.quality')?.props.disabled).toBe(true);
        expect(rowOf('musicDetail.searchLyric')?.props.disabled).toBe(true);
        act(() => rowOf('musicDetail.lyricTools.color')?.props.onPress());
        expect(mockShowLyricColor).toHaveBeenCalledTimes(1);
    });
});
