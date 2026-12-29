import {
    useCallback,
    useEffect,
    useState,
    useSyncExternalStore,
} from 'react';

import { createUiNotifier } from '@/infra/uiMirror';
import { mediaKey } from '@/utils/media';

import {
    collectCandidates,
    isPoolFresh,
    type CandidatePool,
    type StoredCandidate,
} from './candidates';
import { dislikeIdOf } from './dislike';
import {
    generateRankingsAsync,
    profileFrom,
    type ExploreOptions,
} from './engine';
import { buildProfile, completionScore } from './profile';
import { createRecommendStore } from './store';
import { getStoredTags, learnTagsFromPool } from './tagStore';
import { attachFeedbackTracker } from './tracker';

import type { FeedbackEvent, RecommendDeps, RecommendSnapshot } from './types';
import type { MusicItem } from '@/types';

/** 推荐快照有效期（2 小时，或反馈事件出现后标记过期） */
const SNAPSHOT_TTL_MS = 2 * 60 * 60 * 1000;
/** 输出条数 */
const RESULT_LIMIT = 40;
/** 探索位默认比例与降频比例 */
const EXPLORE_RATE = 0.1;
const EXPLORE_RATE_LOW = 0.05;
/** 每个来源歌单进共现图的最多曲目数 */
const MAX_SOURCE_PLAYLIST_ITEMS = 40;
/** 进共现图的来源歌单数量上限（控制图规模） */
const MAX_SOURCE_PLAYLISTS = 30;
/** 探索歌被判「失败」的完成比例上限 */
const EXPLORE_FAIL_RATIO = 0.2;
/** 连续失败多少首探索歌后降频 */
const EXPLORE_FAIL_THRESHOLD = 2;

/** 从候选池按来源分组，供共现图低权重使用（只影响候选相似度，不进用户画像） */
function groupSourcePlaylists(
    candidates: readonly StoredCandidate[],
): MusicItem[][] {
    const map = new Map<string, MusicItem[]>();
    for (const candidate of candidates) {
        const ids =
            candidate.sourceIds ??
            (candidate.sourceId ? [candidate.sourceId] : []);
        for (const id of ids) {
            let list = map.get(id);
            if (!list) {
                list = [];
                map.set(id, list);
            }
            if (list.length < MAX_SOURCE_PLAYLIST_ITEMS) {
                list.push(candidate.item);
            }
        }
    }
    return [...map.values()]
        .filter(list => list.length >= 3)
        .slice(0, MAX_SOURCE_PLAYLISTS);
}

/** 每个 key 最近一次反馈事件 */
function latestEvents(
    feedback: readonly FeedbackEvent[],
): Map<string, FeedbackEvent> {
    const latest = new Map<string, FeedbackEvent>();
    for (const event of feedback) {
        const prev = latest.get(event.key);
        if (!prev || event.at >= prev.at) {
            latest.set(event.key, event);
        }
    }
    return latest;
}

export class Recommend {
    readonly #deps: RecommendDeps;
    readonly #store = createRecommendStore();
    #inflight: Promise<RecommendSnapshot> | null = null;
    #started = false;
    #detachTracker: (() => void) | null = null;
    #dirty = false;
    #lastFeedbackCount = 0;
    /** 上次构建画像时读到的听歌统计特征（清空统计 / 新统计写入后据此标记过期） */
    #statsSig = '';

    constructor(deps: RecommendDeps) {
        this.#deps = deps;
        this.#lastFeedbackCount = this.#store.getFeedback().length;
        this.#statsSig = this.#statsSignature();
        this.#store.subscribe(() => {
            if (this.#store.getFeedback().length !== this.#lastFeedbackCount) {
                this.#lastFeedbackCount = this.#store.getFeedback().length;
                this.#dirty = true;
            }
        });
    }

    /** 统计快照的廉价指纹：曲目数 + 累计次数 + 累计秒数，变即过期 */
    #statsSignature(): string {
        const tracks = this.#deps.getPlayStats?.() ?? [];
        if (tracks.length === 0) {
            return '0:0:0';
        }
        let plays = 0;
        let seconds = 0;
        for (const track of tracks) {
            plays += track.plays;
            seconds += track.seconds;
        }
        return `${tracks.length}:${plays}:${Math.round(seconds)}`;
    }

    /** 挂载播放反馈采集；幂等 */
    start(): void {
        if (this.#started) {
            return;
        }
        this.#started = true;
        this.#detachTracker = attachFeedbackTracker({
            subscribePlaybackStarted: this.#deps.subscribePlaybackStarted,
            subscribeCurrentMusic: this.#deps.subscribeCurrentMusic,
            subscribePlaybackState: this.#deps.subscribePlaybackState,
            subscribeProgress: this.#deps.subscribeProgress,
            addFeedback: event => this.#store.addFeedback(event),
            now: this.#deps.now,
        });
        // 后台预热：延迟 4 秒，等插件与历史水合完成，不阻塞首屏
        setTimeout(() => {
            this.refresh().catch(() => {});
        }, 4000);
    }

    stop(): void {
        this.#detachTracker?.();
        this.#detachTracker = null;
        this.#started = false;
    }

    getSnapshot(): RecommendSnapshot | null {
        return this.#store.getSnapshot();
    }

    getFeedbackCount(): number {
        return this.#store.getFeedback().length;
    }

    subscribe(cb: () => void): () => void {
        // 订阅者全是 React（推荐页 / 首页入口卡）：后台合并通知、回前台一次补发，避免后台 setState 提交
        const notify = createUiNotifier(cb);
        const off = this.#store.subscribe(notify);
        return () => {
            notify.dispose();
            off();
        };
    }

    clearCache(): void {
        this.#dirty = true;
        this.#store.clearCache();
    }

    /** 某首歌是否被用户标记「不喜欢」（跨平台同曲身份） */
    isDislikedId(id: string): boolean {
        return this.#store.isDislikedId(id);
    }

    /** 当前曲目是否被标记「不喜欢」 */
    isDisliked(item: MusicItem): boolean {
        return this.#store.isDislikedId(dislikeIdOf(item));
    }

    /**
     * 切换「不喜欢」：持久化后立即后台重排（用现有候选池，不发网络请求）
     * 返回切换后的状态
     */
    toggleDislike(item: MusicItem): boolean {
        const id = dislikeIdOf(item);
        const next = !this.#store.isDislikedId(id);
        this.#store.setDisliked(id, next, this.#deps.now());
        this.#dirty = true;
        this.refresh().catch(() => {});
        return next;
    }

    /**
     * 生成 / 刷新推荐（异步、可并发复用同一在途请求）
     * - force = true：跳过缓存并重新抓候选池（会发网络请求）
     * - rerank = true：跳过快照缓存但尽量复用现有候选池，只按最新反馈重排（推荐流无限续接用）
     */
    refresh(options?: {
        force?: boolean;
        rerank?: boolean;
    }): Promise<RecommendSnapshot> {
        const force = options?.force ?? false;
        const rerank = options?.rerank ?? false;
        if (this.#inflight && !force && !rerank) {
            return this.#inflight;
        }
        const now = this.#deps.now();
        const statsSig = this.#statsSignature();
        if (statsSig !== this.#statsSig) {
            // 统计有变（含清空统计）：旧快照里的长期偏好已过期
            this.#statsSig = statsSig;
            this.#dirty = true;
        }
        const cached = this.#store.getSnapshot();
        if (
            !force &&
            !rerank &&
            cached &&
            !this.#dirty &&
            now - cached.generatedAt < SNAPSHOT_TTL_MS
        ) {
            return Promise.resolve(cached);
        }

        const task = this.#compute(force, now)
            .then(snapshot => {
                this.#dirty = false;
                this.#store.setSnapshot(snapshot);
                return snapshot;
            })
            .catch(() => {
                // 出错时保留旧快照，不把 UI 打空
                if (cached) {
                    return cached;
                }
                const empty: RecommendSnapshot = {
                    items: [],
                    generatedAt: now,
                    candidateCount: 0,
                    sourceCount: 0,
                    coldStart: true,
                };
                this.#store.setSnapshot(empty);
                return empty;
            })
            .finally(() => {
                if (this.#inflight === task) {
                    this.#inflight = null;
                }
            });
        this.#inflight = task;
        return task;
    }

    /**
     * 兜底补位：直接从缓存的候选池取不在 excludeKeys 的歌（不重排、不发网络）
     * 给无限流续接用：候选与队列高度重合、重排/重抓都拿不到新歌时仍能接着往下推
     */
    takeFromPool(excludeKeys: ReadonlySet<string>, limit: number): MusicItem[] {
        const pool = this.#store.getPool();
        if (!pool || limit <= 0) {
            return [];
        }
        const out: MusicItem[] = [];
        const disliked = this.#store.getDislikedIds();
        for (const candidate of pool.candidates) {
            const key = mediaKey(candidate.item);
            if (excludeKeys.has(key)) {
                continue;
            }
            if (
                disliked.size > 0 &&
                (disliked.has(key) ||
                    disliked.has(dislikeIdOf(candidate.item)))
            ) {
                continue;
            }
            out.push(candidate.item);
            if (out.length >= limit) {
                break;
            }
        }
        return out;
    }

    async #compute(force: boolean, now: number): Promise<RecommendSnapshot> {
        const history = this.#deps.getHistory();
        const favorite = this.#deps.getFavorite();
        const feedback = this.#store.getFeedback();
        const localPlaylists = this.#deps.getLocalPlaylists();

        let pool: CandidatePool | null = this.#store.getPool();
        if (force || !isPoolFresh(pool, now)) {
            try {
                pool = await collectCandidates({
                    history,
                    favorite,
                    localPlaylists,
                    loadLocalPlaylist: this.#deps.loadLocalPlaylist,
                    plugins: this.#deps.getEnabledPlugins(),
                    now,
                });
                this.#store.setPool(pool);
                // 把本次抓到的强标签写进持久「歌曲→标签」字典（只写来源分类 / 曲目自带标签）
                learnTagsFromPool(pool.candidates, pool.sources ?? []);
            } catch {
                // 网络抓取整体失败时退回本地候选
                pool = pool ?? {
                    generatedAt: now,
                    candidates: [],
                    playlists: [],
                    sources: [],
                    sourceCount: 0,
                    pluginCount: 0,
                };
            }
        }
        const effectivePool = pool ?? {
            generatedAt: now,
            candidates: [],
            playlists: [],
            sources: [],
            sourceCount: 0,
            pluginCount: 0,
        };
        // 画像只吃本人的数据：历史 / 收藏 / 自建歌单 / 播放反馈 / 听歌统计的长期重听
        const profile = profileFrom({
            history,
            favorite,
            playlists: effectivePool.playlists,
            feedback,
            trackStats: this.#deps.getPlayStats?.(),
            disliked: this.#store.getDislikedIds(),
            now,
        });
        // 探索位：排除近 7 天探索过的歌；连续 2 首探索歌被快速切走则降频但不归零
        const excludeExploreKeys = this.#store.getExplored(now);
        const prevSnapshot = this.#store.getSnapshot();
        let exploreRate = EXPLORE_RATE;
        if (prevSnapshot) {
            const latest = latestEvents(feedback);
            let failed = 0;
            for (const rec of prevSnapshot.items) {
                if (rec.reason !== 'explore') {
                    continue;
                }
                const event = latest.get(mediaKey(rec.item));
                if (!event) {
                    continue;
                }
                const lowRatio =
                    event.ratio === undefined
                        ? event.kind === 'skip'
                        : event.ratio < EXPLORE_FAIL_RATIO;
                if (lowRatio && completionScore(event) < 0) {
                    failed++;
                }
            }
            if (failed >= EXPLORE_FAIL_THRESHOLD) {
                exploreRate = EXPLORE_RATE_LOW;
            }
        }
        const explore: ExploreOptions = {
            rate: exploreRate,
            excludeKeys: excludeExploreKeys,
        };
        const ranked = await generateRankingsAsync({
            profile,
            candidates: effectivePool.candidates,
            playlists: effectivePool.playlists,
            sources: effectivePool.sources ?? [],
            lookupStoredTags: getStoredTags,
            now,
            limit: RESULT_LIMIT,
            explore,
            sourcePlaylists: groupSourcePlaylists(effectivePool.candidates),
        });
        // 记录本批探索曲目，7 天内不再重复探索同一首
        const exploredKeys = ranked
            .filter(rec => rec.reason === 'explore')
            .map(rec => mediaKey(rec.item));
        if (exploredKeys.length > 0) {
            this.#store.addExplored(exploredKeys, now);
        }
        return {
            items: ranked,
            generatedAt: now,
            candidateCount: effectivePool.candidates.length,
            sourceCount: effectivePool.sourceCount,
            coldStart: profile.positive.size === 0,
        };
    }

    /** 仅供单测 / 诊断：直接读画像摘要 */
    inspectProfile() {
        const now = this.#deps.now();
        const profile = buildProfile({
            history: this.#deps.getHistory(),
            favorite: this.#deps.getFavorite(),
            feedback: this.#store.getFeedback(),
            trackStats: this.#deps.getPlayStats?.(),
            disliked: this.#store.getDislikedIds(),
            now,
        });
        return {
            positive: profile.positive.size,
            artists: profile.artistWeights.size,
            sessions: profile.sessions.length,
            skips: profile.skipCounts.size,
        };
    }
}

/** 裸单例，由 app/container 装配 */
export let recommend: Recommend;

export function provideRecommend(instance: Recommend): void {
    recommend = instance;
}

/** 只读订阅推荐快照（播放页等只需要读当前快照、不主动触发生成的场景） */
function useRecommendationSnapshot(): RecommendSnapshot | null {
    const [snapshot, setSnapshot] = useState<RecommendSnapshot | null>(
        () => recommend?.getSnapshot() ?? null,
    );

    useEffect(() => {
        setSnapshot(recommend.getSnapshot());
        return recommend.subscribe(() => setSnapshot(recommend.getSnapshot()));
    }, []);

    return snapshot;
}

/**
 * 推荐页 / 播放页首页实例用：挂载后订阅快照，并在首屏交互结束后后台温和刷新一次
 * autoRefresh=false 时只订阅不刷新（正在播放路由的播放页实例不该在进入时触发重排）
 */
export function useRecommendations(options?: { autoRefresh?: boolean }): {
    snapshot: RecommendSnapshot | null;
    loading: boolean;
    refresh: (force?: boolean) => Promise<void>;
} {
    const autoRefresh = options?.autoRefresh ?? true;
    const snapshot = useRecommendationSnapshot();
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        if (!autoRefresh) {
            return;
        }
        let alive = true;
        setLoading(true);
        // 让出一拍再刷新：不在导航挂载 / 转场路径上同步做推荐重排
        const timer = setTimeout(() => {
            recommend
                .refresh()
                .catch(() => {})
                .finally(() => {
                    if (alive) {
                        setLoading(false);
                    }
                });
        }, 0);
        return () => {
            alive = false;
            clearTimeout(timer);
        };
    }, [autoRefresh]);

    const refresh = useCallback(async (force = false) => {
        setLoading(true);
        try {
            await recommend.refresh({ force });
        } catch {
            // 失败保留旧快照
        } finally {
            setLoading(false);
        }
    }, []);

    return { snapshot, loading, refresh };
}

/**
 * 当前曲目是否被标记「不喜欢」
 * 订阅推荐 store：切换后所有用到的按钮即时刷新；按跨平台同曲身份判定
 */
export function useIsDisliked(item: MusicItem | null): boolean {
    const id = item ? dislikeIdOf(item) : '';
    const subscribe = useCallback((cb: () => void) => {
        if (!recommend) {
            return () => undefined;
        }
        return recommend.subscribe(cb);
    }, []);
    const getSnapshot = useCallback(
        () => (id && recommend ? recommend.isDislikedId(id) : false),
        [id],
    );
    return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export {
    addRecommendationQueueKeys,
    clearRecommendationQueue,
    getRecommendationQueueKeys,
    isRecommendationQueue,
    markRecommendationQueue,
    pickFeedWindow,
    RECOMMEND_FEED_SIZE,
    RECOMMEND_FEED_TAIL,
} from './feedQueue';
export { dislikeIdOf } from './dislike';
export { buildCoplayGraph, buildArtistGraph } from './graph';
export {
    buildProfile,
    completionScore,
    resolveSkipState,
    splitSessions,
} from './profile';
export { generateRankings, rankCandidates, selectSeeds } from './engine';
export { buildTagIndex, tagSimilarity } from './similarity';
export {
    cleanItemTags,
    expandTag,
    languageOf,
    strongTitleTags,
    tagDimensionOf,
    tagWeightFactor,
    titleTagsOf,
    versionFamily,
    versionOf,
} from './features';
export {
    clearTagStore,
    getStoredTags,
    getTagStoreSize,
    learnTagsFromPool,
} from './tagStore';
export {
    buildIdf,
    contentSimilarity,
    itemTokens,
    tfidfVector,
    tokenize,
} from './text';
export type {
    FeedbackEvent,
    Recommendation,
    RecommendReason,
    RecommendSnapshot,
    UserProfile,
} from './types';
