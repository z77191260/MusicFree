/**
 * 音频输出设备桥适配层：包裹裸 codegen spec（`./specs/NativeAudioOutput`）。
 * 纯桥：只做平台守卫、裸 string → 语义类型的回填与事件解包。
 * 正式代码经 core/audioEffect 用，禁直接 import `./specs`；按设备切均衡的业务留 core
 * Android-only：非 Android 恒回报内置输出、订阅 no-op；Android 缺模块（注册漏 / 旧外壳）也按内置输出降级，
 * 不抛错——输出设备只影响按设备切均衡，不该拖垮音效初始化
 */
import { Platform } from 'react-native';

import Native from './specs/NativeAudioOutput';

export type Unsubscribe = () => void;

/** 输出设备类别：内置外放 / 有线耳机 / 蓝牙 / USB / 其他 */
export type AudioOutputKind = 'speaker' | 'wired' | 'bluetooth' | 'usb' | 'other';

/** 当前音频输出设备（跨桥快照） */
export interface AudioOutputDevice {
    kind: AudioOutputKind;
    /** 系统给的设备名（蓝牙 / USB 的产品名）；内置扬声器或取不到时为空串 */
    name: string;
    /** AudioDeviceInfo.id；无设备时为 -1 */
    id: number;
    /** 系统输出采样率（Hz），取不到为 0 */
    sampleRateHz: number;
    /** 系统输出缓冲帧数，取不到为 0 */
    framesPerBuffer: number;
}

/** 原生模块缺失时按内置输出降级，不让音效初始化失败 */
const supported = Platform.OS === 'android';
const fallback: AudioOutputDevice = {
    kind: 'speaker',
    name: '',
    id: -1,
    sampleRateHz: 0,
    framesPerBuffer: 0,
};
const noop: Unsubscribe = () => {};

const KINDS: readonly AudioOutputKind[] = [
    'speaker',
    'wired',
    'bluetooth',
    'usb',
    'other',
];

function toKind(raw: string): AudioOutputKind {
    return (KINDS as readonly string[]).includes(raw)
        ? (raw as AudioOutputKind)
        : 'other';
}

function normalize(raw: {
    kind: string;
    name?: string | null;
    id?: number | null;
    sampleRateHz?: number | null;
    framesPerBuffer?: number | null;
}): AudioOutputDevice {
    return {
        kind: toKind(raw.kind),
        name: typeof raw.name === 'string' ? raw.name : '',
        id: typeof raw.id === 'number' && Number.isFinite(raw.id) ? raw.id : -1,
        sampleRateHz:
            typeof raw.sampleRateHz === 'number' &&
            Number.isFinite(raw.sampleRateHz) &&
            raw.sampleRateHz > 0
                ? raw.sampleRateHz
                : 0,
        framesPerBuffer:
            typeof raw.framesPerBuffer === 'number' &&
            Number.isFinite(raw.framesPerBuffer) &&
            raw.framesPerBuffer > 0
                ? raw.framesPerBuffer
                : 0,
    };
}

export const audioOutput = {
    supported,
    /** 此刻的音频输出设备；非 Android / 模块缺失时给内置输出 */
    getCurrent: async (): Promise<AudioOutputDevice> => {
        if (!supported || !Native) {
            return fallback;
        }
        return normalize(await Native.getOutputDevice());
    },
    /** 订阅输出设备变化（插拔耳机 / 蓝牙连接断开）；非 Android / 模块缺失时 no-op */
    subscribe: (cb: (device: AudioOutputDevice) => void): Unsubscribe => {
        if (!supported || !Native) {
            return noop;
        }
        const sub = Native.onOutputDeviceChange(event => cb(normalize(event)));
        return () => sub.remove();
    },
};
