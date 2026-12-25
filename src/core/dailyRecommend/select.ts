/* eslint-disable no-bitwise -- 日期哈希与 PRNG 需要位运算 */
import { coerceMusicItem, mediaKey } from '@/utils/media';

import type { MusicItem } from '@/types';

/** 每日推荐歌单曲目数 */
export const DAILY_RECOMMEND_SIZE = 30;

/** 本地日期键 YYYY-MM-DD：按用户本地时区跨零点切换 */
export function localDateKey(now: number): string {
    const date = new Date(now);
    const pad = (value: number) => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
        date.getDate(),
    )}`;
}

/** 距下一个本地零点还有多少毫秒（至少 1s，避免定时器紧密空转） */
export function msUntilNextLocalMidnight(now: number): number {
    const date = new Date(now);
    const next = new Date(
        date.getFullYear(),
        date.getMonth(),
        date.getDate() + 1,
        0,
        0,
        0,
        0,
    );
    return Math.max(1000, next.getTime() - now);
}

/** FNV-1a 32 位哈希：把日期转成稳定的随机种子 */
function hashSeed(text: string): number {
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    return hash >>> 0;
}

/** mulberry32 伪随机数发生器：同一日期得到同一序列，便于缓存 / 单测 */
function mulberry32(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * 按日期从候选曲目里确定性选出每日推荐歌单：
 * 去重后按日期种子洗牌，取前 limit 首。同一天重复计算结果一致，跨天自动换一批 / 换顺序
 */
export function selectDailyItems(
    candidates: readonly MusicItem[],
    dateKey: string,
    limit = DAILY_RECOMMEND_SIZE,
): MusicItem[] {
    if (limit <= 0 || candidates.length === 0) {
        return [];
    }
    const seen = new Set<string>();
    const pool: MusicItem[] = [];
    for (const raw of candidates) {
        const clean = coerceMusicItem(raw);
        if (!clean) {
            continue;
        }
        const key = mediaKey(clean);
        if (seen.has(key)) {
            continue;
        }
        seen.add(key);
        pool.push(clean);
    }
    const random = mulberry32(hashSeed(dateKey));
    for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        const a = pool[i];
        const b = pool[j];
        if (a !== undefined && b !== undefined) {
            pool[i] = b;
            pool[j] = a;
        }
    }
    return pool.slice(0, limit);
}
