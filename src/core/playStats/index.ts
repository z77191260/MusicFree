/**
 * 听歌统计：累计播放次数、收听时长、每日 / 每首曲目的分布
 * live 真相源为 playStatsAtom（store.ts）；写入时机由挂接的 player 事件采集器决定（logger.ts）
 * 持久化 best-effort：读写盘失败均吞掉，退化为仅内存，不影响播放
 */
import { getObject, getOrCreateMMKV, setObject } from '@/infra/storage';

import {
    applyRecord,
    createEmptyStats,
    normalizeStats,
    roundSeconds,
} from './data';
import { attachPlayStatsTracker } from './logger';
import { getPlayStats, setPlayStats } from './store';
import { MIN_COUNTED_PLAY_SECONDS, STATS_KEY, STATS_STORE_ID } from './types';

import type { IPlayStats, PlayStatsData, PlaybackStatsDeps } from './types';
import type { MusicItem } from '@/types';

/** 单次收听封顶 6 小时：设备休眠 / 进度异常时避免写入离谱时长 */
const MAX_SESSION_SECONDS = 6 * 60 * 60;

export class PlayStats implements IPlayStats {
    readonly #mmkv = getOrCreateMMKV(STATS_STORE_ID);
    readonly #deps: PlaybackStatsDeps;
    #detach: (() => void) | null = null;

    constructor(deps: PlaybackStatsDeps) {
        this.#deps = deps;
        this.#hydrate();
    }

    start(): void {
        if (this.#detach) {
            return;
        }
        this.#detach = attachPlayStatsTracker({
            ...this.#deps,
            recordPlay: (item, seconds, at) => this.record(item, seconds, at),
        });
    }

    stop(): void {
        this.#detach?.();
        this.#detach = null;
    }

    record(
        item: MusicItem,
        seconds: number,
        at: number = this.#deps.now(),
    ): void {
        try {
            if (
                !Number.isFinite(seconds) ||
                seconds < MIN_COUNTED_PLAY_SECONDS
            ) {
                return;
            }
            const prev = getPlayStats();
            const next = applyRecord(prev, {
                item,
                seconds: Math.min(roundSeconds(seconds), MAX_SESSION_SECONDS),
                at,
            });
            if (next === prev) {
                return;
            }
            this.#commit(next);
        } catch {
            // best-effort：统计写入失败不影响播放
        }
    }

    clear(): void {
        try {
            this.#commit(createEmptyStats());
        } catch {
            // best-effort：清空失败保持原样
        }
    }

    getStats(): PlayStatsData {
        return getPlayStats();
    }

    /** 发布 atom 并写盘（best-effort：写盘失败仅保留内存态） */
    #commit(next: PlayStatsData): void {
        setPlayStats(next);
        try {
            setObject(this.#mmkv, STATS_KEY, next);
        } catch {
            // 写盘失败时退化为仅内存
        }
    }

    /** 启动时 hydrate：读盘校验后发布；盘上数据损坏 / 版本不符降级为空统计 */
    #hydrate(): void {
        let next: PlayStatsData = createEmptyStats();
        try {
            next = normalizeStats(getObject<unknown>(this.#mmkv, STATS_KEY));
        } catch {
            // 读取或校验失败时使用空统计
        }
        setPlayStats(next);
    }
}

/** 裸对象 live-binding；UX / core 通过此对象读写，由 app/container 装配 */
export let playStats: IPlayStats;

/** 仅供 app/container 调用：装配 playStats 单例 */
export function providePlayStats(instance: IPlayStats): void {
    playStats = instance;
}

export { usePlayReport, usePlayStats } from './hooks';
export { buildReport } from './report';
export {
    HOURS_PER_DAY,
    MIN_COUNTED_PLAY_SECONDS,
    STATS_KEY,
    STATS_STORE_ID,
    STATS_VERSION,
} from './types';
export type {
    IPlayStats,
    PlaybackStatsDeps,
    PlayStatsData,
    ReportRange,
    TrackStat,
} from './types';
export type {
    ArtistSummary,
    DayPoint,
    PlayReport,
    ReportOptions,
    TrackSummary,
} from './report';
