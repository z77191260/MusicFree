/**
 * AutoEq 曲线库的「最近使用 / 收藏」：本机 MMKV 持久化（不进备份），只存曲线短 id
 * - 最近使用：选中曲线时记录，最新在前、去重，最多 MAX_AUTOEQ_RECENTS 条
 * - 收藏：用户显式切换，最新在前，最多 MAX_AUTOEQ_FAVORITES 条
 * - 失效 id（曲线库变动 / 来自已删除的用户曲线）在界面解析时跳过；读写前不阻塞启动
 */
import { useSyncExternalStore } from 'react';

import { autoeqById } from './spec/autoEq';
import { ID_MAX, ID_PATTERN } from './spec/limits';

export const AUTOEQ_HISTORY_STORE_ID = 'music.AutoEqHistory';
export const AUTOEQ_HISTORY_KEY = 'history';
export const AUTOEQ_HISTORY_DATA_VERSION = 1;
export const MAX_AUTOEQ_RECENTS = 24;
export const MAX_AUTOEQ_FAVORITES = 100;

interface StoredHistory {
    version: number;
    recent: readonly string[];
    favorites: readonly string[];
}

/** 懒加载存储模块：避免仅导入本模块的测试（未 mock RNFS）在模块初始化时失败 */
function storage(): typeof import('@/infra/storage') {
    return require('@/infra/storage');
}

/** 校验并去重 id 列表（保序、截断到 max） */
function normalizeIds(raw: unknown, max: number): string[] {
    if (!Array.isArray(raw)) {
        return [];
    }
    const out: string[] = [];
    const seen = new Set<string>();
    for (const item of raw) {
        if (typeof item !== 'string') {
            continue;
        }
        const id = item.trim();
        if (
            !id ||
            id.length > ID_MAX ||
            !ID_PATTERN.test(id) ||
            seen.has(id)
        ) {
            continue;
        }
        seen.add(id);
        out.push(id);
        if (out.length >= max) {
            break;
        }
    }
    return out;
}

let loaded = false;
let recents: readonly string[] = [];
let favorites: readonly string[] = [];
const listeners = new Set<() => void>();

function notify(): void {
    for (const listener of listeners) {
        listener();
    }
}

/** 读回本机持久化的最近使用 / 收藏；失败按空处理，不阻塞启动 */
function loadStoredHistory(): { recents: string[]; favorites: string[] } {
    try {
        const store = storage();
        const raw = store.getObject<unknown>(
            store.getOrCreateMMKV(AUTOEQ_HISTORY_STORE_ID),
            AUTOEQ_HISTORY_KEY,
        );
        if (typeof raw !== 'object' || raw === null) {
            return { recents: [], favorites: [] };
        }
        const data = raw as Partial<StoredHistory>;
        if (data.version !== AUTOEQ_HISTORY_DATA_VERSION) {
            return { recents: [], favorites: [] };
        }
        return {
            recents: normalizeIds(data.recent, MAX_AUTOEQ_RECENTS),
            favorites: normalizeIds(data.favorites, MAX_AUTOEQ_FAVORITES),
        };
    } catch {
        return { recents: [], favorites: [] };
    }
}

/** 惰性读回（幂等）；界面读取与记录前调用 */
function ensureAutoEqHistoryLoaded(): void {
    if (loaded) {
        return;
    }
    loaded = true;
    const stored = loadStoredHistory();
    recents = stored.recents;
    favorites = stored.favorites;
}

function persistHistory(): boolean {
    try {
        const store = storage();
        return store.setObject(
            store.getOrCreateMMKV(AUTOEQ_HISTORY_STORE_ID),
            AUTOEQ_HISTORY_KEY,
            {
                version: AUTOEQ_HISTORY_DATA_VERSION,
                recent: recents,
                favorites,
            } satisfies StoredHistory,
        );
    } catch {
        return false;
    }
}

/** 记录一次曲线使用（最新在前、去重；非当前库里的曲线忽略）；已在首位时不重复落盘 */
function recordAutoEqRecent(id: string): void {
    ensureAutoEqHistoryLoaded();
    if (!autoeqById(id) || recents[0] === id) {
        return;
    }
    recents = [id, ...recents.filter(item => item !== id)].slice(
        0,
        MAX_AUTOEQ_RECENTS,
    );
    persistHistory();
    notify();
}

/** 切换收藏；返回切换后是否为收藏态（非当前库里的曲线忽略，返回 false） */
function toggleAutoEqFavorite(id: string): boolean {
    ensureAutoEqHistoryLoaded();
    if (!autoeqById(id)) {
        return false;
    }
    const exists = favorites.includes(id);
    favorites = exists
        ? favorites.filter(item => item !== id)
        : [id, ...favorites].slice(0, MAX_AUTOEQ_FAVORITES);
    persistHistory();
    notify();
    return !exists;
}

function getAutoEqRecents(): readonly string[] {
    ensureAutoEqHistoryLoaded();
    return recents;
}

function getAutoEqFavorites(): readonly string[] {
    ensureAutoEqHistoryLoaded();
    return favorites;
}

function subscribeAutoEqHistory(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

/** 最近使用的曲线 id（最新在前；变更时引用变化触发重渲染） */
function useAutoEqRecents(): readonly string[] {
    ensureAutoEqHistoryLoaded();
    return useSyncExternalStore(
        subscribeAutoEqHistory,
        () => recents,
        () => recents,
    );
}

/** 收藏的曲线 id（最新在前） */
function useAutoEqFavorites(): readonly string[] {
    ensureAutoEqHistoryLoaded();
    return useSyncExternalStore(
        subscribeAutoEqHistory,
        () => favorites,
        () => favorites,
    );
}

/** 仅供单测：丢弃内存状态，下次访问重新从存储读取 */
function resetAutoEqHistoryForTest(): void {
    loaded = false;
    recents = [];
    favorites = [];
}

export {
    ensureAutoEqHistoryLoaded,
    getAutoEqFavorites,
    getAutoEqRecents,
    recordAutoEqRecent,
    resetAutoEqHistoryForTest,
    subscribeAutoEqHistory,
    toggleAutoEqFavorite,
    useAutoEqFavorites,
    useAutoEqRecents,
};
