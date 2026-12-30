/**
 * 歌曲星级评分（1–5 星）：独立 MMKV 持久化（music.Ratings）+ React 订阅
 * 评分按 mediaKey(platform+id) 存；同时保存歌曲快照供「最高评分」自动分类直接出列表
 */
import { useSyncExternalStore } from 'react';

import { coerceMusicItem } from '@/utils/media';

import type { MediaRef, MusicItem } from '@/types';

export const RATINGS_STORE_ID = 'music.Ratings';
export const RATINGS_KEY = 'ratings';
export const MAX_RATED_TRACKS = 2000;

/** 懒加载存储模块：避免仅导入本模块的测试（未 mock RNFS）在模块初始化时失败 */
function storage(): typeof import('@/infra/storage') {
    return require('@/infra/storage');
}

/** 与 utils/media 的 mediaKey 同一编码（JSON 数组），此处内联避免仅导入本模块的单测需补 mock */
function ratingKey(ref: MediaRef): string {
    return JSON.stringify([ref.platform, ref.id]);
}

export interface RatingEntry {
    /** 1–5 */
    rating: number;
    item: MusicItem;
    /** 最近评分时间戳（ms） */
    at: number;
}

export type RatingMap = Readonly<Record<string, RatingEntry>>;

let state: RatingMap | null = null;
const listeners = new Set<() => void>();

function isValidEntry(value: unknown): value is RatingEntry {
    if (typeof value !== 'object' || value === null) {
        return false;
    }
    const entry = value as Partial<RatingEntry>;
    return (
        typeof entry.rating === 'number' &&
        Number.isFinite(entry.rating) &&
        entry.rating >= 1 &&
        entry.rating <= 5 &&
        typeof entry.at === 'number' &&
        Number.isFinite(entry.at) &&
        entry.item !== undefined &&
        coerceMusicItem(entry.item) !== null
    );
}

function load(): RatingMap {
    try {
        const store = storage();
        const raw = store.getObject<unknown>(
            store.getOrCreateMMKV(RATINGS_STORE_ID),
            RATINGS_KEY,
        );
        if (typeof raw !== 'object' || raw === null) {
            return {};
        }
        const result: Record<string, RatingEntry> = {};
        for (const [key, value] of Object.entries(raw)) {
            if (!isValidEntry(value)) {
                continue;
            }
            const item = coerceMusicItem(value.item);
            if (!item) {
                continue;
            }
            result[key] = {
                rating: Math.round(value.rating),
                item,
                at: value.at,
            };
        }
        return result;
    } catch {
        return {};
    }
}

function ensure(): RatingMap {
    if (state === null) {
        state = load();
    }
    return state;
}

function commit(next: RatingMap): void {
    state = next;
    try {
        const store = storage();
        store.setObject(
            store.getOrCreateMMKV(RATINGS_STORE_ID),
            RATINGS_KEY,
            next,
        );
    } catch {
        // best-effort：写盘失败仅退化为会话内有效
    }
    listeners.forEach(cb => cb());
}

function prune(map: Record<string, RatingEntry>): Record<string, RatingEntry> {
    const entries = Object.entries(map);
    if (entries.length <= MAX_RATED_TRACKS) {
        return map;
    }
    entries.sort((a, b) => b[1].at - a[1].at);
    return Object.fromEntries(entries.slice(0, MAX_RATED_TRACKS));
}

/** 取某首歌的星级；未评分返回 0 */
export function getRating(item: MediaRef): number {
    return ensure()[ratingKey(item)]?.rating ?? 0;
}

/** 设置星级（0 或越界 = 清除评分） */
export function setRating(item: MusicItem, rating: number): void {
    const clean = coerceMusicItem(item);
    if (!clean) {
        return;
    }
    const key = ratingKey(clean);
    const current = ensure();
    const clamped = Number.isFinite(rating) ? Math.round(rating) : 0;
    if (clamped < 1) {
        if (!current[key]) {
            return;
        }
        const next = { ...current };
        delete next[key];
        commit(next);
        return;
    }
    const value = Math.min(5, clamped);
    if (current[key]?.rating === value) {
        return;
    }
    commit(
        prune({
            ...current,
            [key]: { rating: value, item: clean, at: Date.now() },
        }),
    );
}

/** 清除全部评分 */
export function clearRatings(): void {
    if (Object.keys(ensure()).length === 0) {
        return;
    }
    commit({});
}

function subscribe(cb: () => void): () => void {
    listeners.add(cb);
    return () => {
        listeners.delete(cb);
    };
}

/** React 订阅：全部评分表 */
export function useRatings(): RatingMap {
    return useSyncExternalStore(subscribe, ensure, ensure);
}

/** React 订阅：单曲星级 */
export function useRating(item: MediaRef): number {
    const map = useRatings();
    return map[ratingKey(item)]?.rating ?? 0;
}

/** 按星级从高到低（同星按最近评分倒序）返回已评分曲目 */
export function listTopRated(): RatingEntry[] {
    return Object.values(ensure()).sort(
        (a, b) => b.rating - a.rating || b.at - a.at,
    );
}
