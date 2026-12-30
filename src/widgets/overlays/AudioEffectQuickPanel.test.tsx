/**
 * 音效快捷面板：均衡器一行显示当前真正在用的预设名（含 AutoEq 大库曲线与生效中的设备 / 歌曲预设），
 * 查不到具体曲线时才回落「自定义」
 */
import React from 'react';
import {
    act,
    create,
    type ReactTestRenderer,
    type ReactTestRendererJSON,
} from 'react-test-renderer';

import { showAudioEffectQuickPanel } from './AudioEffectQuickPanel';

interface Summary {
    id: string;
    kind: 'eq';
    builtin: boolean;
    name: string;
}

const mockState: {
    eqPresetId: string | null;
    eqSummary: Summary | null;
    activeKey: string | null;
    bindings: Array<{
        scope: { type: 'device'; device: string };
        label?: string;
        updatedAt: number;
        eq: unknown;
    }>;
} = {
    eqPresetId: null,
    eqSummary: null,
    activeKey: null,
    bindings: [],
};

jest.mock('react-native-reanimated', () => ({
    __esModule: true,
    default: { View: 'AnimatedView' },
}));
jest.mock('@/components/hooks/usePressFade', () => ({
    usePressFade: () => ({
        overlayStyle: {},
        onPressIn: () => undefined,
        onPressOut: () => undefined,
    }),
}));
jest.mock('@/components/overlay', () => ({ definePanel: (view: unknown) => view }));
jest.mock('@/components/ui/Button', () => ({ Button: 'Button' }));
jest.mock('@/components/ui/Icon', () => ({ Icon: 'Icon' }));
jest.mock('@/components/ui/Text', () => ({ Text: 'Text' }));
jest.mock('@/core/audioEffect', () => ({
    scopeKey: (scope: { type: string; device?: string }) =>
        `${scope.type}:${scope.device ?? ''}`,
    useActiveEqBindingKey: () => mockState.activeKey,
    useEqBindings: () => mockState.bindings,
    useCurrentEffectId: () => null,
    useEffectPresets: () => [],
    useEqPresetId: () => mockState.eqPresetId,
    useEqPresetSummary: () => mockState.eqSummary,
}));
jest.mock('@/design', () => ({
    borderWidth: { hairline: 1 },
    layout: { hitTarget: 48, listRowMinHeight: 56, screenGutter: 16 },
    space: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, '3xl': 48 },
    useColors: () => ({ border: '#000', ripple: '#eee' }),
}));
jest.mock('@/i18n', () => ({ useT: () => (key: string) => key }));
jest.mock('@/infra/navigation', () => ({ navigationRef: { navigate: jest.fn() } }));
jest.mock('@/widgets/audioEffect/effectIcon', () => ({
    effectIconOf: () => 'icon',
}));
jest.mock('@/widgets/audioEffect/EqMiniCurve', () => ({ EqMiniCurve: 'EqMiniCurve' }));
jest.mock('@/widgets/audioEffect/VolumeBoostRow', () => ({
    VolumeBoostRow: 'VolumeBoostRow',
}));
jest.mock('@/widgets/cast/CastLatencyNotice', () => ({
    CastLatencyNotice: 'CastLatencyNotice',
}));
jest.mock('@/widgets/hooks/useEqBindingLabel', () => ({
    useEqBindingLabel: () => (binding: { label?: string }) => binding.label ?? 'fallback',
}));
jest.mock('@/widgets/hooks/usePresetLabel', () => ({
    usePresetLabel: () => (preset: { name: string }) => preset.name,
}));
jest.mock('@/widgets/overlays/EffectPickerPanel', () => ({
    showEffectPickerPanel: jest.fn(),
}));
jest.mock('@/widgets/overlays/EqPresetPanel', () => ({
    showEqPresetPanel: jest.fn(),
}));

const Panel = showAudioEffectQuickPanel as unknown as React.ComponentType<{
    payload: undefined;
    close: () => void;
}>;

type JsonNode = ReactTestRendererJSON | ReactTestRendererJSON[];

let renderer!: ReactTestRenderer;

function render() {
    act(() => {
        renderer = create(<Panel payload={undefined} close={jest.fn()} />);
    });
}

function hasText(text: string): boolean {
    const tree = renderer.toJSON();
    const walk = (node: JsonNode | string | null): boolean => {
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
        return (node.children ?? []).some(child => walk(child as JsonNode));
    };
    return walk(tree);
}

beforeEach(() => {
    jest.clearAllMocks();
    mockState.eqPresetId = null;
    mockState.eqSummary = null;
    mockState.activeKey = null;
    mockState.bindings = [];
});

afterEach(() => {
    act(() => renderer.unmount());
});

it('当前是 AutoEq 大库曲线时显示曲线名，不显示「自定义」', () => {
    mockState.eqPresetId = 'builtin/autoeq-sony-wh1000xm5';
    mockState.eqSummary = {
        id: 'builtin/autoeq-sony-wh1000xm5',
        kind: 'eq',
        builtin: true,
        name: 'WH-1000XM5',
    };
    render();
    expect(hasText('WH-1000XM5')).toBe(true);
    expect(hasText('media.audioEffect.custom')).toBe(false);
});

it('具体曲线可解析时优先显示曲线名，不被生效中的设备预设名盖住', () => {
    mockState.eqPresetId = 'builtin/autoeq-sony-wh1000xm5';
    mockState.eqSummary = {
        id: 'builtin/autoeq-sony-wh1000xm5',
        kind: 'eq',
        builtin: true,
        name: 'WH-1000XM5',
    };
    mockState.activeKey = 'device:xiaomi speaker-8084';
    mockState.bindings = [
        {
            scope: { type: 'device', device: 'xiaomi speaker-8084' },
            label: 'Xiaomi Speaker-8084',
            updatedAt: 0,
            eq: {},
        },
    ];
    render();
    expect(hasText('WH-1000XM5')).toBe(true);
    expect(hasText('Xiaomi Speaker-8084')).toBe(false);
});

it('纯自定义但生效中的设备预设有名时显示设备预设名', () => {
    mockState.activeKey = 'device:xiaomi speaker-8084';
    mockState.bindings = [
        {
            scope: { type: 'device', device: 'xiaomi speaker-8084' },
            label: 'Xiaomi Speaker-8084',
            updatedAt: 0,
            eq: {},
        },
    ];
    render();
    expect(hasText('Xiaomi Speaker-8084')).toBe(true);
    expect(hasText('media.audioEffect.custom')).toBe(false);
});

it('没有预设也没有生效绑定时才显示「自定义」', () => {
    render();
    expect(hasText('media.audioEffect.custom')).toBe(true);
});
