/**
 * 引擎遥测与输出设备桥：音频信息页 / 频谱可视化 / 音频输出页用的只读端口
 * 页面不直接 import `@/native/*`，统一经此（core 层包装原生桥）
 */
import { useEffect, useState } from 'react';

import { audioEngine, type FxStats } from '@/native/audioEngine';
import { audioOutput, type AudioOutputDevice } from '@/native/audioOutput';

export type { FxStats } from '@/native/audioEngine';
export type {
    AudioOutputDevice,
    AudioOutputKind,
} from '@/native/audioOutput';

/** 原生频谱的频段数（与 OpenFxEngine.SPECTRUM_BANDS 约定一致） */
export const SPECTRUM_BAND_COUNT = 64;
/** 频谱轮询间隔（ms）：原生每约 23ms 刷新一次，20fps 轮询足够顺滑 */
export const SPECTRUM_POLL_MS = 50;
/** 频谱图默认展示的柱数 */
export const SPECTRUM_BARS = 40;

/** 读取音效处理器诊断统计（原生读后清零） */
export async function readFxStats(): Promise<FxStats> {
    return audioEngine.fxGetStats();
}

/** 读取实时频谱（0..1 的对数频段幅值；取不到返回空数组） */
export async function readSpectrum(): Promise<number[]> {
    try {
        return await audioEngine.fxGetSpectrum();
    } catch {
        return [];
    }
}

/** 把若干频段峰值合并成 count 根柱子（相邻频段取最大值） */
export function downsampleBands(
    bands: readonly number[],
    count: number,
): number[] {
    if (count <= 0) {
        return [];
    }
    if (bands.length === 0) {
        return new Array<number>(count).fill(0);
    }
    if (bands.length === count) {
        return [...bands];
    }
    const out: number[] = [];
    for (let i = 0; i < count; i += 1) {
        const from = Math.floor((i * bands.length) / count);
        const to = Math.max(
            from + 1,
            Math.floor(((i + 1) * bands.length) / count),
        );
        let peak = 0;
        for (let j = from; j < to && j < bands.length; j += 1) {
            const value = bands[j] ?? 0;
            if (value > peak) {
                peak = value;
            }
        }
        out.push(peak);
    }
    return out;
}

/** 实时频谱轮询：enabled=false 停止并清空；组件卸载自动停 */
export function useSpectrumBands(enabled = true): readonly number[] {
    const [bands, setBands] = useState<readonly number[]>([]);
    useEffect(() => {
        if (!enabled) {
            setBands([]);
            return;
        }
        let alive = true;
        let timer: ReturnType<typeof setTimeout> | null = null;
        const poll = async () => {
            const next = await readSpectrum();
            if (!alive) {
                return;
            }
            if (next.length > 0) {
                setBands(next);
            }
            timer = setTimeout(() => {
                void poll();
            }, SPECTRUM_POLL_MS);
        };
        void poll();
        return () => {
            alive = false;
            if (timer) {
                clearTimeout(timer);
            }
        };
    }, [enabled]);
    return bands;
}

/** 当前音频输出设备 */
export function getOutputDevice(): Promise<AudioOutputDevice> {
    return audioOutput.getCurrent();
}

/** 订阅输出设备变化（插拔耳机 / 蓝牙连接断开） */
export function subscribeOutputDevice(
    cb: (device: AudioOutputDevice) => void,
): () => void {
    return audioOutput.subscribe(cb);
}
