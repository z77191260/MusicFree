/**
 * 耳机 / 蓝牙命令记录：最近若干条设备切换 / 自动恢复 / 媒体命令（独立 MMKV 持久化，不进备份）
 */
import { useSyncExternalStore } from 'react';

export const HEADSET_STORE_ID = 'music.Headset';
export const HEADSET_LOG_KEY = 'log';
export const HEADSET_LOG_VERSION = 1;
/** 最多保留的记录条数（越新越靠前） */
export const MAX_HEADSET_LOG_ENTRIES = 40;

/** 一条命令记录：设备切换 / 自动恢复 / 远端媒体命令 */
export type HeadsetLogEntry =
    | { at: number; kind: 'device'; device: string; name: string }
    | { at: number; kind: 'resume'; device: string }
    | { at: number; kind: 'command'; command: string };

interface HeadsetLogData {
    version: number;
    entries: HeadsetLogEntry[];
}

/** 懒加载存储模块：避免仅导入本模块的测试（未 mock RNFS）在模块初始化时失败 */
function storage(): typeof import('@/infra/storage') {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@/infra/storage');
}

function isValidEntry(value: unknown): value is HeadsetLogEntry {
    if (typeof value !== 'object' || value === null) {
        return false;
    }
    const entry = value as Record<string, unknown>;
    if (typeof entry.at !== 'number' || !Number.isFinite(entry.at)) {
        return false;
    }
    if (entry.kind === 'device') {
        return (
            typeof entry.device === 'string' && typeof entry.name === 'string'
        );
    }
    if (entry.kind === 'resume') {
        return typeof entry.device === 'string';
    }
    if (entry.kind === 'command') {
        return typeof entry.command === 'string';
    }
    return false;
}

let state: readonly HeadsetLogEntry[] | null = null;
const listeners = new Set<() => void>();

function load(): readonly HeadsetLogEntry[] {
    try {
        const store = storage();
        const raw = store.getObject<unknown>(
            store.getOrCreateMMKV(HEADSET_STORE_ID),
            HEADSET_LOG_KEY,
        );
        if (typeof raw !== 'object' || raw === null) {
            return [];
        }
        const data = raw as Partial<HeadsetLogData>;
        if (
            data.version !== HEADSET_LOG_VERSION ||
            !Array.isArray(data.entries)
        ) {
            return [];
        }
        return data.entries.filter(isValidEntry).slice(0, MAX_HEADSET_LOG_ENTRIES);
    } catch {
        return [];
    }
}

function ensure(): readonly HeadsetLogEntry[] {
    if (state === null) {
        state = load();
    }
    return state;
}

function commit(next: readonly HeadsetLogEntry[]): void {
    state = next;
    try {
        const store = storage();
        store.setObject(
            store.getOrCreateMMKV(HEADSET_STORE_ID),
            HEADSET_LOG_KEY,
            {
                version: HEADSET_LOG_VERSION,
                entries: [...next],
            } satisfies HeadsetLogData,
        );
    } catch {
        // best-effort：写盘失败仅退化为会话内有效
    }
    listeners.forEach(cb => cb());
}

/** 当前命令记录（最新在前，只读快照） */
export function getHeadsetLog(): readonly HeadsetLogEntry[] {
    return ensure();
}

/** 追加一条记录（超过上限丢弃最旧的） */
export function appendHeadsetLog(entry: HeadsetLogEntry): void {
    commit([entry, ...ensure()].slice(0, MAX_HEADSET_LOG_ENTRIES));
}

/** 清空记录 */
export function clearHeadsetLog(): void {
    commit([]);
}

function subscribe(cb: () => void): () => void {
    listeners.add(cb);
    return () => {
        listeners.delete(cb);
    };
}

/** React 订阅：命令记录 */
export function useHeadsetLog(): readonly HeadsetLogEntry[] {
    return useSyncExternalStore(subscribe, ensure, ensure);
}
