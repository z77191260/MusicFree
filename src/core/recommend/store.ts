import { getObject, getOrCreateMMKV, setObject } from '@/infra/storage';

import type { CandidatePool } from './candidates';
import type { FeedbackEvent, RecommendSnapshot } from './types';

/** 独立 MMKV store：与历史 / 歌单隔离，清理推荐缓存不影响用户数据 */
const STORE_ID = 'recommend';
/** 反馈事件保留上限 */
const MAX_FEEDBACK = 500;
/** 候选池缓存上限 */
const MAX_CACHED_CANDIDATES = 600;

const FEEDBACK_KEY = 'feedback.v1';
const POOL_KEY = 'pool.v3';
const SNAPSHOT_KEY = 'snapshot.v3';
const EXPLORE_KEY = 'explore.v1';
/** 探索位的疲劳窗口：同一首歌 7 天内不再重复作为「发现新歌」推送 */
const EXPLORE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

interface ExploredEntry {
    key: string;
    at: number;
}

export interface RecommendStore {
    getFeedback(): readonly FeedbackEvent[];
    addFeedback(event: FeedbackEvent): void;
    getPool(): CandidatePool | null;
    setPool(pool: CandidatePool): void;
    getSnapshot(): RecommendSnapshot | null;
    setSnapshot(snapshot: RecommendSnapshot): void;
    /** 近 7 天内探索过的曲目 key */
    getExplored(now: number): Set<string>;
    /** 记录本批探索曲目 */
    addExplored(keys: readonly string[], now: number): void;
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
        setPool(next) {
            pool = {
                ...next,
                candidates: next.candidates.slice(0, MAX_CACHED_CANDIDATES),
            };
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
        clearCache() {
            pool = null;
            snapshot = null;
            explored = [];
            try {
                mmkv.remove(POOL_KEY);
                mmkv.remove(SNAPSHOT_KEY);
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
