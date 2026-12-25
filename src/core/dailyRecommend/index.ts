/**
 * 每日推荐：每天 30 首歌单，按本地日期缓存，跨零点自动更新一次
 * - 候选来自推荐快照（推荐流排序结果），不足 30 首时用历史 / 收藏 / 候选池兜底
 * - 同一天内结果稳定（持久化到 MMKV）；零点定时 + 回到前台时检查日期并重新生成
 * - 读 / 生成都是 best-effort：失败保留上一份，不阻塞播放
 */
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { getObject, getOrCreateMMKV, setObject } from '@/infra/storage';
import { createUiNotifier } from '@/infra/uiMirror';
import { coerceMusicItem, mediaKey } from '@/utils/media';

import {
    DAILY_RECOMMEND_SIZE,
    localDateKey,
    msUntilNextLocalMidnight,
    selectDailyItems,
} from './select';

import type { MusicItem } from '@/types';

const STORE_ID = 'dailyRecommend';
const STATE_KEY = 'state.v1';

export interface DailyRecommendSnapshot {
    dateKey: string;
    items: MusicItem[];
    generatedAt: number;
    loading: boolean;
}

export interface DailyRecommendDeps {
    /** 取推荐候选（内部走推荐快照 / 按需刷新），返回按推荐度排序的曲目 */
    loadCandidates: () => Promise<readonly MusicItem[]>;
    /** 本地历史 / 收藏等兜底曲目 */
    getFallbackItems?: () => readonly MusicItem[];
    /** 候选池兜底：直接按 key 排除后取若干首 */
    takeFromPool?: (
        excludeKeys: ReadonlySet<string>,
        limit: number,
    ) => MusicItem[];
    now?: () => number;
}

interface StoredState {
    dateKey: string;
    items: MusicItem[];
    generatedAt: number;
}

const EMPTY_SNAPSHOT: DailyRecommendSnapshot = {
    dateKey: '',
    items: [],
    generatedAt: 0,
    loading: false,
};

function sanitizeStored(raw: unknown): StoredState | null {
    if (typeof raw !== 'object' || raw === null) {
        return null;
    }
    const value = raw as {
        dateKey?: unknown;
        items?: unknown;
        generatedAt?: unknown;
    };
    if (typeof value.dateKey !== 'string' || !Array.isArray(value.items)) {
        return null;
    }
    const items: MusicItem[] = [];
    const seen = new Set<string>();
    for (const entry of value.items) {
        const clean = coerceMusicItem(entry);
        if (!clean) {
            continue;
        }
        const key = mediaKey(clean);
        if (seen.has(key)) {
            continue;
        }
        seen.add(key);
        items.push(clean);
        if (items.length >= DAILY_RECOMMEND_SIZE) {
            break;
        }
    }
    return {
        dateKey: value.dateKey,
        items,
        generatedAt:
            typeof value.generatedAt === 'number' &&
            Number.isFinite(value.generatedAt)
                ? value.generatedAt
                : 0,
    };
}

export class DailyRecommend {
    readonly #deps: DailyRecommendDeps;
    readonly #mmkv = getOrCreateMMKV(STORE_ID);
    readonly #listeners = new Set<() => void>();
    #snapshot: DailyRecommendSnapshot = EMPTY_SNAPSHOT;
    #inflight: Promise<void> | null = null;
    #timer: ReturnType<typeof setTimeout> | null = null;
    #appStateSub: { remove(): void } | null = null;
    #setupDone = false;

    constructor(deps: DailyRecommendDeps) {
        this.#deps = deps;
        this.#hydrate();
    }

    #now(): number {
        return this.#deps.now?.() ?? Date.now();
    }

    #hydrate(): void {
        try {
            const raw = getObject<unknown>(this.#mmkv, STATE_KEY);
            const stored = sanitizeStored(raw);
            if (stored) {
                this.#snapshot = {
                    dateKey: stored.dateKey,
                    items: stored.items,
                    generatedAt: stored.generatedAt,
                    loading: false,
                };
            }
        } catch {
            // 损坏按空态起步
        }
    }

    #persist(dateKey: string, items: MusicItem[], generatedAt: number): void {
        try {
            setObject(this.#mmkv, STATE_KEY, {
                dateKey,
                items,
                generatedAt,
            } satisfies StoredState);
        } catch {
            // 落盘失败只影响下次启动复用，不影响当前展示
        }
    }

    #notify(next: DailyRecommendSnapshot): void {
        this.#snapshot = next;
        this.#listeners.forEach(cb => {
            try {
                cb();
            } catch {
                // 单个订阅者异常不影响其它订阅者
            }
        });
    }

    #publishLoading(loading: boolean): void {
        if (this.#snapshot.loading === loading) {
            return;
        }
        this.#notify({ ...this.#snapshot, loading });
    }

    getSnapshot(): DailyRecommendSnapshot {
        return this.#snapshot;
    }

    subscribe(cb: () => void): () => void {
        // 订阅者全是 React（首页入口卡 / 每日推荐页）：后台合并通知、回前台一次补发
        const notify = createUiNotifier(cb);
        this.#listeners.add(notify);
        return () => {
            this.#listeners.delete(notify);
            notify.dispose();
        };
    }

    /** 启动：检查今天是否已生成，挂零点定时与回前台检查（幂等） */
    setup(): void {
        if (this.#setupDone) {
            return;
        }
        this.#setupDone = true;
        try {
            this.#appStateSub = AppState.addEventListener('change', state => {
                if (state === 'active') {
                    this.#checkToday();
                }
            });
        } catch {
            // 无 AppState 环境（测试）忽略
        }
        this.#checkToday();
        this.#scheduleMidnight();
    }

    dispose(): void {
        if (this.#timer) {
            clearTimeout(this.#timer);
            this.#timer = null;
        }
        this.#appStateSub?.remove();
        this.#appStateSub = null;
        this.#setupDone = false;
    }

    #checkToday(): void {
        const today = localDateKey(this.#now());
        if (
            this.#snapshot.dateKey === today &&
            this.#snapshot.items.length > 0
        ) {
            return;
        }
        this.refresh().catch(() => {});
    }

    #scheduleMidnight(): void {
        if (this.#timer) {
            clearTimeout(this.#timer);
        }
        const delay = msUntilNextLocalMidnight(this.#now()) + 100;
        this.#timer = setTimeout(() => {
            this.#timer = null;
            this.#checkToday();
            // 定时器可能被系统延后 / 跨多天：触发后重新按当前时间排下一次
            this.#scheduleMidnight();
        }, delay);
    }

    /**
     * 生成 / 刷新每日推荐
     * - force=false：当天已有结果直接复用（不发网络）
     * - force=true：强制按当前候选重新生成当天歌单
     */
    refresh(force = false): Promise<void> {
        const now = this.#now();
        const today = localDateKey(now);
        if (
            !force &&
            this.#snapshot.dateKey === today &&
            this.#snapshot.items.length > 0
        ) {
            return Promise.resolve();
        }
        if (this.#inflight) {
            return this.#inflight;
        }
        this.#publishLoading(true);
        const task = (async () => {
            const raw: MusicItem[] = [];
            try {
                raw.push(...(await this.#deps.loadCandidates()));
            } catch {
                // 推荐刷新失败继续用兜底
            }
            try {
                raw.push(...(this.#deps.getFallbackItems?.() ?? []));
            } catch {
                // 忽略兜底读取失败
            }
            if (raw.length < DAILY_RECOMMEND_SIZE && this.#deps.takeFromPool) {
                try {
                    const keys = new Set(raw.map(mediaKey));
                    raw.push(
                        ...this.#deps.takeFromPool(
                            keys,
                            DAILY_RECOMMEND_SIZE - raw.length,
                        ),
                    );
                } catch {
                    // 忽略候选池失败
                }
            }
            const selected = selectDailyItems(raw, today, DAILY_RECOMMEND_SIZE);
            const finishedAt = this.#now();
            if (selected.length > 0) {
                this.#persist(today, selected, finishedAt);
                this.#notify({
                    dateKey: today,
                    items: selected,
                    generatedAt: finishedAt,
                    loading: false,
                });
            } else {
                this.#publishLoading(false);
            }
        })().finally(() => {
            if (this.#inflight === task) {
                this.#inflight = null;
            }
        });
        this.#inflight = task;
        return task;
    }
}

/** 裸单例，由 app/container 装配 */
export let dailyRecommend: DailyRecommend;

export function provideDailyRecommend(instance: DailyRecommend): void {
    dailyRecommend = instance;
}

/** 订阅每日推荐快照（首页入口卡 / 列表页），挂载时检查日期是否已跨天 */
export function useDailyRecommend(): {
    dateKey: string;
    items: MusicItem[];
    generatedAt: number;
    loading: boolean;
    refresh: (force?: boolean) => Promise<void>;
} {
    const [snapshot, setSnapshot] = useState<DailyRecommendSnapshot>(
        () => dailyRecommend?.getSnapshot() ?? EMPTY_SNAPSHOT,
    );

    useEffect(() => {
        if (!dailyRecommend) {
            return;
        }
        setSnapshot(dailyRecommend.getSnapshot());
        const off = dailyRecommend.subscribe(() =>
            setSnapshot(dailyRecommend.getSnapshot()),
        );
        // 页面打开时兜底检查一次（后台定时器可能被系统推迟）
        dailyRecommend.refresh().catch(() => {});
        return off;
    }, []);

    const refresh = useCallback(async (force = true) => {
        try {
            await dailyRecommend?.refresh(force);
        } catch {
            // 失败保留旧歌单
        }
    }, []);

    return {
        dateKey: snapshot.dateKey,
        items: snapshot.items,
        generatedAt: snapshot.generatedAt,
        loading: snapshot.loading,
        refresh,
    };
}

export {
    DAILY_RECOMMEND_SIZE,
    localDateKey,
    msUntilNextLocalMidnight,
    selectDailyItems,
} from './select';
