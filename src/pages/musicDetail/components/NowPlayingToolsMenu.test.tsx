/**
 * 播放页工具入口：顶栏「收藏 + 更多」与底部 Dock / 宽屏的「更多」键
 * 两者都只负责打开合并后的播放页菜单（NowPlayingMenuPanel），主页面的细节在该面板的测试里覆盖
 */
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { NowPlayingMoreButton, NowPlayingToolsMenu } from './NowPlayingToolsMenu';

import type { ActionSheetItem } from '@/widgets/overlays/ActionSheetPanel';

const mockState = {
    music: { platform: '示例插件', id: '1', title: '示例歌曲' } as
        | { platform: string; id: string; title: string }
        | null,
    favorited: false,
};
const mockToggleFavorite = jest.fn((_item: unknown) => Promise.resolve());
const mockShowMenu = jest.fn();
const mockShowToast = jest.fn();

jest.mock('@/components/overlay', () => ({
    showToast: (...args: unknown[]) => mockShowToast(...args),
}));
jest.mock('@/components/ui/IconButton', () => ({ IconButton: 'IconButton' }));
jest.mock('@/core/player', () => ({
    useCurrentMusic: () => mockState.music,
}));
jest.mock('@/core/playlist', () => ({
    playlist: {
        toggleFavorite: (item: unknown) => mockToggleFavorite(item),
    },
    useIsFavorite: () => mockState.favorited,
}));
jest.mock('@/design', () => ({ space: { xs: 4 } }));
jest.mock('@/i18n', () => ({ useT: () => (key: string) => key }));
jest.mock('@/widgets/overlays/NowPlayingMenuPanel', () => ({
    showNowPlayingMenuPanel: (input: unknown) => mockShowMenu(input),
}));
jest.mock('../lib/layout', () => ({ PLAYER_TOOLS_MENU_WIDTH: 88 }));

let renderer!: ReactTestRenderer;

function render(element: React.ReactElement) {
    act(() => {
        renderer = create(element);
    });
}

function buttonByLabel(label: string) {
    return renderer.root
        .findAllByType('IconButton' as never)
        .find(node => node.props.accessibilityLabel === label);
}

beforeEach(() => {
    mockState.music = { platform: '示例插件', id: '1', title: '示例歌曲' };
    mockState.favorited = false;
    mockToggleFavorite.mockClear();
    mockShowMenu.mockClear();
    mockShowToast.mockClear();
});

afterEach(() => {
    act(() => renderer.unmount());
});

it('顶栏「更多」打开合并后的播放页菜单', () => {
    render(<NowPlayingToolsMenu />);
    act(() => buttonByLabel('common.more')?.props.onPress());
    expect(mockShowMenu).toHaveBeenCalledWith({});
});

it('顶栏收藏键：已收藏实心高亮，按下切换收藏；失败给错误提示', async () => {
    mockState.favorited = true;
    render(<NowPlayingToolsMenu />);
    const heart = buttonByLabel('musicDetail.tools.favorite');
    expect(heart?.props).toMatchObject({
        icon: 'heart-filled',
        checked: true,
        tone: 'coverAccent',
    });
    mockToggleFavorite.mockRejectedValueOnce(new Error('boom'));
    await act(async () => {
        heart?.props.onPress();
    });
    expect(mockToggleFavorite).toHaveBeenCalledWith(mockState.music);
    expect(mockShowToast).toHaveBeenCalledWith(
        'feedback.operationFailed',
        { type: 'error' },
    );
});

it('收藏键：当前没有歌曲时按下无动作', () => {
    mockState.music = null;
    render(<NowPlayingToolsMenu />);
    act(() => buttonByLabel('musicDetail.tools.favorite')?.props.onPress());
    expect(mockToggleFavorite).not.toHaveBeenCalled();
});

it('Dock / 宽屏「更多」：把 extraItems 原样递进面板', () => {
    const extraItems: ActionSheetItem[] = [
        { icon: 'refresh-cw', label: 'discover.refresh', onPress: jest.fn() },
    ];
    render(<NowPlayingMoreButton extraItems={extraItems} size="lg" />);
    const more = buttonByLabel('common.more');
    expect(more?.props.size).toBe('lg');
    act(() => more?.props.onPress());
    expect(mockShowMenu).toHaveBeenCalledWith({ extraItems });
});

it('没有 extraItems 时也传空对象，不递 undefined', () => {
    render(<NowPlayingMoreButton />);
    act(() => buttonByLabel('common.more')?.props.onPress());
    expect(mockShowMenu).toHaveBeenCalledWith({});
});
