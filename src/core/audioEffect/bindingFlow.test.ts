/**
 * 按输出设备 / 歌曲自动切均衡：启动解析、设备插拔、单曲绑定优先级、保存 / 恢复全局、外部改键
 * 原生引擎 / 文件系统 / 归档都是替身；每个用例重新加载模块，atom 状态互不影响
 */
import type { AudioEffect as AudioEffectClass } from '.';
import type { AudioEffectDeps, OutputDeviceSnapshot } from './types';
import type { ConfigKey, ConfigSchema, IConfig } from '@/core/config';

jest.mock('@dr.pogodin/react-native-fs', () => require('./testFakes').fakeFs);
jest.mock('@/infra/archive', () => require('./testFakes').fakeArchive);
jest.mock('expo/fetch', () => ({ fetch: require('./testFakes').fakeFetch }));
jest.mock('@/infra/paths', () => ({ basePath: '/data' }));
jest.mock('@/infra/fileSystem', () => ({
    readUtf8File: async (path: string) =>
        Buffer.from(require('./testFakes').memFs.readFile(path)).toString(
            'utf8',
        ),
}));
jest.mock('@/infra/documentPicker', () => ({ pickFile: jest.fn() }));
jest.mock('@/infra/device', () => ({ os: mockOs.value }));
jest.mock('@/native/audioEngine', () => ({ audioEngine: mockEngine }));

const mockOs = { value: 'android' };
const mockEngine = {
    fxSetChain: jest.fn(async (_json: string) => undefined),
    fxSetParam: jest.fn(),
    fxGetStats: jest.fn(async () => ({ active: true })),
    fxGetBuiltins: jest.fn(async () => ''),
};

type Store = typeof import('./store');
type AtomStore = typeof import('@/utils/atomStore');

interface FakeConfig extends IConfig {
    store: Map<string, unknown>;
    external(key: ConfigKey, value: unknown): void;
}

function makeConfig(initial: Record<string, unknown> = {}): FakeConfig {
    const store = new Map<string, unknown>(Object.entries(initial));
    const subs: { keys: readonly ConfigKey[]; cb: () => void }[] = [];
    const notify = (key: ConfigKey) =>
        subs.filter(s => s.keys.includes(key)).forEach(s => s.cb());
    return {
        store,
        get: <K extends ConfigKey>(key: K) =>
            store.get(key) as ConfigSchema[K] | undefined,
        getStored: <K extends ConfigKey>(key: K) =>
            store.get(key) as ConfigSchema[K] | undefined,
        set: <K extends ConfigKey>(key: K, value?: ConfigSchema[K]) => {
            if (value === undefined) store.delete(key);
            else store.set(key, value);
            notify(key);
        },
        isValid: <K extends ConfigKey>(
            _k: K,
            _v: unknown,
        ): _v is ConfigSchema[K] => true,
        subscribe: (keys, cb) => {
            const sub = { keys, cb };
            subs.push(sub);
            return () => subs.splice(subs.indexOf(sub), 1);
        },
        external(key, value) {
            store.set(key, value);
            notify(key);
        },
    };
}

let fx: AudioEffectClass;
let config: FakeConfig;
let atoms: Store;
let atomStore: AtomStore['atomStore'];
let now: number;
let outputCb: ((device: OutputDeviceSnapshot) => void) | undefined;
let trackCb: ((track: string | undefined) => void) | undefined;

const zero = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const curve = (v: number) => ({ gains: zero.map(() => v) });

interface StartOptions {
    output?: OutputDeviceSnapshot;
    track?: string;
}

async function start(
    initial: Record<string, unknown> = {},
    opts: StartOptions = {},
) {
    jest.resetModules();
    atoms = require('./store');
    atomStore = (require('@/utils/atomStore') as AtomStore).atomStore;
    outputCb = undefined;
    trackCb = undefined;
    now = 1000;
    const { AudioEffect } = require('./index') as typeof import('./index');
    config = makeConfig(initial);
    const deps: AudioEffectDeps = {
        config,
        isPlaying: () => true,
        getOutput: async () => opts.output ?? { kind: 'speaker', name: '' },
        subscribeOutput: cb => {
            outputCb = cb;
            return () => {
                outputCb = undefined;
            };
        },
        getTrack: () => opts.track,
        subscribeTrack: cb => {
            trackCb = cb;
            return () => {
                trackCb = undefined;
            };
        },
        now: () => now,
    };
    fx = new AudioEffect(deps);
    await fx.setup();
    await fx.whenSynced();
}

function emitOutput(device: OutputDeviceSnapshot): void {
    now += 1;
    outputCb?.(device);
}

function emitTrack(track: string | undefined): void {
    now += 1;
    trackCb?.(track);
}

function eqGains(): readonly number[] {
    return atomStore.get(atoms.eqStateAtom).gains;
}

function bindings(): readonly unknown[] {
    return config.store.get('audioEffect.bindings') as unknown[];
}

beforeEach(() => {
    mockOs.value = 'android';
    jest.clearAllMocks();
    mockEngine.fxSetChain.mockImplementation(async () => undefined);
    mockEngine.fxGetBuiltins.mockImplementation(
        async () => require('./testFixtures').BUILTIN_LIST_JSON,
    );
});

describe('启动与设备插拔', () => {
    it('启动时命中当前设备绑定：应用绑定曲线，全局默认不动', async () => {
        await start(
            {
                'audioEffect.eq': curve(0),
                'audioEffect.defaultEq': curve(0),
                'audioEffect.bindings': [
                    {
                        scope: { type: 'device', device: 'wh-1000xm4' },
                        eq: curve(2),
                        updatedAt: 1,
                        label: 'WH-1000XM4',
                    },
                ],
            },
            { output: { kind: 'bluetooth', name: 'WH-1000XM4' } },
        );
        expect(eqGains()[0]).toBe(2);
        expect(atomStore.get(atoms.activeBindingKeyAtom)).toBe(
            'device:wh-1000xm4',
        );
        expect(
            (config.store.get('audioEffect.defaultEq') as { gains: number[] })
                .gains[0],
        ).toBe(0);
        expect(
            (config.store.get('audioEffect.eq') as { gains: number[] }).gains[0],
        ).toBe(2);
    });

    it('插入有线耳机命中绑定，切回外放回全局默认', async () => {
        await start(
            {
                'audioEffect.eq': curve(0),
                'audioEffect.defaultEq': curve(0),
                'audioEffect.bindings': [
                    {
                        scope: { type: 'output', output: 'wired' },
                        eq: curve(3),
                        updatedAt: 1,
                    },
                ],
            },
            { output: { kind: 'speaker', name: '' } },
        );
        expect(eqGains()[0]).toBe(0);

        emitOutput({ kind: 'wired', name: 'Type-C Earphones' });
        expect(eqGains()[0]).toBe(3);
        expect(atomStore.get(atoms.activeBindingKeyAtom)).toBe('output:wired');
        expect(atomStore.get(atoms.outputDeviceAtom)).toEqual({
            kind: 'wired',
            name: 'Type-C Earphones',
        });

        emitOutput({ kind: 'speaker', name: '' });
        expect(eqGains()[0]).toBe(0);
        expect(atomStore.get(atoms.activeBindingKeyAtom)).toBeNull();
    });
});

describe('绑定态下调整均衡', () => {
    it('改 EQ 写回当前设备绑定，不污染全局默认', async () => {
        await start(
            {
                'audioEffect.eq': curve(2),
                'audioEffect.defaultEq': curve(0),
                'audioEffect.bindings': [
                    {
                        scope: { type: 'device', device: 'wh-1000xm4' },
                        eq: curve(2),
                        updatedAt: 1,
                    },
                ],
            },
            { output: { kind: 'bluetooth', name: 'WH-1000XM4' } },
        );
        fx.selectEqPreset('builtin/rock');
        const saved = bindings()[0] as {
            eq: { presetId?: string };
        };
        expect(saved.eq.presetId).toBe('builtin/rock');
        expect(
            (config.store.get('audioEffect.defaultEq') as { presetId?: string })
                .presetId,
        ).toBeUndefined();

        // 拔掉设备回全局默认（仍是原来的平直曲线）
        emitOutput({ kind: 'speaker', name: '' });
        expect(eqGains().every(g => g === 0)).toBe(true);
        expect(atomStore.get(atoms.eqStateAtom).presetId).toBeUndefined();
    });
});

describe('单曲绑定优先于设备绑定', () => {
    it('切歌时在歌曲绑定与设备绑定之间切换', async () => {
        await start(
            {
                'audioEffect.eq': curve(1),
                'audioEffect.defaultEq': curve(0),
                'audioEffect.bindings': [
                    {
                        scope: { type: 'output', output: 'bluetooth' },
                        eq: curve(1),
                        updatedAt: 1,
                    },
                    {
                        scope: { type: 'track', track: '晴天|周杰伦' },
                        eq: curve(4),
                        updatedAt: 2,
                    },
                ],
            },
            {
                output: { kind: 'bluetooth', name: 'WH-1000XM4' },
                track: '晴天|周杰伦',
            },
        );
        expect(eqGains()[0]).toBe(4);
        expect(atomStore.get(atoms.activeBindingKeyAtom)).toBe(
            'track:晴天|周杰伦',
        );

        emitTrack('其他|某人');
        expect(eqGains()[0]).toBe(1);
        expect(atomStore.get(atoms.activeBindingKeyAtom)).toBe(
            'output:bluetooth',
        );

        emitTrack('晴天|周杰伦');
        expect(eqGains()[0]).toBe(4);
    });
});

describe('保存 / 恢复全局', () => {
    it('保存设备绑定后调整写回绑定；恢复全局回默认并删掉绑定', async () => {
        await start(
            {
                'audioEffect.eq': curve(0),
                'audioEffect.defaultEq': curve(0),
            },
            { output: { kind: 'usb', name: 'DAC-1' } },
        );
        // 先在全局默认下调成 bass
        fx.selectEqPreset('builtin/bass');
        expect(
            (config.store.get('audioEffect.defaultEq') as { presetId?: string })
                .presetId,
        ).toBe('builtin/bass');

        fx.saveBinding(
            { type: 'device', device: 'DAC-1' },
            'DAC-1',
        );
        expect(bindings()).toHaveLength(1);
        expect(atomStore.get(atoms.activeBindingKeyAtom)).toBe('device:dac-1');

        // 绑定态下换预设：写回绑定，全局默认仍是 bass
        fx.selectEqPreset('builtin/jazz');
        expect(
            (bindings()[0] as { eq: { presetId?: string } }).eq.presetId,
        ).toBe('builtin/jazz');
        expect(
            (config.store.get('audioEffect.defaultEq') as { presetId?: string })
                .presetId,
        ).toBe('builtin/bass');

        // 恢复全局：删绑定，回到 bass
        fx.useGlobalEq();
        expect(bindings()).toHaveLength(0);
        expect(atomStore.get(atoms.eqStateAtom).presetId).toBe('builtin/bass');
        expect(atomStore.get(atoms.activeBindingKeyAtom)).toBeNull();
    });

    it('removeBinding 删除当前绑定后按优先级回退', async () => {
        await start(
            {
                'audioEffect.eq': curve(0),
                'audioEffect.defaultEq': curve(0),
                'audioEffect.bindings': [
                    {
                        scope: { type: 'device', device: 'wh-1000xm4' },
                        eq: curve(2),
                        updatedAt: 1,
                    },
                    {
                        scope: { type: 'output', output: 'bluetooth' },
                        eq: curve(1),
                        updatedAt: 2,
                    },
                ],
            },
            { output: { kind: 'bluetooth', name: 'WH-1000XM4' } },
        );
        expect(eqGains()[0]).toBe(2);
        fx.removeBinding('device:wh-1000xm4');
        expect(eqGains()[0]).toBe(1);
        expect(atomStore.get(atoms.activeBindingKeyAtom)).toBe(
            'output:bluetooth',
        );
        expect(bindings()).toHaveLength(1);
    });

    it('已有 audioEffect.eq 但没有 defaultEq 的旧数据：沿用 eq 作全局默认', async () => {
        await start(
            { 'audioEffect.eq': curve(1) },
            { output: { kind: 'speaker', name: '' } },
        );
        expect(eqGains()[0]).toBe(1);
        expect(atomStore.get(atoms.defaultEqAtom).gains[0]).toBe(1);
    });
});

describe('外部改键', () => {
    it('备份恢复写入 bindings 后按新表重新解析', async () => {
        await start(
            {
                'audioEffect.eq': curve(0),
                'audioEffect.defaultEq': curve(0),
                'audioEffect.bindings': [],
            },
            { output: { kind: 'bluetooth', name: 'WH-1000XM4' } },
        );
        expect(eqGains()[0]).toBe(0);
        config.external('audioEffect.bindings', [
            {
                scope: { type: 'device', device: 'wh-1000xm4' },
                eq: curve(3),
                updatedAt: 1,
            },
        ]);
        expect(eqGains()[0]).toBe(3);
        expect(atomStore.get(atoms.activeBindingKeyAtom)).toBe(
            'device:wh-1000xm4',
        );
    });
});
