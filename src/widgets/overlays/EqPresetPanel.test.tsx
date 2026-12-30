/**
 * 均衡预设面板：顶部搜索框 + 网格浏览全部 AutoEq 曲线；搜索同时匹配内置 / 音效包预设
 */
import React from 'react';
import {
    act,
    create,
    type ReactTestRenderer,
    type ReactTestRendererJSON,
} from 'react-test-renderer';

import { showEqPresetPanel } from './EqPresetPanel';

import type { EqPresetPanelOptions } from './EqPresetPanel';

const mockFx = { selectEqPreset: jest.fn() };
const mockRecordRecent = jest.fn();
const mockToggleFavorite = jest.fn();
const mockState = {
    presetId: null as string | null,
    recents: [] as string[],
    favorites: [] as string[],
};
const mockLibrary = [
    { id: 'sony-wh1000xm5', brand: 'Sony', name: 'WH-1000XM5' },
    { id: 'sennheiser-hd650', brand: 'Sennheiser', name: 'HD 650' },
];
const mockLocalOptions = [
    { presetId: 'builtin/pop', label: 'pop' },
    { presetId: null, label: 'custom' },
];

jest.mock('@/components/overlay', () => ({ definePanel: (view: unknown) => view }));
jest.mock('@/components/ui/Icon', () => ({ Icon: 'Icon' }));
jest.mock('@/components/ui/IconButton', () => ({
    IconButton: 'IconButton',
    iconButtonEdgeInset: (n: number) => n,
}));
jest.mock('@/components/ui/Input', () => ({ Input: 'Input' }));
jest.mock('@/components/ui/Text', () => ({ Text: 'Text' }));
jest.mock('@/core/audioEffect', () => ({
    get audioEffect() {
        return mockFx;
    },
    browseAutoEq: (limit: number) => mockLibrary.slice(0, limit),
    recommendAutoEq: () => [mockLibrary[0]],
    searchAutoEq: (query: string) =>
        mockLibrary.filter(p =>
            `${p.brand} ${p.name}`.toLowerCase().includes(query.toLowerCase()),
        ),
    useAutoEqLibrary: () => mockLibrary,
    recordAutoEqRecent: (id: string) => mockRecordRecent(id),
    toggleAutoEqFavorite: (id: string) => mockToggleFavorite(id),
    useAutoEqRecents: () => mockState.recents,
    useAutoEqFavorites: () => mockState.favorites,
    useEqPresetId: () => mockState.presetId,
    useEqPresetSummary: (id: string | null) => {
        if (!id) {
            return null;
        }
        const curve = mockLibrary.find(p => `builtin/autoeq-${p.id}` === id);
        if (curve) {
            return { id, kind: 'eq', builtin: true, name: curve.name };
        }
        const local = mockLocalOptions.find(o => o.presetId === id);
        return local
            ? { id, kind: 'eq', builtin: true, name: local.label }
            : null;
    },
    useOutputDevice: () => ({ name: 'Sony WH-1000XM5' }),
}));
jest.mock('@/design', () => ({
    borderWidth: { hairline: 1 },
    fontSize: { sm: 13 },
    layout: { screenGutter: 16 },
    lineHeightMultiplier: { normal: 1.4 },
    opacity: { pressed: 0.7 },
    radius: { lg: 12 },
    space: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, '3xl': 40 },
    useColors: () => ({
        primary: '#00f',
        primarySoft: '#ccf',
        surfaceVariant: '#eee',
    }),
}));
jest.mock('@/i18n', () => ({ useT: () => (key: string) => key }));
jest.mock('@/widgets/audioEffect/EqMiniCurve', () => ({
    EqMiniCurve: 'EqMiniCurve',
}));
jest.mock('@/widgets/autoEqPackTransfer', () => ({
    exportAutoEqPackToFile: jest.fn(),
    importAutoEqPackFromFile: jest.fn(),
}));
jest.mock('@/widgets/hooks/useEqPresetOptions', () => ({
    useEqPresetOptions: () => mockLocalOptions,
}));
jest.mock('@/widgets/hooks/usePresetLabel', () => ({
    usePresetLabel: () => (preset: { name: string }) => preset.name,
}));

const Panel = showEqPresetPanel as unknown as React.ComponentType<{
    payload: EqPresetPanelOptions | undefined;
    close: () => void;
}>;

type JsonNode = ReactTestRendererJSON;

let renderer!: ReactTestRenderer;

function render(payload?: EqPresetPanelOptions) {
    act(() => {
        renderer = create(<Panel payload={payload} close={jest.fn()} />);
    });
}

/** 某个可点的曲线块（按无障碍名找 Pressable） */
function tile(label: string) {
    return renderer.root.findAll(
        node =>
            node.props.accessibilityLabel === label &&
            typeof node.props.onPress === 'function',
    )[0];
}

function hasText(text: string): boolean {
    const tree = renderer.toJSON();
    const walk = (node: JsonNode | JsonNode[] | null | string): boolean => {
        if (!node) {
            return false;
        }
        if (typeof node === 'string') {
            return node === text;
        }
        if (Array.isArray(node)) {
            return node.some(walk);
        }
        if (node.type === 'Text' && node.children?.join('') === text) {
            return true;
        }
        return (node.children ?? []).map(c => walk(c as JsonNode)).some(Boolean);
    };
    return walk(tree);
}

function searchInput() {
    return renderer.root.findByProps({
        placeholder: 'eqPresetPanel.searchPlaceholder',
    });
}

beforeEach(() => {
    jest.clearAllMocks();
    mockState.presetId = null;
    mockState.recents = [];
    mockState.favorites = [];
});

afterEach(() => {
    act(() => renderer.unmount());
});

it('默认展示为当前设备推荐与全部 AutoEq 曲线，点块即应用对应预设', () => {
    render();
    expect(hasText('autoEqPanel.recommended')).toBe(true);
    const hd650 = tile('HD 650')!;
    act(() => hd650.props.onPress());
    expect(mockFx.selectEqPreset).toHaveBeenCalledWith(
        'builtin/autoeq-sennheiser-hd650',
    );
});

it('当前选中曲线显示勾选态', () => {
    mockState.presetId = 'builtin/autoeq-sony-wh1000xm5';
    render();
    // 曲线库里的曲线保持全量浏览（由列表滚动到所在行），不填搜索词
    expect(searchInput().props.value).toBe('');
    const selected = renderer.root.findAll(
        node => node.props.accessibilityLabel === 'WH-1000XM5' && node.props.accessibilityRole === 'radio',
    )[0]!;
    expect(selected.props.accessibilityState).toEqual({ checked: true });
});

it('当前是内置风格预设时，打开即用预设名搜索定位到它并高亮', () => {
    mockState.presetId = 'builtin/pop';
    render();
    expect(searchInput().props.value).toBe('pop');
    const selected = renderer.root.findAll(
        node => node.props.accessibilityLabel === 'pop' && node.props.accessibilityRole === 'radio',
    )[0]!;
    expect(selected.props.accessibilityState).toEqual({ checked: true });
});

it('搜索同时匹配内置预设与耳机曲线', () => {
    render();
    act(() => searchInput().props.onChangeText('pop'));
    expect(tile('pop')).toBeTruthy();
    expect(tile('HD 650')).toBeUndefined();
    act(() => tile('pop')!.props.onPress());
    expect(mockFx.selectEqPreset).toHaveBeenCalledWith('builtin/pop');

    act(() => searchInput().props.onChangeText('hd 650'));
    expect(tile('HD 650')).toBeTruthy();
    expect(hasText('eqPresetPanel.resultCount')).toBe(true);
});

it('没有匹配时显示空态', () => {
    render();
    act(() => searchInput().props.onChangeText('zzz'));
    expect(hasText('autoEqPanel.empty')).toBe(true);
});

it('有收藏与最近使用时列表头显示对应区块，点块应用并记入最近使用', () => {
    mockState.recents = ['sennheiser-hd650'];
    mockState.favorites = ['sony-wh1000xm5'];
    render();
    expect(hasText('autoEqPanel.favorites')).toBe(true);
    expect(hasText('autoEqPanel.recent')).toBe(true);
    act(() => tile('HD 650')!.props.onPress());
    expect(mockFx.selectEqPreset).toHaveBeenCalledWith(
        'builtin/autoeq-sennheiser-hd650',
    );
    expect(mockRecordRecent).toHaveBeenCalledWith('sennheiser-hd650');
});

it('点曲线左上角星标切换收藏', () => {
    render();
    const star = renderer.root.findAll(
        node =>
            node.props.accessibilityLabel === 'autoEqPanel.a11y.favoriteAdd' &&
            typeof node.props.onPress === 'function',
    )[0]!;
    expect(star.props.accessibilityState).toEqual({ selected: false });
    act(() => star.props.onPress());
    expect(mockToggleFavorite).toHaveBeenCalledWith('sony-wh1000xm5');
});

it('已收藏的曲线星标显示为选中态', () => {
    mockState.favorites = ['sennheiser-hd650'];
    render();
    const stars = renderer.root.findAll(
        node =>
            node.props.accessibilityLabel === 'autoEqPanel.a11y.favoriteRemove' &&
            typeof node.props.onPress === 'function',
    );
    expect(stars.length).toBeGreaterThan(0);
    expect(stars[0]!.props.accessibilityState).toEqual({ selected: true });
});
