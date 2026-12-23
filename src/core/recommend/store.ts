import { getObject, getOrCreateMMKV, setObject } from '@/infra/storage';

import type { CandidatePool } from './candidates';
import type { FeedbackEvent, RecommendSnapshot } from './types';

/** 独立 MMKV store：与历史 / 歌单隔离，清理推荐缓存不影响用户数据 */
const STORE_ID = 'recommend';
/** 反馈事件保留上限 */
const MAX_FEEDBACK = 500;
/** 候选池缓存上限 */
const MAX_CACHED_CANDIDATES = 400;

const FEEDBACK_KEY = 'feedback.v1';
const POOL_KEY = 'pool.v1';
const SNAPSHOT_KEY = 'snapshot.v1';

export interface RecommendStore {
    getFeedback(): readonly FeedbackEvent[];
    addFeedback(event: FeedbackEvent): void;
    getPool(): CandidatePool | null;
    setPool(pool: CandidatePool): void;
    getSnapshot(): RecommendSnapshot | null;
    setSnapshot(snapshot: RecommendSnapshot): void;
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

    try {
        const raw = getObject<unknown>(mmkv, FEEDBACK_KEY);
        if (Array.isArray(raw)) {
            feedback = raw.filter(isFeedbackEvent).slice(-MAX_FEEDBACK);
        }
        pool = getObject<CandidatePool>(mmkv, POOL_KEY) ?? null;
        snapshot = getObject<RecommendSnapshot>(mmkv, SNAPSHOT_KEY) ?? null;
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
        clearCache() {
            pool = null;
            snapshot = null;
            try {
                mmkv.remove(POOL_KEY);
                mmkv.remove(SNAPSHOT_KEY);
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
