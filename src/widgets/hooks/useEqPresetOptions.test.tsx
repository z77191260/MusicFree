/**
 * 均衡预设顺序：原声、其余内置预设、音效包里的均衡预设、自定义（最后）
 */
import { act, create } from 'react-test-renderer';

import { useEqPresetOptions } from './useEqPresetOptions';

import type { EqPresetOption } from './useEqPresetOptions';

const mockPresets = [
    { id: 'builtin/pop', builtin: true, name: 'pop' },
    { id: 'builtin/flat', builtin: true, name: 'flat' },
    { id: 'builtin/rock', builtin: true, name: 'rock' },
    { id: 'demo/warm', builtin: false, name: 'Warm', packName: 'Demo', packId: 'demo' },
    {
        id: 'starlisle-autoeq-curves/autoeq-sony-wh-1000xm5',
        builtin: false,
        name: 'Sony WH-1000XM5',
        packName: 'StarIsle AutoEq',
        packId: 'starlisle-autoeq-curves',
    },
    {
        id: 'starlisle-autoeq-parametric/peq-1',
        builtin: false,
        name: 'Sony WH-1000XM5 (参数版)',
        packName: 'StarIsle AutoEq Parametric',
        packId: 'starlisle-autoeq-parametric',
    },
];

jest.mock('@/core/audioEffect', () => ({
    AUTOEQ_CURVE_PACK_ID: 'starlisle-autoeq-curves',
    AUTOEQ_PARAMETRIC_PACK_ID: 'starlisle-autoeq-parametric',
    FLAT_EQ_PRESET_ID: 'builtin/flat',
    useEqPresets: () => mockPresets,
}));
jest.mock('@/i18n', () => ({ useT: () => (key: string) => key }));
jest.mock('./usePresetLabel', () => ({
    usePresetLabel: () => (p: { name: string }) => p.name,
}));

function optionsOf(includeParametricPack = false): readonly EqPresetOption[] {
    let result: readonly EqPresetOption[] = [];
    function Probe() {
        result = useEqPresetOptions(true, includeParametricPack);
        return null;
    }
    act(() => {
        create(<Probe />);
    });
    return result;
}

it('官方 AutoEq 曲线包预设与内置曲线库重复，不进选项列表', () => {
    expect(optionsOf().map(o => o.presetId)).not.toContain(
        'starlisle-autoeq-curves/autoeq-sony-wh-1000xm5',
    );
});

it('参数版音效包预设默认不进预设条，显式包含时才出现', () => {
    expect(optionsOf().map(o => o.presetId)).not.toContain(
        'starlisle-autoeq-parametric/peq-1',
    );
    expect(optionsOf(true).map(o => o.presetId)).toContain(
        'starlisle-autoeq-parametric/peq-1',
    );
});

it('原声最前，其余内置、音效包预设随后，自定义最后', () => {
    expect(optionsOf()).toEqual([
        { presetId: 'builtin/flat', label: 'flat' },
        { presetId: 'builtin/pop', label: 'pop' },
        { presetId: 'builtin/rock', label: 'rock' },
        { presetId: 'demo/warm', label: 'Warm' },
        { presetId: null, label: 'media.audioEffect.custom' },
    ]);
});
