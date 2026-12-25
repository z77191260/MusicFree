/**
 * 推荐队列滑动窗口（猜你喜欢 / 无限切歌）：
 * - 队列始终保持 RECOMMEND_FEED_SIZE（10）首；播到最后 2 首时从推荐候选补歌到队尾，
 *   并从队首剔除等量已播旧歌，当前曲及其后的待播曲不会被删
 * - 只在「队列主体是推荐流生成的歌」时才触发：用户自己从歌单 / 音乐库起播的队列不会被掺入推荐歌
 * - 取批顺序：① 复用候选池按最新反馈重排（不发网络）→ ② 强抓候选池重排 →
 *   ③ 放宽到允许推荐过的歌 → ④ 直接从候选池兜底；任何一步凑够就停
 * - 预取失败按 3s→6s→…→30s 退避重试，直到补上或用户离开队尾区域
 * - 当前是单曲循环时不补歌（用户要的就是反复听这一首）
 * - 末尾守护：最后一首快播完仍没补上时先暂停压住，绝不按列表循环绕回队首；
 *   新歌补进来后自动播放下一首
 */
import { useEffect } from 'react';

import {
    PlaybackState,
    RepeatMode,
    player,
    useCurrentMusic,
    useQueue,
    useRepeatMode,
} from '@/core/player';
import {
    addRecommendationQueueKeys,
    getRecommendationQueueKeys,
    isRecommendationQueue,
    RECOMMEND_FEED_SIZE,
    RECOMMEND_FEED_TAIL,
    recommend,
} from '@/core/recommend';
import { mediaKey } from '@/utils/media';

import type { MusicItem } from '@/types';

/** 预取失败后的重试间隔：首次 3s，指数退避，上限 30s */
const RETRY_BASE_MS = 3000;
const RETRY_MAX_MS = 30000;
/** 末尾守护：距曲终还剩多少秒时压住，避免最后一首播完绕回队首 */
const END_GUARD_LEAD_SECONDS = 1.5;

/** 从候选列表里挑出不在 excluded 里的歌，追加进 into 直到满 limit 首 */
function pickInto(
    items: readonly { item: MusicItem }[],
    excluded: ReadonlySet<string>,
    into: MusicItem[],
    limit: number,
): void {
    const local = new Set(excluded);
    for (const rec of items) {
        if (into.length >= limit) {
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

/** 取一批还没进队列的推荐曲（逐档放宽，尽量凑满 limit 首） */
async function fetchNextBatch(
    queueKeys: ReadonlySet<string>,
    limit: number,
): Promise<MusicItem[]> {
    const batch: MusicItem[] = [];
    // 优先避开历来推荐过的歌，避免短时间内重复推同一首
    const excludeSeen = new Set<string>(queueKeys);
    for (const key of getRecommendationQueueKeys()) {
        excludeSeen.add(key);
    }

    // ① 按最新反馈重排（候选池新鲜时不发网络，只重新打分）
    try {
        const snap = await recommend.refresh({ rerank: true });
        pickInto(snap.items, excludeSeen, batch, limit);
    } catch {
        // 继续下一档
    }
    // ② 重抓候选池后重排
    if (batch.length < limit) {
        try {
            const snap = await recommend.refresh({ force: true });
            pickInto(snap.items, excludeSeen, batch, limit);
        } catch {
            // 继续下一档
        }
    }
    // ③ 放宽：允许推荐过的歌（仍然不进本队列）
    if (batch.length < limit) {
        const snap = recommend.getSnapshot();
        if (snap) {
            pickInto(snap.items, queueKeys, batch, limit);
        }
    }
    // ④ 候选池兜底：直接取池里不在本队列的歌（含已听过的），保证还能接着往下滑
    if (batch.length < limit) {
        const local = new Set<string>(queueKeys);
        for (const item of batch) {
            local.add(mediaKey(item));
        }
        batch.push(...recommend.takeFromPool(local, limit - batch.length));
    }
    return batch;
}

/** 在途补歌任务：预取与占位页触发共享同一次请求，避免重复抓取 */
let inflight: Promise<MusicItem[]> | null = null;

/**
 * 给推荐队列补充新一批并滑动窗口（追加到队尾 + 剔除队首旧歌，保持 10 首）；
 * 返回本次实际补充进队列的歌；没有可补 / 队列已换时返回空数组
 */
export function appendNextFeedBatch(): Promise<MusicItem[]> {
    if (inflight) {
        return inflight;
    }
    const task = (async (): Promise<MusicItem[]> => {
        const queueBefore = player.getQueue();
        const sigBefore = queueBefore.map(mediaKey).join('|');
        const current = player.getCurrentMusic();
        const curIdx = current
            ? queueBefore.findIndex(
                  item => mediaKey(item) === mediaKey(current),
              )
            : -1;
        const remaining =
            curIdx >= 0 && curIdx < queueBefore.length
                ? queueBefore.length - curIdx
                : queueBefore.length;
        const limit = Math.max(
            1,
            Math.min(RECOMMEND_FEED_SIZE, RECOMMEND_FEED_SIZE - remaining),
        );
        const exclude = new Set(queueBefore.map(mediaKey));
        const batch = await fetchNextBatch(exclude, limit);
        if (batch.length === 0) {
            return [];
        }
        // 等待网络期间队列被换掉了（用户改播别的歌单等）→ 放弃这次续接
        const queueNow = player.getQueue();
        if (queueNow.map(mediaKey).join('|') !== sigBefore) {
            return [];
        }
        addRecommendationQueueKeys(batch);
        await player.slideQueueWindow(batch, RECOMMEND_FEED_SIZE);
        return batch;
    })().finally(() => {
        if (inflight === task) {
            inflight = null;
        }
    });
    inflight = task;
    return task;
}

/** 队列最后两首内且不是单曲循环时才需要补歌 */
export function shouldExtendRecommendQueue(
    queue: readonly MusicItem[],
    current: MusicItem | null,
    repeatMode: RepeatMode,
    enabled = true,
): boolean {
    if (!enabled || !current || repeatMode === RepeatMode.Single) {
        return false;
    }
    if (!isRecommendationQueue(queue)) {
        return false;
    }
    const curKey = mediaKey(current);
    const index = queue.findIndex(item => mediaKey(item) === curKey);
    return index >= 0 && queue.length - index <= RECOMMEND_FEED_TAIL;
}

/**
 * 挂在全局导航宿主（RootNavigator）上：任何页面播放推荐队列都在临近末尾时自动补歌并滑动；
 * 失败则退避重试（用户离开队尾区间 / 切歌换队列后自动停）
 */
export function useQueueAutoExtend(enabled: boolean): void {
    const current = useCurrentMusic();
    const queue = useQueue();
    const repeatMode = useRepeatMode();
    const shouldPrefetch = shouldExtendRecommendQueue(
        queue,
        current,
        repeatMode,
        enabled,
    );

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
                    if (cancelled || appended.length > 0) {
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
        /** 被压住时的当前曲 key（null = 未压住） */
        let heldKey: string | null = null;

        /** 新歌已经补进来（当前曲后面还有下一首）：自动播放下一首（只在守护压住过时接管） */
        const releaseIfExtended = (): boolean => {
            if (heldKey === null) {
                return false;
            }
            const currentQueue = player.getQueue();
            const cur = player.getCurrentMusic();
            if (!cur || mediaKey(cur) !== heldKey) {
                heldKey = null;
                return false;
            }
            const idx = currentQueue.findIndex(
                item => mediaKey(item) === heldKey,
            );
            if (idx < 0 || idx >= currentQueue.length - 1) {
                return false;
            }
            const next = currentQueue[idx + 1];
            heldKey = null;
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
                heldKey = null;
                return;
            }
            const cur = player.getCurrentMusic();
            if (!cur) {
                return;
            }
            const key = mediaKey(cur);
            const idx = currentQueue.findIndex(
                item => mediaKey(item) === key,
            );
            if (idx < 0 || idx < currentQueue.length - 1) {
                heldKey = null;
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
            if (heldKey === null) {
                heldKey = key;
                player.pause().catch(() => {});
                appendNextFeedBatch().catch(() => {});
                return;
            }
            if (heldKey === key) {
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
            heldKey = null;
            unsubscribes.forEach(off => off());
        };
    }, [enabled]);
}
