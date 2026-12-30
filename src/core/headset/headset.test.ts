/**
 * 耳机 / 蓝牙自动化单测：按键配置下发、连接自动恢复、待恢复记忆清理、命令记录与清空
 */
jest.mock('@/infra/device', () => ({ os: 'android' }));
jest.mock('@/infra/storage', () => {
    const data = new Map<string, unknown>();
    return {
        getOrCreateMMKV: jest.fn(() => ({})),
        getObject: jest.fn((_store: unknown, key: string) => data.get(key)),
        setObject: jest.fn(
            (_store: unknown, key: string, value: unknown) => {
                data.set(key, value);
            },
        ),
    };
});

const mockSetHeadsetKeyConfig = jest.fn();
const mockRemoteListeners = new Set<(event: { command: string }) => void>();
const mockOutputState: {
    listener: ((device: unknown) => void) | null;
} = { listener: null };
const mockGetCurrent = jest.fn();

jest.mock('@/native/audioEngine', () => ({
    audioEngine: {
        setHeadsetKeyConfig: (...args: unknown[]) =>
            mockSetHeadsetKeyConfig(...args),
        onRemote: (cb: (event: { command: string }) => void) => {
            mockRemoteListeners.add(cb);
            return () => {
                mockRemoteListeners.delete(cb);
            };
        },
    },
}));

jest.mock('@/native/audioOutput', () => ({
    audioOutput: {
        getCurrent: () => mockGetCurrent(),
        subscribe: (cb: (device: unknown) => void) => {
            mockOutputState.listener = cb;
            return () => {
                if (mockOutputState.listener === cb) {
                    mockOutputState.listener = null;
                }
            };
        },
    },
}));

import { clearHeadsetLog, getHeadsetLog } from './log';

import { HeadsetAutomation, RESUME_PENDING_TTL_MS } from '.';

import type { IConfig } from '@/core/config';
import type {
    AudioOutputDevice,
    AudioOutputKind,
} from '@/native/audioOutput';

function device(kind: AudioOutputKind, name = ''): AudioOutputDevice {
    return { kind, name, id: -1, sampleRateHz: 0, framesPerBuffer: 0 };
}

function makeConfig(values: Record<string, unknown>) {
    const listeners = new Map<string, Set<() => void>>();
    const config = {
        get: (key: string) => values[key],
        subscribe: (keys: readonly string[], cb: () => void) => {
            for (const key of keys) {
                let set = listeners.get(key);
                if (!set) {
                    set = new Set();
                    listeners.set(key, set);
                }
                set.add(cb);
            }
            return () => {
                for (const key of keys) {
                    listeners.get(key)?.delete(cb);
                }
            };
        },
    };
    const fire = (keys: readonly string[]) => {
        for (const key of keys) {
            listeners.get(key)?.forEach(cb => cb());
        }
    };
    return { config: config as unknown as IConfig, values, fire };
}

function makePlayer(initialState: string) {
    let state = initialState;
    const listeners = new Set<(state: string) => void>();
    const setState = (next: string) => {
        state = next;
        listeners.forEach(cb => cb(next));
    };
    const play = jest.fn(async () => {
        setState('playing');
    });
    const player = {
        getPlaybackState: () => state,
        play,
        subscribePlaybackState: (cb: (state: string) => void) => {
            listeners.add(cb);
            return () => {
                listeners.delete(cb);
            };
        },
    };
    return { player, play, setState };
}

async function start(
    values: Record<string, unknown> = {},
    initialState = 'playing',
) {
    mockGetCurrent.mockResolvedValue(device('speaker'));
    const cfg = makeConfig({
        'headset.respondToMediaKeys': true,
        'headset.keyActions': undefined,
        'playback.autoResumeBluetooth': false,
        'playback.autoResumeWired': false,
        ...values,
    });
    const p = makePlayer(initialState);
    const service = new HeadsetAutomation({
        config: cfg.config,
        player: p.player,
    });
    service.setup();
    await Promise.resolve();
    await Promise.resolve();
    return { ...cfg, ...p, service };
}

function changeDevice(kind: AudioOutputKind, name = ''): void {
    mockOutputState.listener?.(device(kind, name));
}

describe('core/headset', () => {
    beforeEach(() => {
        mockSetHeadsetKeyConfig.mockClear();
        mockGetCurrent.mockReset();
        mockRemoteListeners.clear();
        mockOutputState.listener = null;
        clearHeadsetLog();
    });

    it('启动时同步按键配置，配置变更后重发', async () => {
        const ctx = await start();
        expect(mockSetHeadsetKeyConfig).toHaveBeenLastCalledWith(
            true,
            'default|default|default|default',
        );
        ctx.values['headset.respondToMediaKeys'] = false;
        ctx.values['headset.keyActions'] = {
            click: 'next',
            doubleClick: 'default',
            tripleClick: 'default',
            longPress: 'togglePlay',
        };
        ctx.fire(['headset.keyActions']);
        expect(mockSetHeadsetKeyConfig).toHaveBeenLastCalledWith(
            false,
            'next|default|default|togglePlay',
        );
        ctx.service.dispose();
    });

    it('离开耳机后重连：蓝牙开关开着且处于暂停时自动恢复', async () => {
        const ctx = await start({ 'playback.autoResumeBluetooth': true });
        changeDevice('bluetooth', 'Buds');
        expect(ctx.play).not.toHaveBeenCalled();
        changeDevice('speaker');
        ctx.setState('paused');
        changeDevice('bluetooth', 'Buds');
        expect(ctx.play).toHaveBeenCalledTimes(1);
        expect(getHeadsetLog()[0]).toMatchObject({
            kind: 'resume',
            device: 'bluetooth',
        });
        expect(getHeadsetLog().some(e => e.kind === 'device')).toBe(true);
        ctx.service.dispose();
    });

    it('是否恢复按新连上的设备类型区分：有线 / USB 看另一开关', async () => {
        const ctx = await start({ 'playback.autoResumeWired': true });
        changeDevice('wired');
        changeDevice('speaker');
        ctx.setState('paused');
        changeDevice('usb');
        expect(ctx.play).toHaveBeenCalledTimes(1);
        expect(getHeadsetLog()[0]).toMatchObject({
            kind: 'resume',
            device: 'usb',
        });
        ctx.service.dispose();
    });

    it('对应开关关闭时不恢复', async () => {
        const ctx = await start({ 'playback.autoResumeBluetooth': false });
        changeDevice('bluetooth');
        changeDevice('speaker');
        ctx.setState('paused');
        changeDevice('bluetooth');
        expect(ctx.play).not.toHaveBeenCalled();
        ctx.service.dispose();
    });

    it('断开瞬间原生已先暂停（3 秒内）仍记为待恢复', async () => {
        const ctx = await start({ 'playback.autoResumeBluetooth': true });
        changeDevice('bluetooth');
        // 原生 becoming-noisy 先到：状态先变暂停，设备回调随后到
        ctx.setState('paused');
        changeDevice('speaker');
        changeDevice('bluetooth');
        expect(ctx.play).toHaveBeenCalledTimes(1);
        ctx.service.dispose();
    });

    it('离开后超过有效期不再恢复', async () => {
        const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
        const ctx = await start({ 'playback.autoResumeBluetooth': true });
        changeDevice('bluetooth');
        changeDevice('speaker');
        ctx.setState('paused');
        nowSpy.mockReturnValue(1_000_000 + RESUME_PENDING_TTL_MS + 1);
        changeDevice('bluetooth');
        expect(ctx.play).not.toHaveBeenCalled();
        nowSpy.mockRestore();
        ctx.service.dispose();
    });

    it('用户在扬声器上手动起播后清掉待恢复，不再自动恢复', async () => {
        const ctx = await start({ 'playback.autoResumeBluetooth': true });
        changeDevice('bluetooth');
        changeDevice('speaker');
        ctx.setState('paused');
        // 手动在扬声器上继续播放，随后又暂停
        ctx.setState('playing');
        ctx.setState('paused');
        changeDevice('bluetooth');
        expect(ctx.play).not.toHaveBeenCalled();
        ctx.service.dispose();
    });

    it('远端命令写入记录（duck 不记），清空后为空；dispose 后退订', async () => {
        const ctx = await start();
        mockRemoteListeners.forEach(cb => cb({ command: 'next' }));
        mockRemoteListeners.forEach(cb => cb({ command: 'duck' }));
        expect(getHeadsetLog().map(e => e.kind)).toEqual(['command']);
        expect(getHeadsetLog()[0]).toMatchObject({ command: 'next' });
        clearHeadsetLog();
        expect(getHeadsetLog()).toHaveLength(0);
        ctx.service.dispose();
        expect(mockRemoteListeners.size).toBe(0);
        expect(mockOutputState.listener).toBeNull();
    });
});
