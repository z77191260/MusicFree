/**
 * 推荐队列自动续接（无限下滑切歌）：当前曲接近推荐队列队尾时，后台按最新反馈再排一批新歌追加进队列
 *
 * - 只在「队列主体是推荐流生成的歌」时才触发：用户自己从歌单/音乐库起播的队列不会被掺入推荐歌
 * - 距队尾还剩 PREFETCH_AHEAD 首时就开始预取（而不是等播到最后一首），给网络与重排留足时间，
 *   滑到队尾前新页已经追加进来，可以一直往下滑
 * - 预取失败按 3s→6s→…→30s 退避重试，直到补上或用户离开队尾区域
 * - 当前是单曲循环时不续接（用户要的就是反复听这一首）
 * - 取批顺序：① 复用候选池按最新反馈重排（不发网络）→ ② 强抓候选池重排 →
 *   ③ 放宽到允许推荐过的歌 → ④ 直接从候选池兜底；任何一步凑够一批就停，保证无限流不断档
 * - 末尾守护：最后一首快播完仍没续上时先暂停压住，绝不按列表循环绕回队首；
 *   新批追加后自动播放新批第一首
 */
import { useEffect } from 'react';

import {
    RepeatMode,
    player,
    useCurrentMusic,
    useQueue,
    useRepeatMode,
} from '@/core/player';
import { recommend } from '@/core/recommend';
import { getObject, getOrCreateMMKV, setObject } from '@/infra/storage';
import { PlaybackState } from '@/native/audioEngine';
import { mediaKey } from '@/utils/media';

import type { MusicItem } from '@/types';

/** 每批续接的曲目数（与首页推荐流每批一致） */
const FEED_BATCH = 20;
/** 距离队尾还剩多少首时开始预取下一批（留够 6 首歌的缓冲，边滑边播都不卡） */
const PREFETCH_AHEAD = 6;
/** 预取失败后的重试间隔：首次 3s，指数退避，上限 30s */
const RETRY_BASE_MS = 3000;
const RETRY_MAX_MS = 30000;
/** 末尾守护：距曲终还剩多少秒时压住，避免最后一首播完绕回队首 */
const END_GUARD_LEAD_SECONDS = 1.5;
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

let extending = false;

/** 从快照列表里挑出不在 excluded 里的歌，追加进 into 直到满一批 */
function pickInto(
    items: readonly { item: MusicItem }[],
    excluded: ReadonlySet<string>,
    into: MusicItem[],
): void {
    const local = new Set(excluded);
    for (const rec of items) {
        if (into.length >= FEED_BATCH) {
            return;
        }
        const key = mediaKey(rec.item);
        if (local.has(key)) {
            continue;
        }
        local.add(key);
        into.push(rec.item);
    }
}

/** 取一批还没进队列的推荐曲（逐档放宽，尽量保证凑得满） */
async function fetchNextBatch(
    queueKeys: ReadonlySet<string>,
): Promise<MusicItem[]> {
    const batch: MusicItem[] = [];
    // 历来推荐过的也排除，避免短时间内重复推同一首
    const excludeSeen = new Set<string>(queueKeys);
    for (const key of loadKeys()) {
        excludeSeen.add(key);
    }

    // ① 按最新反馈重排（候选池新鲜时不发网络，只重新打分）
    try {
        const snap = await recommend.refresh({ rerank: true });
        pickInto(snap.items, excludeSeen, batch);
    } catch {
        // 继续下一档
    }
    // ② 重抓候选池后重排
    if (batch.length < FEED_BATCH) {
        try {
            const snap = await recommend.refresh({ force: true });
            pickInto(snap.items, excludeSeen, batch);
        } catch {
            // 继续下一档
        }
    }
    // ③ 放宽：允许推荐过的歌（仍然不进本队列）
    if (batch.length < FEED_BATCH) {
        const snap = recommend.getSnapshot();
        if (snap) {
            pickInto(snap.items, queueKeys, batch);
        }
    }
    // ④ 候选池兜底：直接取池里不在本队列的歌（含已听过的），保证还能接着往下滑
    if (batch.length < FEED_BATCH) {
        const local = new Set<string>(queueKeys);
        for (const item of batch) {
            local.add(mediaKey(item));
        }
        batch.push(...recommend.takeFromPool(local, FEED_BATCH - batch.length));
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
 * 挂在统一播放页（仅首页实例开启）：
 * 当前曲进入推荐队列最后 PREFETCH_AHEAD 首区间时，后台自动续接下一批；
 * 失败则退避重试（用户离开队尾区间 / 切歌换队列后自动停）
 */
export function useQueueAutoExtend(enabled: boolean): void {
    const current = useCurrentMusic();
    const queue = useQueue();
    const repeatMode = useRepeatMode();
    const curKey = current ? mediaKey(current) : null;

    const curIndex = curKey
        ? queue.findIndex(item => mediaKey(item) === curKey)
        : -1;
    const nearEnd = curIndex >= 0 && queue.length - curIndex <= PREFETCH_AHEAD;
    const shouldPrefetch =
        enabled &&
        !!curKey &&
        repeatMode !== RepeatMode.Single &&
        nearEnd &&
        isRecommendationQueue(queue);

    useEffect(() => {
        if (!shouldPrefetch) {
            return;
        }
        let cancelled = false;
        let timer: ReturnType<typeof setTimeout> | null = null;
        let failures = 0;

        const scheduleRetry = () => {
            const delay = Math.min(RETRY_BASE_MS * 2 ** failures, RETRY_MAX_MS);
            failures += 1;
            timer = setTimeout(run, delay);
        };
        const run = () => {
            if (cancelled) {
                return;
            }
            appendNextFeedBatch()
                .then(appended => {
                    if (cancelled || appended) {
                        return;
                    }
                    scheduleRetry();
                })
                .catch(() => {
                    if (!cancelled) {
                        scheduleRetry();
                    }
                });
        };
        run();

        return () => {
            cancelled = true;
            if (timer) {
                clearTimeout(timer);
            }
        };
    }, [shouldPrefetch, queue]);

    // —— 末尾守护：最后一首快播完还没续上时先暂停，绝不按列表循环绕回队首 ——
    useEffect(() => {
        if (!enabled) {
            return;
        }
        /** 已经因为等新歌被压住时的队列长度（null = 未压住） */
        let heldLength: number | null = null;

        /** 新批已经追加进来：自动播放新批第一首（只在守护压住过时接管） */
        const releaseIfExtended = (): boolean => {
            if (heldLength === null) {
                return false;
            }
            const currentQueue = player.getQueue();
            if (currentQueue.length <= heldLength) {
                return false;
            }
            const next = currentQueue[heldLength];
            heldLength = null;
            if (next) {
                player.play(next).catch(() => {});
            }
            return true;
        };

        const evaluate = () => {
            if (releaseIfExtended()) {
                return;
            }
            const currentQueue = player.getQueue();
            if (
                !isRecommendationQueue(currentQueue) ||
                player.getRepeatMode() === RepeatMode.Single
            ) {
                heldLength = null;
                return;
            }
            const cur = player.getCurrentMusic();
            if (!cur) {
                return;
            }
            const key = mediaKey(cur);
            const idx = currentQueue.findIndex(item => mediaKey(item) === key);
            if (idx < 0 || idx < currentQueue.length - 1) {
                heldLength = null;
                return;
            }
            const state = player.getPlaybackState();
            if (state !== PlaybackState.Playing) {
                return;
            }
            const { position, duration } = player.getProgress();
            if (duration <= 0 || position < duration - END_GUARD_LEAD_SECONDS) {
                return;
            }
            if (heldLength === null) {
                heldLength = currentQueue.length;
                player.pause().catch(() => {});
                appendNextFeedBatch().catch(() => {});
                return;
            }
            if (heldLength === currentQueue.length) {
                // 等待期间用户又点了播放：继续压住，别把最后一首放完绕回队首
                player.pause().catch(() => {});
            }
        };

        const unsubscribes = [
            player.subscribeProgress(evaluate),
            player.subscribePlaybackState(evaluate),
            player.subscribeQueue(evaluate),
            player.subscribeCurrentMusic(evaluate),
        ];
        return () => {
            unsubscribes.forEach(off => off());
        };
    }, [enabled]);
}
