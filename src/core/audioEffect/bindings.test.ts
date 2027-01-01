import {
    MAX_BINDINGS,
    cloneEq,
    cloneEffect,
    effectStateEqual,
    eqStateEqual,
    normalizeDeviceName,
    normalizeScope,
    readBindings,
    removeBinding,
    resolveBinding,
    scopeKey,
    trackKeyOf,
    trackLabelOf,
    upsertBinding,
} from './bindings';

import type { EqBinding, OutputKind } from './bindings';
import type { EqState } from './types';

const zero = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

function eqCurve(value: number): EqState {
    return { gains: zero.map(() => value) };
}

function binding(scope: EqBinding['scope'], value: number, at: number): EqBinding {
    return { scope, eq: eqCurve(value), updatedAt: at };
}

function ctx(
    output: OutputKind,
    device?: string,
    track?: string,
): { output: OutputKind; device?: string; track?: string } {
    return { output, device, track };
}

describe('设备名 / 歌曲键归一', () => {
    it('设备名小写、去首尾、压缩空白', () => {
        expect(normalizeDeviceName('  WH-1000XM4  ')).toBe('wh-1000xm4');
        expect(normalizeDeviceName('Galaxy  Buds   Pro')).toBe(
            'galaxy buds pro',
        );
    });

    it('歌曲键：歌名 + 歌手归一，歌名为空返回 undefined', () => {
        expect(trackKeyOf({ title: ' 晴天 ', artist: '周杰伦' })).toBe(
            '晴天|周杰伦',
        );
        expect(trackKeyOf({ title: 'Hello', artist: undefined })).toBe(
            'hello|',
        );
        expect(trackKeyOf({ title: '   ', artist: 'X' })).toBeUndefined();
        expect(trackKeyOf({})).toBeUndefined();
    });

    it('歌曲展示名保留原样大小写', () => {
        expect(trackLabelOf({ title: '晴天', artist: '周杰伦' })).toBe(
            '晴天 — 周杰伦',
        );
        expect(trackLabelOf({ title: '晴天' })).toBe('晴天');
    });

    it('作用域校验：非法 / 空设备名 / 空歌曲键被拒', () => {
        expect(normalizeScope({ type: 'device', device: '  ' })).toBeUndefined();
        expect(normalizeScope({ type: 'track', track: '' })).toBeUndefined();
        expect(normalizeScope({ type: 'output', output: 'hdmi' })).toBeUndefined();
        expect(normalizeScope({ type: 'device', device: ' WH-1000XM4 ' })).toEqual({
            type: 'device',
            device: 'wh-1000xm4',
        });
        expect(normalizeScope({ type: 'output', output: 'bluetooth' })).toEqual({
            type: 'output',
            output: 'bluetooth',
        });
        expect(normalizeScope(null)).toBeUndefined();
    });
});

describe('绑定表读回校验', () => {
    it('非数组 / 垃圾 → 空表', () => {
        expect(readBindings(undefined)).toEqual([]);
        expect(readBindings('x')).toEqual([]);
        expect(readBindings([null, 1, 'a'])).toEqual([]);
    });

    it('坏作用域 / 坏曲线丢弃，好项保留', () => {
        const raw = [
            { scope: { type: 'output', output: 'bluetooth' }, eq: { gains: zero }, updatedAt: 100 },
            { scope: { type: 'output', output: 'nope' }, eq: { gains: zero } },
            { scope: { type: 'device', device: 'Sony' }, eq: { gains: [1, 2] } },
            { scope: { type: 'device', device: 'Sony' }, eq: { gains: zero }, updatedAt: 5, label: '  WH  ' },
        ];
        const out = readBindings(raw);
        expect(out).toHaveLength(2);
        expect(out[1]).toMatchObject({
            scope: { type: 'device', device: 'sony' },
            updatedAt: 5,
            label: 'WH',
        });
    });

    it('同键后者覆盖前者；超上限截断', () => {
        const dup = readBindings([
            { scope: { type: 'output', output: 'speaker' }, eq: { gains: zero }, updatedAt: 1 },
            { scope: { type: 'output', output: 'speaker' }, eq: { gains: zero.map(() => 2) }, updatedAt: 2 },
        ]);
        expect(dup).toHaveLength(1);
        expect(dup[0]?.eq.gains[0]).toBe(2);
        expect(dup[0]?.updatedAt).toBe(2);

        const many = Array.from({ length: MAX_BINDINGS + 5 }, (_, i) => ({
            scope: { type: 'track', track: `t${i}` },
            eq: { gains: zero },
        }));
        expect(readBindings(many)).toHaveLength(MAX_BINDINGS);
    });
});

describe('绑定解析优先级', () => {
    const bindings: EqBinding[] = [
        binding({ type: 'output', output: 'bluetooth' }, 1, 1),
        binding({ type: 'device', device: 'wh-1000xm4' }, 2, 2),
        binding({ type: 'track', track: '晴天|周杰伦' }, 3, 3),
    ];

    it('歌曲 > 设备 > 输出类型', () => {
        expect(
            resolveBinding(bindings, ctx('bluetooth', 'WH-1000XM4', '晴天|周杰伦'))
                ?.eq.gains[0],
        ).toBe(3);
        expect(
            resolveBinding(bindings, ctx('bluetooth', 'WH-1000XM4', '别的|某人'))
                ?.eq.gains[0],
        ).toBe(2);
        expect(
            resolveBinding(bindings, ctx('bluetooth', '其他设备'))?.eq.gains[0],
        ).toBe(1);
        expect(resolveBinding(bindings, ctx('speaker'))).toBeUndefined();
    });

    it('设备名大小写 / 空白不影响命中', () => {
        expect(
            resolveBinding(bindings, ctx('speaker', '  wh-1000xm4  '))?.eq
                .gains[0],
        ).toBe(2);
    });
});

describe('绑定增删', () => {
    it('upsert 覆盖同键并更新时间，不改原数组', () => {
        const before: EqBinding[] = [
            binding({ type: 'device', device: 'airpods' }, 1, 10),
        ];
        const after = upsertBinding(
            before,
            { type: 'device', device: 'AirPods' },
            eqCurve(4),
            20,
            'AirPods',
        );
        expect(before[0]?.eq.gains[0]).toBe(1);
        expect(after).toHaveLength(1);
        expect(after[0]).toMatchObject({
            eq: { gains: zero.map(() => 4) },
            updatedAt: 20,
            label: 'AirPods',
        });
    });

    it('超过上限时丢弃最久未更新的', () => {
        let list: EqBinding[] = [];
        for (let i = 0; i < MAX_BINDINGS; i++) {
            list = upsertBinding(
                list,
                { type: 'track', track: `track-${i}` },
                eqCurve(i),
                i + 1,
            );
        }
        const next = upsertBinding(
            list,
            { type: 'track', track: 'new' },
            eqCurve(9),
            999,
        );
        expect(next).toHaveLength(MAX_BINDINGS);
        expect(next.some(b => scopeKey(b.scope) === 'track:track-0')).toBe(false);
        expect(next.some(b => scopeKey(b.scope) === 'track:new')).toBe(true);
    });

    it('remove 按 scopeKey 删除', () => {
        const list = [
            binding({ type: 'output', output: 'wired' }, 1, 1),
            binding({ type: 'device', device: 'usb dac' }, 2, 2),
        ];
        const next = removeBinding(list, 'output:wired');
        expect(next).toHaveLength(1);
        expect(scopeKey(next[0]!.scope)).toBe('device:usb dac');
    });

    it('eqStateEqual / cloneEq 比较与隔离', () => {
        expect(eqStateEqual(eqCurve(1), eqCurve(1))).toBe(true);
        expect(eqStateEqual(eqCurve(1), eqCurve(2))).toBe(false);
        expect(
            eqStateEqual({ gains: zero, presetId: 'builtin/pop' }, eqCurve(0)),
        ).toBe(false);
        const source = eqCurve(3);
        const copy = cloneEq(source);
        copy.gains[0] = 9;
        expect(source.gains[0]).toBe(3);
    });
});

describe('EQ + 音效绑定', () => {
    it('upsertBinding 保存音效并与 EQ 一起读回', () => {
        const effect = { presetId: 'builtin/3d', knobs: { 'builtin/3d': { width: 0.6 } } };
        const next = upsertBinding(
            [],
            { type: 'device', device: 'WH-1000XM4' },
            eqCurve(2),
            100,
            'wh-1000xm4',
            effect,
        );
        expect(next[0]!.effect).toEqual(effect);
        expect(readBindings(JSON.parse(JSON.stringify(next)))[0]!.effect).toEqual(
            effect,
        );
    });

    it('旧绑定没有 effect 时保持只锁 EQ', () => {
        const legacy = [{ scope: { type: 'output', output: 'bluetooth' }, eq: eqCurve(1), updatedAt: 1 }];
        const parsed = readBindings(legacy);
        expect(parsed).toHaveLength(1);
        expect(parsed[0]!.effect).toBeUndefined();
    });

    it('effectStateEqual / cloneEffect 按预设与旋钮比较并隔离', () => {
        const a = { presetId: 'p', knobs: { p: { k: 0.5 } } };
        const b = { presetId: 'p', knobs: { p: { k: 0.5 } } };
        expect(effectStateEqual(a, b)).toBe(true);
        expect(effectStateEqual(a, { knobs: {} })).toBe(false);
        const copy = cloneEffect(a);
        copy.knobs.p!.k = 0.9;
        expect(a.knobs.p!.k).toBe(0.5);
    });
});
