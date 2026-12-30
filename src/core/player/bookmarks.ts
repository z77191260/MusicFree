/**
 * 播放位置书签：按歌曲身份记录上次停下的位置（秒），再次播放时续播；同时供「播放书签」自动分类列表读取
 * 独立 MMKV store（music.Bookmarks），不进备份；与 PlayerSession 的「上次会话」互补：
 * 会话只记当前这一首，书签覆盖听过的每一首。
 */
import { useSyncExternalStore } from 'react';

import { coerceMusicItem, mediaKey } from '@/utils/media';

import type { MediaRef, MusicItem } from '@/types';

export const BOOKMARKS_STORE_ID = 'music.Bookmarks';
export const BOOKMARKS_KEY = 'bookmarks';

/** 最多保留多少首书签（按更新时间淘汰最旧） */
export const MAX_BOOKMARKS = 300;

/** 位置写入落盘的节流窗口（ms）：连续播放每 3s 一次的 checkpoint 不必每次都整表落盘 */
const PERSIST_INTERVAL_MS = 8000;

/** 懒加载存储模块：避免仅导入本模块的测试（未 mock RNFS）在模块初始化时失败 */
function storage(): typeof import('@/infra/storage') {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@/infra/storage');
}

export interface BookmarkEntry {
    item: MusicItem;
    /** 相对曲首的位置（秒） */
    position: number;
    /** 曲目总时长（秒；未知为 0） */
    duration: number;
    /** 最近更新时间戳（ms） */
    updatedAt: number;
}

export type BookmarkMap = Readonly<Record<string, BookmarkEntry>>;

let state: BookmarkMap | null = null;
let lastPersistAt = 0;
let dirty = false;
const listeners = new Set<() => void>();

function isValidEntry(value: unknown): value is BookmarkEntry {
    if (typeof value !== 'object' || value === null) {
        return false;
    }
    const entry = value as Partial<BookmarkEntry>;
    return (
        typeof entry.position === 'number' &&
        Number.isFinite(entry.position) &&
        entry.position > 0 &&
        typeof entry.duration === 'number' &&
        Number.isFinite(entry.duration) &&
        typeof entry.updatedAt === 'number' &&
        Number.isFinite(entry.updatedAt) &&
        entry.item !== undefined &&
        coerceMusicItem(entry.item) !== null
    );
}

function load(): BookmarkMap {
    try {
        const store = storage();
        const raw = store.getObject<unknown>(
            store.getOrCreateMMKV(BOOKMARKS_STORE_ID),
            BOOKMARKS_KEY,
        );
        if (typeof raw !== 'object' || raw === null) {
            return {};
        }
        const result: Record<string, BookmarkEntry> = {};
        for (const [key, value] of Object.entries(raw)) {
            if (!isValidEntry(value)) {
                continue;
            }
            const item = coerceMusicItem(value.item);
            if (!item) {
                continue;
            }
            result[key] = {
                item,
                position: value.position,
                duration: value.duration,
                updatedAt: value.updatedAt,
            };
        }
        return result;
    } catch {
        return {};
    }
}

function ensure(): BookmarkMap {
    if (state === null) {
        state = load();
    }
    return state;
}

function persist(): void {
    const current = ensure();
    try {
        const store = storage();
        store.setObject(
            store.getOrCreateMMKV(BOOKMARKS_STORE_ID),
            BOOKMARKS_KEY,
            current,
        );
        lastPersistAt = Date.now();
        dirty = false;
        listeners.forEach(cb => cb());
    } catch {
        // best-effort：书签写盘失败不影响播放
    }
}

function setState(next: BookmarkMap, flush: boolean): void {
    state = next;
    dirty = true;
    if (flush || Date.now() - lastPersistAt >= PERSIST_INTERVAL_MS) {
        persist();
    }
}

function prune(map: Record<string, BookmarkEntry>): Record<string, BookmarkEntry> {
    const entries = Object.entries(map);
    if (entries.length <= MAX_BOOKMARKS) {
        return map;
    }
    entries.sort((a, b) => b[1].updatedAt - a[1].updatedAt);
    return Object.fromEntries(entries.slice(0, MAX_BOOKMARKS));
}

function ensureEntryOnce(): BookmarkMap {
    return ensure();
}

/** 读取某首歌的书签；无则 undefined */
export function getBookmark(item: MediaRef): BookmarkEntry | undefined {
    return ensureEntryOnce()[mediaKey(item)];
}

/**
 * 写入播放位置；flush=true 立即落盘并通知 UI（暂停 / 切歌 / 后台时用）
 * 位置 < 1s 忽略（开头不该覆盖已有书签）；播到结尾附近视为听完，清除书签
 */
export function saveBookmark(
    item: MusicItem,
    position: number,
    duration: number,
    flush = false,
): void {
    if (!Number.isFinite(position) || position < 1) {
        return;
    }
    const clean = coerceMusicItem(item);
    if (!clean) {
        return;
    }
    const key = mediaKey(clean);
    const current = ensure();
    const dur = Number.isFinite(duration) && duration > 0 ? duration : 0;
    if (dur > 0 && position >= dur - 1.5) {
        if (current[key]) {
            const next = { ...current };
            delete next[key];
            setState(next, flush);
        }
        return;
    }
    const entry: BookmarkEntry = {
        item: clean,
        position,
        duration: dur,
        updatedAt: Date.now(),
    };
    setState(prune({ ...current, [key]: entry }), flush);
}

/** 立即落盘挂起的书签更新并通知 UI */
export function flushBookmarks(): void {
    if (state !== null && dirty) {
        persist();
    }
}

export function removeBookmark(item: MediaRef): void {
    const key = mediaKey(item);
    const current = ensure();
    if (!current[key]) {
        return;
    }
    const next = { ...current };
    delete next[key];
    setState(next, true);
}

export function clearBookmarks(): void {
    setState({}, true);
}

/** 全部书签，按最近更新倒序 */
export function listBookmarks(): BookmarkEntry[] {
    return Object.values(ensure()).sort((a, b) => b.updatedAt - a.updatedAt);
}

function subscribe(cb: () => void): () => void {
    listeners.add(cb);
    return () => {
        listeners.delete(cb);
    };
}

/** React 订阅：按最近更新倒序的书签列表 */
export function useBookmarks(): BookmarkEntry[] {
    const map = useSyncExternalStore(subscribe, ensure, ensure);
    return Object.values(map).sort((a, b) => b.updatedAt - a.updatedAt);
}
