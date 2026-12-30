import { collectCandidates, type CandidatePool } from './candidates';

import type { SweepSource } from './sweep';
import type { PluginPort } from './types';
import type { MusicItem } from '@/types';

/**
 * 候选池后台分片调度：
 * - 无全量扫描时零网络请求；有未扫完的分片时每隔一段抓一片，抓完一轮停到下次 TTL / force；
 * - 抓取任务串行排队，前台 force 刷新与后台续扫不会并发抓同一片；
 * - 分片写入候选池只在内存更新，按间隔与整轮完成时落盘；
 * - 整轮扫完后通知宿主重排一次快照。
 */

/** 候选池 TTL：完成一整轮全量扫描后，隔多久开下一轮 */
export const POOL_TTL_MS = 6 * 60 * 60 * 1000;
/** 后台分片扫描的片间间隔（给主线程 / 网络留喘息） */
const SWEEP_SLICE_GAP_MS = 1200;
/** 扫描过程中每多少片把候选池落盘一次（写盘较重，扫完整轮必落盘） */
const SWEEP_PERSIST_EVERY = 10;

/** 是否还有未扫完的分片（需要后台继续推进） */
export function sweepPending(pool: CandidatePool | null): boolean {
    return Boolean(pool?.sweep && pool.sweep.cursor < pool.sweep.totalChunks);
}

/** 完整扫完一轮且在 TTL 内才直接复用候选池；旧版无 sweep 的缓存按未扫描处理 */
export function poolFresh(pool: CandidatePool | null, now: number): boolean {
    if (!pool?.sweep) {
        return false;
    }
    if (pool.sweep.cursor < pool.sweep.totalChunks) {
        return false;
    }
    return now - pool.generatedAt < POOL_TTL_MS;
}

export function emptyPool(now: number): CandidatePool {
    return {
        generatedAt: now,
        candidates: [],
        playlists: [],
        sources: [],
        sourceCount: 0,
        pluginCount: 0,
    };
}

/** 等一个异步结果最多 ms 毫秒；超时返回 null（原任务继续在后台跑）并清理定时器 */
export function raceTimeout<T>(
    promise: Promise<T>,
    ms: number,
): Promise<T | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    return Promise.race([
        promise,
        new Promise<null>(resolve => {
            timer = setTimeout(() => resolve(null), ms);
        }),
    ]).finally(() => {
        if (timer !== undefined) {
            clearTimeout(timer);
        }
    });
}

export interface SweepSchedulerHost {
    /** 应用是否在运行（stop 后不再调度与重排） */
    isActive(): boolean;
    now(): number;
    getPool(): CandidatePool | null;
    collect(
        now: number,
        previous: CandidatePool | null,
        cache: { round?: number; sources?: SweepSource[] },
    ): Promise<CandidatePool>;
    onSlice(pool: CandidatePool, persist: boolean, done: boolean): void;
    onRoundDone(): Promise<void>;
}

export class SweepScheduler {
    readonly #host: SweepSchedulerHost;
    #timer: ReturnType<typeof setTimeout> | null = null;
    /** 串行化候选池分片抓取，避免前台刷新与后台续扫并发抓同一片 */
    #chain: Promise<void> = Promise.resolve();
    /** 同一轮扫描的分片间复用目录枚举（榜单 / 分类清单） */
    readonly #cache: { round?: number; sources?: SweepSource[] } = {};

    constructor(host: SweepSchedulerHost) {
        this.#host = host;
    }

    /**
     * 串行抓取下一个候选分片（本地数据 + 一片来源），写回候选池并返回新池；
     * 网络整体失败时退回上一份池子，绝不一上来就抓全量来源
     */
    collectSlice(now: number): Promise<CandidatePool> {
        const run = async (): Promise<CandidatePool> => {
            const previous = this.#host.getPool();
            let next: CandidatePool;
            try {
                next = await this.#host.collect(now, previous, this.#cache);
            } catch {
                return previous ?? emptyPool(now);
            }
            const sweep = next.sweep;
            const done = !sweep || sweep.cursor >= sweep.totalChunks;
            const persist =
                done ||
                (sweep ? sweep.cursor % SWEEP_PERSIST_EVERY === 0 : true);
            this.#host.onSlice(next, persist, done);
            return next;
        };
        const task = this.#chain.then(run, run);
        this.#chain = task.then(
            () => undefined,
            () => undefined,
        );
        return task;
    }

    /** 后台推进下一片；片间留间隔，应用停止后不再调度 */
    schedule(delay = SWEEP_SLICE_GAP_MS): void {
        if (!this.#host.isActive() || this.#timer !== null) {
            return;
        }
        if (!sweepPending(this.#host.getPool())) {
            return;
        }
        this.#timer = setTimeout(() => {
            this.#timer = null;
            this.#run().catch(() => {});
        }, delay);
    }

    stop(): void {
        if (this.#timer !== null) {
            clearTimeout(this.#timer);
            this.#timer = null;
        }
    }

    /** 后台扫一片：未扫完继续排下一片；整轮扫完后由宿主重排一次快照 */
    async #run(): Promise<void> {
        if (!this.#host.isActive() || !sweepPending(this.#host.getPool())) {
            return;
        }
        const next = await this.collectSlice(this.#host.now());
        if (!this.#host.isActive()) {
            return;
        }
        if (sweepPending(next)) {
            this.schedule();
            return;
        }
        try {
            await this.#host.onRoundDone();
        } catch {
            // 重排失败保留旧快照
        }
    }
}

/**
 * 组装候选抓取输入（recommend 单例用）：把 deps 里的数据源收集成 collectCandidates 入参
 * 独立成函数便于单测替换 / 阅读
 */
export function collectInputOf(input: {
    deps: {
        getHistory(): readonly MusicItem[];
        getFavorite(): readonly MusicItem[];
        getLocalPlaylists(): readonly { id: string; title: string }[];
        loadLocalPlaylist(
            id: string,
        ): Promise<{ musicList: readonly MusicItem[] } | null>;
        getEnabledPlugins(): readonly PluginPort[];
    };
    now: number;
    previous: CandidatePool | null;
    cache: { round?: number; sources?: SweepSource[] };
}): Parameters<typeof collectCandidates>[0] {
    return {
        history: input.deps.getHistory(),
        favorite: input.deps.getFavorite(),
        localPlaylists: input.deps.getLocalPlaylists(),
        loadLocalPlaylist: input.deps.loadLocalPlaylist,
        plugins: input.deps.getEnabledPlugins(),
        now: input.now,
        previous: input.previous,
        sweepCache: input.cache,
    };
}
