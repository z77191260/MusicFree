import { getObject, getOrCreateMMKV, setObject } from '@/infra/storage';

import type { CandidatePool } from './candidates';
import type { FeedbackEvent, RecommendSnapshot } from './types';

/** 独立 MMKV store：与历史 / 歌单隔离，清理推荐缓存不影响用户数据 */
const STORE_ID = 'recommend';
/** 反馈事件保留上限 */
const MAX_FEEDBACK = 500;
/** 候选池缓存上限（与 candidates 的全量来源池上限一致） */
const MAX_CACHED_CANDIDATES = 2000;

const FEEDBACK_KEY = 'feedback.v1';
const POOL_KEY = 'pool.v3';
const SNAPSHOT_KEY = 'snapshot.v3';
const EXPLORE_KEY = 'explore.v1';
const DISLIKED_KEY = 'disliked.v1';
/** 探索位的疲劳窗口：同一首歌 7 天内不再重复作为「发现新歌」推送 */
const EXPLORE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** 「不喜欢」列表上限（显式负反馈，长期保留） */
const MAX_DISLIKED = 800;

interface ExploredEntry {
    key: string;
    at: number;
}

interface DislikedEntry {
    id: string;
    at: number;
}

export interface RecommendStore {
    getFeedback(): readonly FeedbackEvent[];
    addFeedback(event: FeedbackEvent): void;
    getPool(): CandidatePool | null;
    /** 写入候选池；persist=false 时只更新内存（后台分片扫描中按批落盘） */
    setPool(pool: CandidatePool, persist?: boolean): void;
    getSnapshot(): RecommendSnapshot | null;
    setSnapshot(snapshot: RecommendSnapshot): void;
    /** 近 7 天内探索过的曲目 key */
    getExplored(now: number): Set<string>;
    /** 记录本批探索曲目 */
    addExplored(keys: readonly string[], now: number): void;
    /** 手动「不喜欢」的曲目 id 集合（跨平台同曲身份） */
    getDislikedIds(): Set<string>;
    /** 某首歌是否被标记「不喜欢」 */
    isDislikedId(id: string): boolean;
    /** 设置「不喜欢」状态，返回设置后的状态 */
    setDisliked(id: string, on: boolean, now: number): boolean;
    clearCache(): void;
    subscribe(cb: () => void): () => void;
}

function isFeedbackEvent(value: unknown): value is FeedbackEvent {
    if (typeof value !== 'object' || value === null) {
        return false;
    }
    const e = value as Record<string, unknown>;
    return (
        typeof e.key === 'string' &&
        (e.kind === 'play' || e.kind === 'skip') &&
        typeof e.at === 'number' &&
        typeof e.seconds === 'number'
    );
}

/** best-effort 持久化：读写盘失败退化为内存态，绝不影响播放 */
export function createRecommendStore(): RecommendStore {
    const mmkv = getOrCreateMMKV(STORE_ID);
    const listeners = new Set<() => void>();
    let feedback: FeedbackEvent[] = [];
    let pool: CandidatePool | null = null;
    let snapshot: RecommendSnapshot | null = null;
    let explored: ExploredEntry[] = [];
    let disliked: DislikedEntry[] = [];

    try {
        const raw = getObject<unknown>(mmkv, FEEDBACK_KEY);
        if (Array.isArray(raw)) {
            feedback = raw.filter(isFeedbackEvent).slice(-MAX_FEEDBACK);
        }
        pool = getObject<CandidatePool>(mmkv, POOL_KEY) ?? null;
        snapshot = getObject<RecommendSnapshot>(mmkv, SNAPSHOT_KEY) ?? null;
        const rawExplored = getObject<unknown>(mmkv, EXPLORE_KEY);
        if (Array.isArray(rawExplored)) {
            explored = rawExplored.filter(
                (entry): entry is ExploredEntry =>
                    typeof entry === 'object' &&
                    entry !== null &&
                    typeof (entry as ExploredEntry).key === 'string' &&
                    typeof (entry as ExploredEntry).at === 'number',
            );
        }
        const rawDisliked = getObject<unknown>(mmkv, DISLIKED_KEY);
        if (Array.isArray(rawDisliked)) {
            disliked = rawDisliked.filter(
                (entry): entry is DislikedEntry =>
                    typeof entry === 'object' &&
                    entry !== null &&
                    typeof (entry as DislikedEntry).id === 'string',
            );
        }
    } catch {
        // 损坏或不可读时从空态起步
    }

    const notify = () => {
        listeners.forEach(cb => {
            try {
                cb();
            } catch {
                // 单个订阅者异常不影响其它订阅者
            }
        });
    };

    return {
        getFeedback: () => feedback,
        addFeedback(event) {
            if (!isFeedbackEvent(event)) {
                return;
            }
            feedback = [...feedback, event].slice(-MAX_FEEDBACK);
            try {
                setObject(mmkv, FEEDBACK_KEY, feedback);
            } catch {
                // 仅内存
            }
            notify();
        },
        getPool: () => pool,
        setPool(next, persist = true) {
            pool = {
                ...next,
                candidates: next.candidates.slice(0, MAX_CACHED_CANDIDATES),
            };
            if (!persist) {
                return;
            }
            try {
                setObject(mmkv, POOL_KEY, pool);
            } catch {
                // 仅内存
            }
        },
        getSnapshot: () => snapshot,
        setSnapshot(next) {
            snapshot = next;
            try {
                setObject(mmkv, SNAPSHOT_KEY, snapshot);
            } catch {
                // 仅内存
            }
            notify();
        },
        getExplored(now) {
            const fresh = explored.filter(
                entry => now - entry.at >= 0 && now - entry.at < EXPLORE_TTL_MS,
            );
            return new Set(fresh.map(entry => entry.key));
        },
        addExplored(keys, now) {
            const fresh = explored.filter(
                entry => now - entry.at >= 0 && now - entry.at < EXPLORE_TTL_MS,
            );
            const map = new Map<string, ExploredEntry>();
            for (const entry of fresh) {
                map.set(entry.key, entry);
            }
            for (const key of keys) {
                map.set(key, { key, at: now });
            }
            explored = [...map.values()].slice(-400);
            try {
                setObject(mmkv, EXPLORE_KEY, explored);
            } catch {
                // 仅内存
            }
        },
        getDislikedIds() {
            return new Set(disliked.map(entry => entry.id));
        },
        isDislikedId(id) {
            return disliked.some(entry => entry.id === id);
        },
        setDisliked(id, on, now) {
            if (!id) {
                return false;
            }
            const exists = disliked.some(entry => entry.id === id);
            if (exists === on) {
                return exists;
            }
            disliked = on
                ? [
                      ...disliked.filter(entry => entry.id !== id),
                      { id, at: now },
                  ].slice(-MAX_DISLIKED)
                : disliked.filter(entry => entry.id !== id);
            try {
                setObject(mmkv, DISLIKED_KEY, disliked);
            } catch {
                // 仅内存
            }
            notify();
            return on;
        },
        clearCache() {
            // 只清探索位：候选池（含后台扫描进度）与快照保留，直到新快照覆盖；
            // 换一批 = 按最新池子排除旧快照重排，不再清空池子从头抓网络
            explored = [];
            try {
                mmkv.remove(EXPLORE_KEY);
            } catch {
                // 仅内存
            }
            notify();
        },
        subscribe(cb) {
            listeners.add(cb);
            return () => listeners.delete(cb);
        },
    };
}
