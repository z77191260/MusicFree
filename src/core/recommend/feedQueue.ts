import { getObject, getOrCreateMMKV, setObject } from '@/infra/storage';
import { mediaKey } from '@/utils/media';

import type { MusicItem } from '@/types';

/** 猜你喜欢播放队列的固定窗口大小：始终保持 10 首，播到末尾再从候选补充 */
export const RECOMMEND_FEED_SIZE = 10;
/** 距队尾还剩多少首（含当前曲）时触发补充：最后两首 */
export const RECOMMEND_FEED_TAIL = 2;

/** 与推荐模块同一 MMKV 实例（独立 key，互不影响） */
const STORE_ID = 'recommend';
const QUEUE_KEYS_KEY = 'feedQueue.v1';

/** 推荐队列里的曲目 key 集合：持久化，重启后接回会话恢复的队列仍能识别 */
let recKeysCache: Set<string> | null = null;

function loadKeys(): Set<string> {
    if (recKeysCache) {
        return recKeysCache;
    }
    let keys: string[] = [];
    try {
        const raw = getObject<unknown>(
            getOrCreateMMKV(STORE_ID),
            QUEUE_KEYS_KEY,
        );
        if (Array.isArray(raw)) {
            keys = raw.filter((v): v is string => typeof v === 'string');
        }
    } catch {
        // 读盘失败按空集处理
    }
    recKeysCache = new Set(keys);
    return recKeysCache;
}

function saveKeys(): void {
    try {
        setObject(getOrCreateMMKV(STORE_ID), QUEUE_KEYS_KEY, [
            ...loadKeys(),
        ]);
    } catch {
        // 落盘失败只影响重启后的识别，不影响本次续接
    }
}

/** 记下一批新起的推荐流队列（清掉旧 key 集合，只认这一批及其后续追加） */
export function markRecommendationQueue(items: readonly MusicItem[]): void {
    recKeysCache = new Set(items.map(mediaKey));
    saveKeys();
}

/** 清空推荐队列标识（播放普通歌单 / 每日推荐等固定列表前调用，避免被当作猜你喜欢无限续接） */
export function clearRecommendationQueue(): void {
    markRecommendationQueue([]);
}

/** 追加一批后登记新 key */
export function addRecommendationQueueKeys(items: readonly MusicItem[]): void {
    const keys = loadKeys();
    items.forEach(item => keys.add(mediaKey(item)));
    saveKeys();
}

/** 历来录入推荐队列的曲目 key（只读快照） */
export function getRecommendationQueueKeys(): ReadonlySet<string> {
    return loadKeys();
}

/**
 * 队列是否属于推荐流：至少一半曲目由推荐流生成即算
 * （不再要求 every——用户手动插播/删掉一两首后仍应无限续接；纯歌单起播的队列匹配数为 0）
 */
export function isRecommendationQueue(queue: readonly MusicItem[]): boolean {
    if (queue.length === 0) {
        return false;
    }
    const keys = loadKeys();
    if (keys.size === 0) {
        return false;
    }
    let matched = 0;
    for (const item of queue) {
        if (keys.has(mediaKey(item))) {
            matched += 1;
        }
    }
    return matched * 2 >= queue.length;
}

/**
 * 从推荐列表里取以 startIndex 为起点的窗口（不足时从头补齐、按身份去重），最多 size 首
 * 供「全部播放 / 点某一行起播」构造与猜你喜欢队列一致长度的初始歌单
 */
export function pickFeedWindow(
    items: readonly MusicItem[],
    startIndex = 0,
    size = RECOMMEND_FEED_SIZE,
): MusicItem[] {
    if (items.length === 0 || size <= 0) {
        return [];
    }
    const start =
        ((Math.trunc(startIndex) % items.length) + items.length) % items.length;
    const seen = new Set<string>();
    const out: MusicItem[] = [];
    for (let i = 0; i < items.length && out.length < size; i++) {
        const item = items[(start + i) % items.length];
        if (!item) {
            continue;
        }
        const key = mediaKey(item);
        if (seen.has(key)) {
            continue;
        }
        seen.add(key);
        out.push(item);
    }
    return out;
}
