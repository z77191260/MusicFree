/**
 * audioOutput 桥适配层：平台守卫、裸事件解包与未知值收敛
 * 非 Android 恒回报内置输出、订阅 no-op；Android 缺模块时按内置输出降级
 */
const mockGetOutputDevice = jest.fn();
const mockOnOutputDeviceChange = jest.fn();

interface NativeBridgeMock {
    default: unknown;
}

function loadBridge(os: 'android' | 'ios', native: unknown) {
    let bridge: typeof import('./audioOutput') | undefined;
    jest.isolateModules(() => {
        jest.doMock('react-native', () => ({ Platform: { OS: os } }));
        const spec: NativeBridgeMock = { default: native };
        jest.doMock('./specs/NativeAudioOutput', () => ({
            __esModule: true,
            default: spec.default,
        }));
        bridge = require('./audioOutput') as typeof import('./audioOutput');
    });
    return bridge!;
}

const native = {
    getOutputDevice: (...args: unknown[]) => mockGetOutputDevice(...args),
    onOutputDeviceChange: (...args: unknown[]) =>
        mockOnOutputDeviceChange(...args),
};

describe('audioOutput 桥', () => {
    beforeEach(() => {
        mockGetOutputDevice.mockReset();
        mockOnOutputDeviceChange.mockReset();
    });

    it('非 Android：回报内置输出，不碰原生；订阅 no-op', async () => {
        const bridge = loadBridge('ios', native);
        expect(bridge.audioOutput.supported).toBe(false);
        await expect(bridge.audioOutput.getCurrent()).resolves.toEqual({
            kind: 'speaker',
            name: '',
            id: -1,
            sampleRateHz: 0,
            framesPerBuffer: 0,
        });
        const cb = jest.fn();
        const off = bridge.audioOutput.subscribe(cb);
        expect(typeof off).toBe('function');
        off();
        expect(mockGetOutputDevice).not.toHaveBeenCalled();
        expect(mockOnOutputDeviceChange).not.toHaveBeenCalled();
    });

    it('Android：归一化设备；事件解包；取消订阅移除监听', async () => {
        mockGetOutputDevice.mockResolvedValue({
            kind: 'bluetooth',
            name: 'WH-1000XM4',
            id: 42,
            sampleRateHz: 48000,
            framesPerBuffer: 192,
        });
        const remove = jest.fn();
        let listener: ((event: unknown) => void) | undefined;
        mockOnOutputDeviceChange.mockImplementation((cb: (e: unknown) => void) => {
            listener = cb;
            return { remove };
        });
        const bridge = loadBridge('android', native);
        expect(bridge.audioOutput.supported).toBe(true);
        await expect(bridge.audioOutput.getCurrent()).resolves.toEqual({
            kind: 'bluetooth',
            name: 'WH-1000XM4',
            id: 42,
            sampleRateHz: 48000,
            framesPerBuffer: 192,
        });
        const cb = jest.fn();
        const off = bridge.audioOutput.subscribe(cb);
        listener!({ kind: 'usb', name: 'DAC', id: 7 });
        expect(cb).toHaveBeenCalledWith({
            kind: 'usb',
            name: 'DAC',
            id: 7,
            sampleRateHz: 0,
            framesPerBuffer: 0,
        });
        off();
        expect(remove).toHaveBeenCalledTimes(1);
    });

    it('Android：未知类别、缺失或非法字段收敛为安全值', async () => {
        mockGetOutputDevice.mockResolvedValue({
            kind: 'hdmi',
            name: null,
            id: Number.NaN,
        });
        const bridge = loadBridge('android', native);
        await expect(bridge.audioOutput.getCurrent()).resolves.toEqual({
            kind: 'other',
            name: '',
            id: -1,
            sampleRateHz: 0,
            framesPerBuffer: 0,
        });
        mockGetOutputDevice.mockResolvedValue({
            kind: 'wired',
            name: 'Type-C',
            id: 3,
            sampleRateHz: 44100,
            framesPerBuffer: -5,
        });
        await expect(bridge.audioOutput.getCurrent()).resolves.toEqual({
            kind: 'wired',
            name: 'Type-C',
            id: 3,
            sampleRateHz: 44100,
            framesPerBuffer: 0,
        });
    });

    it('Android 缺模块（注册漏 / 旧外壳）：按内置输出降级，不抛错不拖垮音效', async () => {
        const bridge = loadBridge('android', null);
        expect(bridge.audioOutput.supported).toBe(true);
        await expect(bridge.audioOutput.getCurrent()).resolves.toEqual({
            kind: 'speaker',
            name: '',
            id: -1,
            sampleRateHz: 0,
            framesPerBuffer: 0,
        });
        const cb = jest.fn();
        const off = bridge.audioOutput.subscribe(cb);
        expect(typeof off).toBe('function');
        off();
    });
});
