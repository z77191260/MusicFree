/**
 * 设备 / 歌曲预设卡片：展示当前输出与生效绑定；保存设备 / 歌曲预设；恢复全局默认；删除已存绑定
 * 子组件换成占位，只看触发的核心调用与按钮显隐
 */
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

const mockFx = {
    saveBinding: jest.fn(),
    removeBinding: jest.fn(),
    useGlobalEq: jest.fn(),
};
const mockState: {
    device: { kind: string; name: string };
    bindings: Array<{
        scope: Record<string, unknown>;
        label?: string;
        updatedAt: number;
    }>;
    activeKey: string | null;
} = {
    device: { kind: 'speaker', name: '' },
    bindings: [],
    activeKey: null,
};
const mockTrack: { current: unknown } = { current: null };

jest.mock('@/core/audioEffect', () => {
    const helpers = jest.requireActual<
        typeof import('@/core/audioEffect/bindings')
    >('@/core/audioEffect/bindings');
    return {
        get audioEffect() {
            return mockFx;
        },
        normalizeDeviceName: helpers.normalizeDeviceName,
        scopeKey: helpers.scopeKey,
        trackKeyOf: helpers.trackKeyOf,
        trackLabelOf: helpers.trackLabelOf,
        useActiveEqBindingKey: () => mockState.activeKey,
        useEqBindings: () => mockState.bindings,
        useOutputDevice: () => mockState.device,
    };
});
jest.mock('@/core/player', () => ({
    useCurrentMusic: () => mockTrack.current,
}));
jest.mock('@/components/ui/Button', () => ({ Button: 'Button' }));
jest.mock('@/components/ui/Chip', () => ({ Chip: 'Chip' }));
jest.mock('@/components/ui/Text', () => ({ Text: 'Text' }));
jest.mock('@/design', () => ({
    layout: { screenGutter: 16 },
    space: { xs: 4, sm: 8, md: 12 },
    borderWidth: { hairline: 1 },
    useColors: () => ({ border: '#000' }),
}));
jest.mock('@/i18n', () => ({
    useT: () => (key: string, params?: Record<string, unknown>) =>
        params ? `${key}${JSON.stringify(params)}` : key,
}));

import { EqBindingCard } from './EqBindingCard';

let renderer!: ReactTestRenderer;

function render() {
    act(() => {
        renderer = create(<EqBindingCard />);
    });
}

interface TestButton {
    props: { children?: unknown; onPress?: () => void };
}

function buttons(): TestButton[] {
    return renderer.root.findAllByType('Button' as never) as unknown as TestButton[];
}

function buttonWithLabel(prefix: string) {
    return buttons().find(b => String(b.props.children).startsWith(prefix));
}

function texts(): string[] {
    return renderer.root
        .findAllByType('Text' as never)
        .map(node => String(node.props.children));
}

const WH = {
    kind: 'bluetooth',
    name: 'WH-1000XM4',
};

beforeEach(() => {
    jest.clearAllMocks();
    mockState.device = { kind: 'speaker', name: '' };
    mockState.bindings = [];
    mockState.activeKey = null;
    mockTrack.current = null;
});

afterEach(() => {
    act(() => renderer.unmount());
});

it('无生效绑定：显示当前输出与提示，外放只提供「存为输出预设」和「存为歌曲预设」', () => {
    mockState.device = { kind: 'speaker', name: '' };
    mockTrack.current = { title: '问道', artist: '某歌手' };
    render();
    const all = texts().join('\n');
    expect(all).toContain('audioEffect.equalizer.binding.title');
    expect(all).toContain('outputSpeaker');
    expect(all).toContain('audioEffect.equalizer.binding.hint');
    expect(buttonWithLabel('audioEffect.equalizer.binding.restoreGlobal')).toBe(
        undefined,
    );
    expect(String(buttonWithLabel('audioEffect.equalizer.binding.saveOutput')!.props.children)).toContain(
        'outputSpeaker',
    );
    expect(buttonWithLabel('audioEffect.equalizer.binding.saveTrack')).toBeDefined();
});

it('点「存为输出预设」：作用域是标准化后的输出类别，label 用类别文案', () => {
    mockState.device = { kind: 'speaker', name: '' };
    render();
    act(() => {
        buttonWithLabel('audioEffect.equalizer.binding.saveOutput')!.props.onPress!();
    });
    expect(mockFx.saveBinding).toHaveBeenCalledWith(
        { type: 'output', output: 'speaker' },
        'audioEffect.equalizer.binding.outputSpeaker',
    );
});

it('有设备名：按具体设备保存，设备名归一后作为作用域、原文作为 label', () => {
    mockState.device = WH;
    mockTrack.current = { title: '问道', artist: '某歌手' };
    render();
    expect(texts().join('\n')).toContain('WH-1000XM4');
    expect(buttonWithLabel('audioEffect.equalizer.binding.saveDevice')).toBeDefined();
    act(() => {
        buttonWithLabel('audioEffect.equalizer.binding.saveDevice')!.props.onPress!();
    });
    expect(mockFx.saveBinding).toHaveBeenCalledWith(
        { type: 'device', device: 'wh-1000xm4' },
        'WH-1000XM4',
    );
});

it('点「存为当前歌曲预设」：歌曲键由歌名 + 歌手归一生成，label 是「歌名 — 歌手」', () => {
    mockState.device = WH;
    mockTrack.current = { title: '问道', artist: '某歌手' };
    render();
    act(() => {
        buttonWithLabel('audioEffect.equalizer.binding.saveTrack')!.props.onPress!();
    });
    expect(mockFx.saveBinding).toHaveBeenCalledWith(
        { type: 'track', track: '问道|某歌手' },
        '问道 — 某歌手',
    );
});

it('生效中的设备绑定：显示已应用与恢复全局；当前设备已绑定时不重复显示保存设备', () => {
    mockState.device = WH;
    mockState.bindings = [
        {
            scope: { type: 'device', device: 'wh-1000xm4' },
            label: 'WH-1000XM4',
            updatedAt: 1,
        },
    ];
    mockState.activeKey = 'device:wh-1000xm4';
    render();
    expect(texts().join('\n')).toContain(
        'audioEffect.equalizer.binding.applied{"label":"WH-1000XM4"}',
    );
    expect(buttonWithLabel('audioEffect.equalizer.binding.saveDevice')).toBe(
        undefined,
    );
    const restore = buttonWithLabel(
        'audioEffect.equalizer.binding.restoreGlobal',
    )!;
    act(() => {
        restore.props.onPress!();
    });
    expect(mockFx.useGlobalEq).toHaveBeenCalledTimes(1);
});

it('已保存的绑定列表：点删除走 removeBinding，生效项在 Chip 上高亮', () => {
    mockState.device = { kind: 'speaker', name: '' };
    mockState.bindings = [
        {
            scope: { type: 'device', device: 'wh-1000xm4' },
            label: 'WH-1000XM4',
            updatedAt: 1,
        },
        {
            scope: { type: 'output', output: 'wired' },
            updatedAt: 2,
        },
    ];
    mockState.activeKey = 'output:wired';
    render();
    const chips = renderer.root.findAllByType('Chip' as never);
    expect(chips).toHaveLength(2);
    expect(chips[0]!.props.label).toBe('WH-1000XM4');
    expect(chips[0]!.props.selected).toBe(false);
    expect(chips[1]!.props.label).toBe(
        'audioEffect.equalizer.binding.outputWired',
    );
    expect(chips[1]!.props.selected).toBe(true);
    act(() => {
        chips[0]!.props.onRemove();
    });
    expect(mockFx.removeBinding).toHaveBeenCalledWith('device:wh-1000xm4');
});
