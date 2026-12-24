/**
 * 推荐队列自动续接：播到推荐队列的最后一首时，后台按最新反馈再排一批新歌追加进队列
 *
 * - 只在「整个队列都是推荐流生成的歌」时才触发：用户自己从歌单/音乐库起播的队列不会被掺入推荐歌
 * - 触发时机是「当前曲 = 队列最后一首」刚起播时（而不是播完那一刻），网络与重排有整首歌的时间完成，
 *   播完直接接着放新的一批，不会卡顿或回绕到队列开头
 * - 当前是单曲循环时不续接（用户要的就是反复听这一首）
 * - 第一批取快照里还没进队列的歌（推荐一次出 40 首，首页队列只收前 20 首，剩下 20 首正好凑一批）；
 *   不够 20 首时强制重抓一次候选池（会用上这段时间的收听/跳过反馈重新排序）
 */
import { useEffect, useRef } from 'react';

import {
    RepeatMode,
    player,
    useCurrentMusic,
    useQueue,
    useRepeatMode,
} from '@/core/player';
import { recommend } from '@/core/recommend';
import { getObject, getOrCreateMMKV, setObject } from '@/infra/storage';
import { mediaKey } from '@/utils/media';

import type { MusicItem } from '@/types';

/** 每批续接的曲目数（与首页推荐流每批一致） */
const FEED_BATCH = 20;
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
        setObject(getOrCreateMMKV(STORE_ID), QUEUE_KEYS_KEY, [...loadKeys()]);
    } catch {
        // 落盘失败只影响重启后的识别，不影响本次续接
    }
}

/** 记下一批新起的推荐流队列（清掉旧 key 集合，只认这一批及其后续追加） */
export function markRecommendationQueue(items: readonly MusicItem[]): void {
    recKeysCache = new Set(items.map(mediaKey));
    saveKeys();
}

/** 追加一批后登记新 key */
function addKeys(items: readonly MusicItem[]): void {
    const keys = loadKeys();
    items.forEach(item => keys.add(mediaKey(item)));
    saveKeys();
}

/** 队列是否全部由推荐流生成（含后续追加）：混入任何非推荐曲目就视为用户自己的队列，不续接 */
function isRecommendationQueue(queue: readonly MusicItem[]): boolean {
    if (queue.length === 0) {
        return false;
    }
    const keys = loadKeys();
    if (keys.size === 0) {
        return false;
    }
    return queue.every(item => keys.has(mediaKey(item)));
}

let extending = false;

/** 取一批还没进队列的推荐曲（先吃快照余量，不足 20 首再强制重抓） */
async function fetchNextBatch(
    exclude: ReadonlySet<string>,
): Promise<MusicItem[]> {
    const pick = (items: readonly { item: MusicItem }[]): MusicItem[] => {
        const out: MusicItem[] = [];
        const local = new Set(exclude);
        for (const rec of items) {
            const key = mediaKey(rec.item);
            if (local.has(key)) {
                continue;
            }
            local.add(key);
            out.push(rec.item);
            if (out.length >= FEED_BATCH) {
                break;
            }
        }
        return out;
    };
    let batch: MusicItem[] = [];
    try {
        const snap = await recommend.refresh();
        batch = pick(snap.items);
    } catch {
        // 下面还会再试一次强制刷新
    }
    if (batch.length < FEED_BATCH) {
        try {
            const snap = await recommend.refresh({ force: true });
            batch = pick(snap.items);
        } catch {
            // 网络失败：保留已有部分
        }
    }
    return batch;
}

/** 给推荐队列追加下一批；返回是否真的追加了 */
export async function appendNextFeedBatch(): Promise<boolean> {
    if (extending) {
        return false;
    }
    extending = true;
    try {
        const queueBefore = player.getQueue();
        const sigBefore = queueBefore.map(mediaKey).join('|');
        const exclude = new Set(queueBefore.map(mediaKey));
        const batch = await fetchNextBatch(exclude);
        if (batch.length === 0) {
            return false;
        }
        // 等待网络期间队列被换掉了（用户改播别的歌单等）→ 放弃这次续接
        const queueNow = player.getQueue();
        if (queueNow.map(mediaKey).join('|') !== sigBefore) {
            return false;
        }
        addKeys(batch);
        await player.enqueue(batch);
        return true;
    } catch {
        return false;
    } finally {
        extending = false;
    }
}

/**
 * 挂在统一播放页（仅首页实例开启）：当前播到推荐队列最后一首且不是单曲循环时自动续接下一批
 */
export function useQueueAutoExtend(enabled: boolean): void {
    const current = useCurrentMusic();
    const queue = useQueue();
    const repeatMode = useRepeatMode();
    const curKey = current ? mediaKey(current) : null;
    /** 同一首只触发一次（失败则清空，允许再次触发） */
    const triedKeyRef = useRef<string | null>(null);

    useEffect(() => {
        if (!enabled || !curKey || queue.length === 0) {
            return;
        }
        if (repeatMode === RepeatMode.Single) {
            return;
        }
        const last = queue[queue.length - 1];
        if (!last || mediaKey(last) !== curKey) {
            return;
        }
        if (!isRecommendationQueue(queue)) {
            return;
        }
        if (triedKeyRef.current === curKey) {
            return;
        }
        triedKeyRef.current = curKey;
        appendNextFeedBatch()
            .then(appended => {
                if (!appended) {
                    triedKeyRef.current = null;
                }
            })
            .catch(() => {
                triedKeyRef.current = null;
            });
    }, [enabled, curKey, queue, repeatMode]);
}
