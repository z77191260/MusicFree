/**
 * 输出增益控制器：统一裁决「响度对齐（ReplayGain）」与「交叉淡入淡出」两个系数，
 * 合成一个 0..1 音量下发给原生（audioEngine.setVolume）。
 *
 * 两者都改写播放器音量，必须单点合成、单点下发，否则切歌 / 淡出 / 响度重算会互相覆盖。
 */
import { audioEngine, PlaybackState } from '@/native/audioEngine';
import { isLocalPlatform, isSameMediaRef, mediaKey } from '@/utils/media';

import {
    computeGainScale,
    hasMeasure,
    replayGainFromFields,
    replayGainFromSource,
    type ReplayGainPair,
    type ReplayGainMeasure,
} from './replayGain';

import type { IConfig } from '@/core/config';
import type { IMediaMeta } from '@/core/mediaMeta';
import type { Progress } from '@/native/audioEngine';
import type { MusicItem } from '@/types';

/** 淡出/淡入定时器步进（ms） */
const FADE_TICK_MS = 80;

/** 标签解析结果缓存上限（按 mediaKey） */
const TAG_CACHE_LIMIT = 300;

const tagCache = new Map<string, ReplayGainPair | null>();

/** 标签被编辑后清掉该曲的 ReplayGain 缓存，下次播放重新读取 */
export function invalidateReplayGainCache(itemKey?: string): void {
    if (itemKey === undefined) {
        tagCache.clear();
        return;
    }
    for (const key of [...tagCache.keys()]) {
        if (key === itemKey || key.startsWith(`${itemKey}|`)) {
            tagCache.delete(key);
        }
    }
}

function fileLocationOf(item: MusicItem, mediaMeta: IMediaMeta): string | null {
    if (isLocalPlatform(item.platform) && item.url) {
        return item.url;
    }
    if (typeof mediaMeta.getLocalFiles !== 'function') {
        return null;
    }
    const local = mediaMeta.getLocalFiles({
        platform: item.platform,
        id: item.id,
    })[0];
    return local?.path ?? null;
}

/** 从曲目内嵌响度（MusicItem.source 各档位中的 loudness/peak）取兜底测量值 */
function sourceMeasure(item: MusicItem): ReplayGainPair | null {
    const sources = item.source;
    if (!sources) {
        return null;
    }
    for (const source of Object.values(sources)) {
        if (!source) {
            continue;
        }
        const pair = replayGainFromSource(source);
        if (hasMeasure(pair.track)) {
            return pair;
        }
    }
    return null;
}

async function resolvePair(
    item: MusicItem,
    mediaMeta: IMediaMeta,
): Promise<ReplayGainPair | null> {
    const key = mediaKey(item);
    if (tagCache.has(key)) {
        return tagCache.get(key) ?? null;
    }
    let pair: ReplayGainPair | null = null;
    const location = fileLocationOf(item, mediaMeta);
    if (location) {
        try {
            // 懒加载：audioTags 依赖 RNFS（ESM），避免仅导入 Player 的单测在模块初始化时失败
            const { readTags } = require('@/infra/audioTags') as typeof import('@/infra/audioTags');
            const snapshot = await readTags(location);
            const fromTags = replayGainFromFields(snapshot.fields);
            if (hasMeasure(fromTags.track) || hasMeasure(fromTags.album)) {
                pair = fromTags;
            }
        } catch {
            // 无标签 / 不支持格式：落到音源响度
        }
    }
    if (!pair) {
        pair = sourceMeasure(item);
    }
    if (tagCache.size >= TAG_CACHE_LIMIT) {
        const oldest = tagCache.keys().next().value;
        if (oldest !== undefined) {
            tagCache.delete(oldest);
        }
    }
    tagCache.set(key, pair);
    return pair;
}

export interface OutputGainDeps {
    config: IConfig;
    mediaMeta: IMediaMeta;
}

/**
 * 音量合成器：响度基值（每曲解析一次）+ 淡入淡出包络（切歌首尾按进度重算）
 * 生命周期与 Player 相同；setCurrent/onStarted/onProgress/onState 由 Player 回调驱动
 */
export class OutputGain {
    readonly #config: IConfig;
    readonly #mediaMeta: IMediaMeta;
    #item: MusicItem | null = null;
    #pair: ReplayGainPair | null = null;
    #scale = 1;
    #env = 1;
    /** setCurrent 的异步解析令牌：切歌后迟到的标签读取结果直接丢弃 */
    #token = 0;
    #state: PlaybackState = PlaybackState.Idle;
    #lastPosition = 0;
    #lastDuration = 0;
    #timer: ReturnType<typeof setInterval> | null = null;
    #fadeInEndAt = 0;
    #fadeOutEndAt = 0;
    /** 末次实际下发的音量（-1 保证首次必发） */
    #applied = -1;
    /** 无缝晋升窗口：onStarted 可能早于 onCurrentChange，先记下待淡入的曲目 */
    #pendingStartKey: string | null = null;

    constructor(deps: OutputGainDeps) {
        this.#config = deps.config;
        this.#mediaMeta = deps.mediaMeta;
    }

    async setCurrent(item: MusicItem | null): Promise<void> {
        this.#token += 1;
        const token = this.#token;
        this.#item = item;
        this.#pair = null;
        this.#scale = 1;
        this.#env = 1;
        this.#lastPosition = 0;
        this.#lastDuration = item?.duration ?? 0;
        this.#state = PlaybackState.Idle;
        this.#fadeInEndAt = 0;
        this.#fadeOutEndAt = 0;
        this.#stopTimer();
        this.#apply();
        if (!item) {
            this.#pendingStartKey = null;
            return;
        }
        let pair: ReplayGainPair | null = null;
        try {
            pair = await resolvePair(item, this.#mediaMeta);
        } catch {
            pair = null;
        }
        if (token !== this.#token) {
            return;
        }
        this.#pair = pair;
        this.#recomputeScale();
        this.#apply();
        // 无缝晋升：onStarted 先到时补做淡入
        if (this.#pendingStartKey === mediaKey(item)) {
            this.#pendingStartKey = null;
            this.#beginFadeIn();
        }
    }

    /** 一首歌真正开始播放；传入曲目以核对是否已轮到它（晋升窗口可能早于当前曲提交） */
    onStarted(item?: MusicItem): void {
        if (item && this.#item && !isSameMediaRef(item, this.#item)) {
            this.#pendingStartKey = mediaKey(item);
            return;
        }
        if (item && !this.#item) {
            this.#pendingStartKey = mediaKey(item);
            return;
        }
        this.#pendingStartKey = null;
        this.#beginFadeIn();
    }

    onProgress(progress: Progress): void {
        this.#lastPosition = progress.position;
        if (progress.duration > 0) {
            this.#lastDuration = progress.duration;
        }
        this.#recomputeScale();
        const fade = this.#fadeSeconds();
        if (fade <= 0) {
            if (this.#env !== 1 || this.#fadeOutEndAt !== 0 || this.#fadeInEndAt !== 0) {
                this.#fadeInEndAt = 0;
                this.#fadeOutEndAt = 0;
                this.#env = 1;
                this.#stopTimer();
            }
            this.#apply();
            return;
        }
        if (this.#state === PlaybackState.Playing && this.#lastDuration > 0) {
            const remaining = this.#lastDuration - progress.position;
            if (remaining > 0 && remaining <= fade) {
                // 进入尾部淡出窗口：用墙钟追踪剩余毫秒，进度 tick 只做校准
                const projected = Date.now() + remaining * 1000;
                if (
                    this.#fadeOutEndAt === 0 ||
                    Math.abs(this.#fadeOutEndAt - projected) > 450
                ) {
                    this.#fadeOutEndAt = projected;
                    this.#fadeInEndAt = 0;
                    this.#ensureTimer();
                }
            } else if (remaining > fade + 0.8 && this.#fadeOutEndAt !== 0) {
                this.#fadeOutEndAt = 0;
                this.#env = 1;
                this.#stopTimerIfIdle();
            }
        }
        this.#apply();
    }

    onState(state: PlaybackState): void {
        const prev = this.#state;
        this.#state = state;
        if (state !== PlaybackState.Playing && prev === PlaybackState.Playing) {
            // 暂停/停止：撤销未走完的包络，恢复基值音量，避免暂停后音量停在淡出低点
            this.#fadeInEndAt = 0;
            this.#fadeOutEndAt = 0;
            this.#env = 1;
            this.#stopTimer();
            this.#apply();
        }
    }

    #fadeSeconds(): number {
        const raw = this.#config.get('playback.crossfadeSeconds') ?? 0;
        return Number.isFinite(raw) && raw > 0 ? Math.min(raw, 12) : 0;
    }

    #beginFadeIn(): void {
        const fade = this.#fadeSeconds();
        if (fade <= 0) {
            this.#fadeInEndAt = 0;
            this.#fadeOutEndAt = 0;
            this.#env = 1;
            this.#stopTimer();
            this.#apply();
            return;
        }
        this.#fadeOutEndAt = 0;
        this.#fadeInEndAt = Date.now() + fade * 1000;
        this.#env = 0;
        this.#ensureTimer();
        this.#apply();
    }

    #tick = (): void => {
        const now = Date.now();
        const fade = this.#fadeSeconds();
        if (fade <= 0) {
            this.#fadeInEndAt = 0;
            this.#fadeOutEndAt = 0;
            this.#env = 1;
            this.#stopTimer();
            this.#apply();
            return;
        }
        const fadeMs = fade * 1000;
        if (this.#fadeInEndAt > 0) {
            const left = this.#fadeInEndAt - now;
            if (left <= 0) {
                this.#fadeInEndAt = 0;
                this.#env = 1;
                this.#stopTimerIfIdle();
            } else {
                this.#env = Math.max(0, Math.min(1, 1 - left / fadeMs));
            }
        } else if (this.#fadeOutEndAt > 0) {
            const left = Math.max(0, this.#fadeOutEndAt - now);
            this.#env = Math.max(0, Math.min(1, left / fadeMs));
            if (left <= 0) {
                this.#stopTimerIfIdle();
            }
        } else {
            this.#env = 1;
            this.#stopTimerIfIdle();
        }
        this.#apply();
    };

    #ensureTimer(): void {
        if (this.#timer === null) {
            this.#timer = setInterval(this.#tick, FADE_TICK_MS);
        }
    }

    #stopTimerIfIdle(): void {
        if (this.#fadeInEndAt <= 0 && this.#fadeOutEndAt <= 0) {
            this.#stopTimer();
        }
    }

    #stopTimer(): void {
        if (this.#timer !== null) {
            clearInterval(this.#timer);
            this.#timer = null;
        }
    }

    #recomputeScale(): void {
        if (!(this.#config.get('playback.replayGain') ?? false)) {
            this.#scale = 1;
            return;
        }
        const pair = this.#pair;
        if (!pair) {
            this.#scale = 1;
            return;
        }
        const mode = this.#config.get('playback.replayGainMode') ?? 'track';
        const measure: ReplayGainMeasure =
            mode === 'album' && hasMeasure(pair.album)
                ? pair.album
                : pair.track;
        const preamp = this.#config.get('playback.replayGainPreamp') ?? 0;
        const preventClip =
            this.#config.get('playback.replayGainPreventClip') ?? true;
        this.#scale = computeGainScale(measure, preamp, preventClip);
    }

    #apply(): void {
        const volume = Math.round(
            Math.max(0, Math.min(1, this.#scale * this.#env)) * 1000,
        ) / 1000;
        if (Math.abs(volume - this.#applied) < 0.002) {
            return;
        }
        this.#applied = volume;
        try {
            const result = audioEngine.setVolume(volume);
            if (result && typeof result.catch === 'function') {
                result.catch(() => {
                    // 原生未就绪 / 停止态：音量下发失败不影响播放
                });
            }
        } catch {
            // 原生 / 测试替身未实现 setVolume：忽略
        }
    }
}
